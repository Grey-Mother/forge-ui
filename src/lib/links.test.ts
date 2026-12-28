import type { LinkedTicket, TicketStatus, TicketSummary } from '../api/types';
import { beforeEach, describe, expect, it } from 'vitest';
import * as Links from './links';

describe('the links of a ticket', () => {
  const linked = (key: string, status: TicketStatus = 'in_progress'): LinkedTicket => ({
    id: crypto.randomUUID(),
    key,
    title: `Ticket ${key}`,
    station: 'build',
    status,
  });

  describe('waitsText', () => {
    it.each<Pick<TicketSummary, 'status' | 'waits_for'> & { name: string; text?: string }>([
      { name: 'one', status: 'ready', waits_for: [linked('GM-6')], text: 'Waits for GM-6' },
      {
        name: 'the unfinished ones',
        status: 'ready',
        waits_for: [linked('GM-6'), linked('GM-7', 'done'), linked('GM-8', 'cancelled')],
        text: 'Waits for GM-6, GM-8',
      },
      {
        name: 'one, once started',
        status: 'in_progress',
        waits_for: [linked('GM-6')],
        text: 'Waits for GM-6',
      },
      { name: 'none left', status: 'ready', waits_for: [linked('GM-6', 'done')], text: undefined },
      { name: 'none', status: 'ready', waits_for: [], text: undefined },
      { name: 'an older forge', status: 'ready', waits_for: undefined, text: undefined },
      { name: 'done', status: 'done', waits_for: [linked('GM-6')], text: undefined },
      { name: 'cancelled', status: 'cancelled', waits_for: [linked('GM-6')], text: undefined },
      { name: 'rolled back', status: 'rolled_back', waits_for: [linked('GM-6')], text: undefined },
    ])('says "$text" for $name', ({ status, waits_for, text }) => {
      expect(Links.waitsText({ status, waits_for })).toBe(text);
    });
  });

  describe('waitedText', () => {
    it.each<Pick<TicketSummary, 'status' | 'waited_for_by'> & { name: string; text?: string }>([
      {
        name: 'one',
        status: 'ready',
        waited_for_by: [linked('GM-11')],
        text: 'GM-11 waits for it',
      },
      {
        name: 'several',
        status: 'cancelled',
        waited_for_by: [linked('GM-11'), linked('GM-12')],
        text: 'GM-11, GM-12 wait for it',
      },
      {
        name: 'one that still waits',
        status: 'ready',
        waited_for_by: [linked('GM-11', 'cancelled'), linked('GM-12'), linked('GM-13', 'done')],
        text: 'GM-12 waits for it',
      },
      { name: 'none', status: 'ready', waited_for_by: [], text: undefined },
      { name: 'an older forge', status: 'ready', waited_for_by: undefined, text: undefined },
      { name: 'done', status: 'done', waited_for_by: [linked('GM-11')], text: undefined },
    ])('says "$text" for $name', ({ status, waited_for_by, text }) => {
      expect(Links.waitedText({ status, waited_for_by })).toBe(text);
    });
  });

  describe('findToLink', () => {
    let tickets: TicketSummary[];

    const listed = (key: string, title: string, status: TicketStatus = 'ready'): TicketSummary => ({
      id: key,
      key,
      title,
      description: 'Nothing the picker looks in: webhooks',
      type: 'feature',
      status,
      origin: 'ui',
      repositories: [],
      tags: ['webhooks'],
      dod: [],
      pipeline: { id: 'p1', config: '9f2c1e7ab04d5c63', version: 1 },
      user_id: 'maya',
      station: 'intake',
      rank: 0,
      auto_approve: false,
      created: '2026-12-08T10:15:00.000Z',
      modified: '2026-12-08T10:15:00.000Z',
    });

    beforeEach(() => {
      tickets = [
        listed('GM-60', 'Old limits', 'done'),
        listed('GM-61', 'Dark theme'),
        listed('GM-6', 'Rate limit the API', 'cancelled'),
        listed('GM-62', 'Limit the exports'),
      ];
    });

    it.each([
      { q: 'gm-6', leftOut: [], keys: ['GM-6', 'GM-61', 'GM-62', 'GM-60'] },
      { q: 'DARK', leftOut: [], keys: ['GM-61'] },
      { q: ' the  limit ', leftOut: [], keys: ['GM-62', 'GM-6'] },
      { q: 'gm-62 limit', leftOut: [], keys: ['GM-62'] },
      { q: '', leftOut: ['GM-6', 'GM-61'], keys: ['GM-62', 'GM-60'] },
      { q: 'webhooks', leftOut: [], keys: [] },
    ])('finds $keys for "$q" without $leftOut', ({ q, leftOut, keys }) => {
      const found: TicketSummary[] = Links.findToLink(tickets, q, leftOut);
      expect(Links.keysOf(found)).toEqual(keys);
    });

    it('finds at most eight', () => {
      const many: TicketSummary[] = Array.from({ length: 9 }, (_, i) => listed(`GM-${i}`, 'Same'));
      expect(Links.findToLink(many, 'same', [])).toHaveLength(8);
    });
  });
});
