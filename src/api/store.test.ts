import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from './index';
import type { StoredTicket } from './types';

const ticket = (over: Partial<StoredTicket> = {}): StoredTicket => ({
  id: 'new',
  title: 'New ticket',
  col: 'ready',
  order: 0,
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

beforeEach(() => api.resetData());

describe('store', () => {
  it('starts from the demo seed, with each ticket placed in the pipeline', async () => {
    const tickets = await api.list('tickets');
    expect(tickets.length).toBeGreaterThanOrEqual(15);
    expect(new Set(tickets.map((t) => t.col))).toEqual(
      new Set(['ready', 'plan', 'doing', 'review', 'done']),
    );
    expect(tickets.every((t) => t.station && t.status && Array.isArray(t.stations))).toBe(true);
  });

  it('gives a new ticket the next number', async () => {
    const highest = Math.max(...(await api.list('tickets')).map((t) => t.num ?? 0));
    await api.save('tickets', ticket());
    expect((await api.list('tickets')).find((t) => t.id === 'new')).toMatchObject({
      num: highest + 1,
      station: 'intake',
      status: 'ready',
    });
  });

  it('updates a ticket, and its place in the pipeline follows its column', async () => {
    await api.save('tickets', ticket());
    await api.update('tickets', 'new', { col: 'doing', claude: true });
    expect((await api.list('tickets')).find((t) => t.id === 'new')).toMatchObject({
      col: 'doing',
      station: 'build',
      status: 'in_progress',
    });
  });

  it('rejects an update to a ticket that does not exist', async () => {
    await expect(api.update('tickets', 'nope', { title: 'x' })).rejects.toThrow(
      'tickets/nope not found',
    );
  });

  it('replaces a document saved again with the same id', async () => {
    await api.save('agents', { id: 'build', prompt: 'one', updatedAt: 1 });
    await api.save('agents', { id: 'build', prompt: 'two', updatedAt: 2 });
    expect((await api.list('agents')).filter((a) => a.id === 'build')).toEqual([
      { id: 'build', prompt: 'two', updatedAt: 2 },
    ]);
  });

  it("removes a ticket's plan comments with it", async () => {
    const comments = await api.list('planComments');
    const target = comments[0]!.ticket;
    await api.remove('tickets', target);
    expect((await api.list('tickets')).some((t) => t.id === target)).toBe(false);
    expect((await api.list('planComments')).some((c) => c.ticket === target)).toBe(false);
  });

  it('hands out copies, so a caller cannot change the store by accident', async () => {
    const [first] = await api.list('tickets');
    first!.title = 'changed';
    expect((await api.list('tickets'))[0]!.title).not.toBe('changed');
  });

  it('keeps changes across a reload, and a reset restores the seed', async () => {
    await api.save('tickets', ticket());
    vi.resetModules();
    const reloaded = await import('./index');
    expect((await reloaded.list('tickets')).some((t) => t.id === 'new')).toBe(true);
    await reloaded.resetData();
    expect((await reloaded.list('tickets')).some((t) => t.id === 'new')).toBe(false);
    expect(await reloaded.seedInfo()).toBe('demo');
  });
});
