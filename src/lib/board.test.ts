import { describe, expect, it } from 'vitest';
import type { ColumnId, PlanComment, Ticket } from '../api/types';
import {
  dropPatches,
  matchesFilter,
  moveInColumns,
  orderBetween,
  planChip,
  planCost,
  ticketKey,
  toColumns,
} from './board';
import { withPipeline } from './pipeline';

const t = (id: string, col: ColumnId, order: number) => ({ id, col, order });
const tickets = [
  t('a', 'ready', 0),
  t('b', 'ready', 1),
  t('c', 'ready', 2),
  t('d', 'plan', 5),
  t('e', 'doing', 0),
];

describe('columns', () => {
  it('lists each column top to bottom by order', () => {
    expect(toColumns([t('x', 'plan', 3), t('y', 'plan', -1), t('z', 'done', 0)])).toEqual({
      ready: [],
      plan: ['y', 'x'],
      doing: [],
      review: [],
      done: ['z'],
    });
  });

  it('moves a ticket to a place in another column', () => {
    const map = moveInColumns(toColumns(tickets), 'a', 'plan', 0);
    expect(map.ready).toEqual(['b', 'c']);
    expect(map.plan).toEqual(['a', 'd']);
  });

  it('reorders within a column, counting places without the ticket itself', () => {
    expect(moveInColumns(toColumns(tickets), 'a', 'ready', 2).ready).toEqual(['b', 'c', 'a']);
    expect(moveInColumns(toColumns(tickets), 'c', 'ready', 99).ready).toEqual(['a', 'b', 'c']);
  });
});

describe('orderBetween', () => {
  it.each([
    { before: 1, after: 2, order: 1.5 },
    { before: 4, after: undefined, order: 5 },
    { before: undefined, after: 4, order: 3 },
    { before: undefined, after: undefined, order: 0 },
  ])('between $before and $after is $order', ({ before, after, order }) => {
    expect(orderBetween(before, after)).toBe(order);
  });
});

describe('dropPatches', () => {
  const before = toColumns(tickets);

  it('saves nothing when the ticket lands where it was', () => {
    expect(dropPatches(tickets, before, before, 'b')).toEqual([]);
  });

  it('gives a reordered ticket an order between its new neighbours', () => {
    const after = moveInColumns(before, 'c', 'ready', 1);
    expect(dropPatches(tickets, before, after, 'c')).toEqual([
      { id: 'c', patch: { col: 'ready', order: 0.5 } },
    ]);
  });

  it("moves a ticket to another column and ends Claude's turn", () => {
    const after = moveInColumns(before, 'a', 'plan', 1);
    expect(dropPatches(tickets, before, after, 'a')).toEqual([
      { id: 'a', patch: { col: 'plan', order: 6, claude: false } },
    ]);
  });

  it('puts a ticket alone in an empty column at order 0', () => {
    const after = moveInColumns(before, 'a', 'done', 0);
    expect(dropPatches(tickets, before, after, 'a')).toEqual([
      { id: 'a', patch: { col: 'done', order: 0, claude: false } },
    ]);
  });

  it('renumbers the column when the new neighbours share an order', () => {
    const tied = [t('a', 'ready', 0), t('b', 'ready', 0), t('c', 'ready', 0)];
    const was = toColumns(tied);
    const after = moveInColumns(was, 'c', 'ready', 1);
    expect(dropPatches(tied, was, after, 'c')).toEqual([
      { id: 'c', patch: { col: 'ready', order: 1 } },
      { id: 'b', patch: { col: 'ready', order: 2 } },
    ]);
  });
});

describe('tickets', () => {
  const ticket = (over: Partial<Ticket>): Ticket =>
    withPipeline({
      id: 't1',
      title: 'Rate limit the API',
      col: 'plan',
      order: 0,
      createdAt: 1,
      updatedAt: 1,
      ...over,
    });
  const comment = (over: Partial<PlanComment>): PlanComment => ({
    id: 'c1',
    ticket: 't1',
    quote: '',
    text: 'x',
    by: 'Maya',
    at: 1,
    resolved: false,
    ...over,
  });

  it('names a ticket GM- plus its number padded to three digits', () => {
    expect(ticketKey({ num: 12 })).toBe('GM-012');
    expect(ticketKey({})).toBe('');
  });

  it('filters by person, part and search text', () => {
    const x = ticket({ num: 7, who: 'Maya', part: 'API' });
    expect(matchesFilter(x, { who: 'Maya', part: 'API', q: 'rate' })).toBe(true);
    expect(matchesFilter(x, { q: 'gm-007' })).toBe(true);
    expect(matchesFilter(x, { who: 'Theo' })).toBe(false);
    expect(matchesFilter(x, { q: 'webhook' })).toBe(false);
  });

  it('shows the plan state a card needs', () => {
    expect(planChip(ticket({}), [])).toBeNull();
    expect(planChip(ticket({ planState: 'running' }), [])).toEqual({ kind: 'planning' });
    expect(
      planChip(ticket({ plan: '# Plan' }), [comment({}), comment({ id: 'c2', resolved: true })]),
    ).toEqual({ kind: 'ready', comments: 1 });
    expect(planChip(ticket({ col: 'doing', plan: '# Plan', approved: true }), [])).toEqual({
      kind: 'queued',
    });
    expect(
      planChip(ticket({ col: 'doing', plan: '# Plan', approved: true, claude: true }), []),
    ).toEqual({ kind: 'plan', comments: 0 });
    expect(planChip(ticket({ col: 'review', designUpdate: 'x' }), [])).toEqual({
      kind: 'design-pending',
    });
  });

  it("reads the cost check's total", () => {
    expect(
      planCost({
        planChecks: [
          {
            name: 'Cost estimator',
            pass: true,
            notes: 'Total: ≈ $10-$20 one-time, plus none running',
          },
        ],
      }),
    ).toBe('$10-$20');
    expect(planCost({ planChecks: [] })).toBeUndefined();
  });
});
