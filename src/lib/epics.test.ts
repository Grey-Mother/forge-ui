import { epicTicket, listedTicket, taskOf } from '../test/helpers';
import type { TicketSummary } from '../api/types';
import { describe, expect, it } from 'vitest';
import * as Epics from './epics';

describe('what an epic and its tasks are called', () => {
  const task: TicketSummary = taskOf(epicTicket(), 3);

  it('names a task by its epic and its number', () => {
    expect(Epics.taskText(task)).toBe('task 3 of 4 of epic GM-6');
    expect(Epics.taskLabel(task)).toBe('GM-6 · 3/4');
    expect(Epics.epicSaid(task)).toBe('task 3 of 4 of epic GM-6');
  });

  it.each<{ what: string; ticket: TicketSummary }>([
    { what: 'an ordinary ticket', ticket: listedTicket() },
    { what: 'a task whose epic was deleted', ticket: { ...task, parent: undefined } },
    { what: 'a task of an older forge', ticket: { ...task, part_number: undefined } },
  ])('has no task to name for $what', ({ ticket }) => {
    expect(Epics.taskText(ticket)).toBeUndefined();
    expect(Epics.taskLabel(ticket)).toBeUndefined();
    expect(Epics.epicSaid(ticket)).toBeUndefined();
  });

  it('says of an epic how far it is', () => {
    expect(Epics.shareText(epicTicket())).toBe('1/4');
    expect(Epics.epicSaid(epicTicket({ parts_paused: true }))).toBe(
      'epic, Paused, 1 of 4 tasks done',
    );
  });
});

describe('the line of epics', () => {
  const keysOf = (tickets: TicketSummary[]): string[] => tickets.map(({ key }) => key);
  const open: TicketSummary = epicTicket();
  const other: TicketSummary = epicTicket({ key: 'GM-7', title: 'Audit log export' });
  const done: TicketSummary = epicTicket({ key: 'GM-8', status: 'done' });
  const cancelled: TicketSummary = epicTicket({ key: 'GM-9', status: 'cancelled' });
  const task: TicketSummary = taskOf(open, 1, { title: 'Read the export file' });
  const ALL: TicketSummary[] = [open, other, done, cancelled, task, listedTicket()];
  const shown = (
    matches: (t: TicketSummary) => boolean,
    filter: Parameters<typeof Epics.epicsShown>[2] = { epic: [], closed: false },
  ) => {
    const line: Epics.EpicsShown = Epics.epicsShown(ALL, matches, filter);

    return { hasOpen: line.hasOpen, open: keysOf(line.open), over: keysOf(line.over) };
  };

  it('puts those needing a person first, then the furthest, and equals by their key', () => {
    const epics: TicketSummary[] = [
      epicTicket({ key: 'GM-10' }),
      epicTicket({ key: 'GM-9' }),
      epicTicket({ key: 'GM-3' }, { done: 3 }),
      epicTicket({ key: 'GM-4' }, { needs_person: 1, done: 0 }),
      epicTicket({ key: 'GM-5' }, { needs_person: 2, done: 0 }),
    ];
    const sorted: string[] = keysOf(epics.toSorted(Epics.byNeedThenDone));
    expect(sorted).toEqual(['GM-5', 'GM-4', 'GM-3', 'GM-9', 'GM-10']);
    expect(keysOf(epics.toReversed().sort(Epics.byNeedThenDone))).toEqual(sorted);
  });

  it('has nothing done of an epic without tasks, and not NaN', () => {
    expect(Epics.doneShare(epicTicket({}, { total: 0, done: 0 }))).toBe(0);
    expect(Epics.doneShare(open)).toBe(0.25);
  });

  it('keeps an epic that matches, and one with a task that does', () => {
    expect(shown((t) => t.key === 'GM-7').open).toEqual(['GM-7']);
    expect(shown((t) => t.key === task.key).open).toEqual(['GM-6']);
    expect(shown(() => false)).toEqual({ hasOpen: true, open: [], over: [] });
  });

  it('keeps a picked epic, so that it can be dropped', () => {
    expect(shown(() => false, { epic: ['GM-7'], closed: false }).open).toEqual(['GM-7']);
  });

  it('has the done ones apart, and the cancelled ones only with the closed', () => {
    expect(shown(() => true)).toEqual({ hasOpen: true, open: ['GM-6', 'GM-7'], over: ['GM-8'] });
    expect(shown(() => true, { epic: [], closed: true }).over).toEqual(['GM-8', 'GM-9']);
  });

  it('has no open epic when all are over', () => {
    const line: Epics.EpicsShown = Epics.epicsShown([done, cancelled], () => true, {
      epic: [],
      closed: true,
    });
    expect(line.hasOpen).toBe(false);
  });

  it('says what an epic is called, how far it is and who it needs', () => {
    expect(Epics.epicText(open)).toBe('Import from Jira, 1 of 4 tasks done');
    expect(Epics.epicText(epicTicket({ parts_paused: true }, { needs_person: 2 }))).toBe(
      'Import from Jira, Paused, 1 of 4 tasks done, 2 need a person',
    );
  });
});

describe('the colour of an epic', () => {
  it.each<{ key: string; color: string }>([
    { key: 'GM-300', color: 'var(--epic-1)' },
    { key: 'GM-201', color: 'var(--epic-2)' },
    { key: 'GM-6', color: 'var(--epic-3)' },
    { key: 'GM-7', color: 'var(--epic-4)' },
    { key: 'imported', color: 'var(--epic-1)' },
  ])('gives $key always the same colour', ({ key, color }) => {
    expect(Epics.epicColor(key)).toBe(color);
  });
});
