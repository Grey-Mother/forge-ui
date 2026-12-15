import { describe, expect, it } from 'vitest';
import type { Station, StationRecord, TicketStatus, TicketSummary } from '../api/types';
import type { GateKind, RiskLevel } from '../api/types';
import * as Board from './board';
import { columnOf, countBy, isClosed, matchesFilter } from './board';
import { stationSteps } from './pipeline';

const ticket = (over: Partial<TicketSummary> = {}): TicketSummary => ({
  id: 't1',
  key: 'GM-007',
  title: 'Rate limit the API',
  description: 'Limit every public endpoint.',
  type: 'triage',
  status: 'ready',
  origin: 'ui',
  repositories: ['example/api'],
  tags: ['api'],
  dod: ['Done'],
  pipeline_id: 'p1',
  user_id: 'maya',
  station: 'intake',
  rank: 0,
  auto_approve: false,
  config_version: 1,
  created: '2026-12-08T10:15:00.000Z',
  modified: '2026-12-08T10:15:00.000Z',
  ...over,
});

describe('columnOf', () => {
  it.each<[Station, TicketStatus, string]>([
    ['intake', 'ready', 'backlog'],
    ['plan', 'in_progress', 'plan'],
    ['plan', 'waiting', 'plan'],
    ['build', 'in_progress', 'build'],
    ['review', 'waiting', 'review'],
    ['deploy', 'done', 'done'],
    // Forge can finish a ticket and leave its station at review.
    ['review', 'done', 'done'],
    // A closed ticket stays in the column of the station it stopped at.
    ['build', 'failed', 'build'],
    ['plan', 'cancelled', 'plan'],
  ])('%s + %s is in %s', (station, status, column) => {
    expect(columnOf({ station, status })).toBe(column);
  });

  it('knows which tickets left the factory without shipping', () => {
    expect(
      (['cancelled', 'failed', 'rolled_back'] as const).every((status) => isClosed({ status })),
    ).toBe(true);
    expect(
      (['ready', 'in_progress', 'waiting', 'done'] as const).some((status) => isClosed({ status })),
    ).toBe(false);
  });
});

describe('filters', () => {
  it('matches owner, tag and search text', () => {
    const t = ticket();
    expect(matchesFilter(t, { user: 'maya', tag: 'api', q: 'RATE' })).toBe(true);
    expect(matchesFilter(t, { q: 'gm-007' })).toBe(true);
    expect(matchesFilter(t, { user: 'theo' })).toBe(false);
    expect(matchesFilter(t, { tag: 'web' })).toBe(false);
    expect(matchesFilter(t, { q: 'webhook' })).toBe(false);
  });

  it('counts values, most used first', () => {
    const tickets = [
      ticket({ tags: ['api', 'web'] }),
      ticket({ tags: ['web'] }),
      ticket({ tags: [] }),
    ];
    expect(countBy(tickets, (t) => t.tags)).toEqual([
      ['web', 2],
      ['api', 1],
    ]);
  });
});

describe('stationSteps', () => {
  const states = (t: Parameters<typeof stationSteps>[0]) => stationSteps(t).map((s) => s.state);
  const run = (name: Station, status: StationRecord['status'], attempt = 1): StationRecord => ({
    id: `${name}-${attempt}`,
    name,
    status,
    attempt,
  });

  it.each<[string, Station, TicketStatus, string[]]>([
    ['backlog', 'intake', 'ready', ['succeeded', 'pending', 'pending', 'pending', 'pending']],
    [
      'an agent working',
      'build',
      'in_progress',
      ['succeeded', 'succeeded', 'running', 'pending', 'pending'],
    ],
    [
      'waiting for a person',
      'review',
      'waiting',
      ['succeeded', 'succeeded', 'succeeded', 'waiting', 'pending'],
    ],
    ['done', 'deploy', 'done', ['succeeded', 'succeeded', 'succeeded', 'succeeded', 'succeeded']],
    [
      'done with the station left at review',
      'review',
      'done',
      ['succeeded', 'succeeded', 'succeeded', 'succeeded', 'succeeded'],
    ],
    [
      'cancelled at plan',
      'plan',
      'cancelled',
      ['succeeded', 'cancelled', 'pending', 'pending', 'pending'],
    ],
    [
      'failed at build',
      'build',
      'failed',
      ['succeeded', 'succeeded', 'failed', 'pending', 'pending'],
    ],
  ])('reads %s from the station and status alone', (_, station, status, want) => {
    expect(states({ station, status })).toEqual(want);
  });

  it("shows each station's latest run when the ticket comes with its runs", () => {
    const steps = stationSteps({
      station: 'build',
      status: 'in_progress',
      stations: [run('plan', 'succeeded'), run('build', 'failed'), run('build', 'requested', 2)],
    });
    expect(steps.map((s) => s.state)).toEqual([
      'succeeded',
      'succeeded',
      'requested',
      'pending',
      'pending',
    ]);
    expect(steps[2]).toMatchObject({ station: 'build', attempt: 2 });
  });

  it('marks a station with no run as skipped (an R0 ticket goes straight to build)', () => {
    expect(
      states({ station: 'build', status: 'in_progress', stations: [run('build', 'running')] }),
    ).toEqual(['succeeded', 'skipped', 'running', 'pending', 'pending']);
  });

  it('waits for a person even though the last run succeeded', () => {
    expect(
      states({ station: 'plan', status: 'waiting', stations: [run('plan', 'succeeded')] })[1],
    ).toBe('waiting');
  });
});

describe('moving a ticket', () => {
  const gate = (kind: GateKind) => ({
    id: `gate-${kind}`,
    kind,
    created: '2026-12-08T10:15:00.000Z',
  });

  it.each<{
    station: Station;
    status: TicketStatus;
    gate?: GateKind;
    risk?: RiskLevel;
    to?: Board.ColumnId;
    action?: Board.TicketAction;
  }>([
    // The three real actions.
    {
      station: 'intake',
      status: 'ready',
      to: 'plan',
      action: { kind: 'update', body: { status: 'in_progress' } },
    },
    {
      station: 'intake',
      status: 'ready',
      risk: 'R0',
      to: 'build',
      action: { kind: 'update', body: { status: 'in_progress' } },
    },
    { station: 'intake', status: 'ready', risk: 'R2', to: 'plan' },
    {
      station: 'plan',
      status: 'waiting',
      gate: 'plan_approval',
      to: 'build',
      action: { kind: 'approve', gateId: 'gate-plan_approval' },
    },
    {
      station: 'review',
      status: 'waiting',
      gate: 'code_review',
      to: 'done',
      action: { kind: 'approve', gateId: 'gate-code_review' },
    },
    // Everything else has no action in forge.
    { station: 'plan', status: 'in_progress' },
    { station: 'plan', status: 'waiting' },
    { station: 'build', status: 'in_progress' },
    { station: 'build', status: 'waiting' },
    { station: 'review', status: 'in_progress' },
    { station: 'review', status: 'waiting' },
    { station: 'review', status: 'waiting', gate: 'plan_approval' },
    { station: 'plan', status: 'waiting', gate: 'code_review' },
    { station: 'deploy', status: 'done' },
    { station: 'intake', status: 'cancelled' },
    { station: 'plan', status: 'cancelled' },
    { station: 'build', status: 'failed' },
    { station: 'deploy', status: 'rolled_back' },
  ])('$station + $status + $gate + $risk goes to $to', (row) => {
    const t = ticket({
      station: row.station,
      status: row.status,
      ...(row.gate && { gate: gate(row.gate) }),
      ...(row.risk && { risk: { level: row.risk } }),
    });
    const move = Board.moveOf(t);
    expect(move?.to).toBe(row.to);
    if (row.action) expect(move?.action).toEqual(row.action);
    // Its own column and the one its move leads to hold it; no other column does.
    const holds = Board.COLUMNS.map((c) => c.id).filter((c) => Board.canHold(t, c));
    expect(holds.sort()).toEqual([...new Set([columnOf(t), ...(row.to ? [row.to] : [])])].sort());
  });

  it('says where a ticket can go, and why it cannot', () => {
    expect(Board.moveHint(ticket())).toBe(
      'Drop GM-007 on Plan to start it, or reorder it in its column.',
    );
    expect(
      Board.moveHint(ticket({ station: 'review', status: 'waiting', gate: gate('code_review') })),
    ).toBe(
      'Drop GM-007 on Done to approve its review, which merges it, or reorder it in its column.',
    );
    expect(Board.moveHint(ticket({ station: 'build', status: 'in_progress' }))).toBe(
      'GM-007 can only be reordered in its column: forge moves it on when its agent finishes.',
    );
    expect(Board.moveHint(ticket({ station: 'deploy', status: 'done' }))).toBe(
      'GM-007 can only be reordered in its column: it is done.',
    );
  });

  it("puts forge's refusal in plain words, with the ticket's key", () => {
    const t = { id: 'abc', key: 'GM-007' };
    expect(
      Board.plainReason("Ticket 'abc' is in_progress at plan; it cannot take created", t),
    ).toBe('GM-007 is in progress at plan; it has already been started');
    expect(Board.plainReason("Ticket 'abc' is done at deploy; it cannot take cancelled", t)).toBe(
      'GM-007 is done at deploy; it cannot be cancelled',
    );
    expect(Board.plainReason("Gate 'g1' was already decided", t)).toBe(
      "Gate 'g1' was already decided",
    );
  });

  it('only a done or cancelled ticket is closed to edits', () => {
    const settled = (
      ['ready', 'in_progress', 'waiting', 'done', 'cancelled', 'failed'] as const
    ).filter((status) => Board.isSettled({ status }));
    expect(settled).toEqual(['done', 'cancelled']);
  });
});

describe('order', () => {
  it.each<{ above?: number; below?: number; rank?: number }>([
    { above: -10, below: -4, rank: -7 },
    { above: 1, below: 2, rank: 1.5 },
    // Top: one above the first. Bottom: one below the last.
    { below: -10, rank: -11 },
    { above: 5, rank: 6 },
    { rank: undefined },
  ])('between $above and $below is $rank', ({ above, below, rank }) => {
    expect(Board.rankBetween(above, below)).toBe(rank);
  });

  const gate = { id: 'g1', kind: 'plan_approval' as const, created: '2026-12-08T10:15:00.000Z' };
  const tickets = [
    ticket({ id: 'a', rank: 10 }),
    ticket({ id: 'b', rank: 20 }),
    ticket({ id: 'c', rank: 30 }),
    ticket({ id: 'p', rank: -5, station: 'plan', status: 'in_progress' }),
    ticket({ id: 'q', rank: -3, station: 'plan', status: 'waiting', gate }),
    ticket({ id: 'r', rank: 4, station: 'build', status: 'in_progress' }),
    ticket({ id: 'd', rank: 1, station: 'deploy', status: 'done' }),
  ];
  const before = Board.toColumns(tickets);
  const NOW = 1_800_000_000_000;
  const drop = (id: string, to: Board.ColumnId, index: number) =>
    Board.dropOf(tickets, before, Board.moveInColumns(before, id, to, index), id, NOW);

  it('lists each column by rank, lowest first, ties by id', () => {
    expect(before).toEqual({
      backlog: ['a', 'b', 'c'],
      plan: ['p', 'q'],
      build: ['r'],
      review: [],
      done: ['d'],
    });
    const tied = [ticket({ id: 'z', rank: 1 }), ticket({ id: 'y', rank: 1 })];
    expect(Board.toColumns(tied).backlog).toEqual(['y', 'z']);
  });

  it('reorders with the midpoint of the new neighbours', () => {
    expect(drop('c', 'backlog', 1)).toEqual({
      action: { kind: 'update', body: { rank: 15 } },
      patch: { rank: 15 },
    });
    expect(drop('c', 'backlog', 0)?.action).toEqual({ kind: 'update', body: { rank: 9 } });
    expect(drop('a', 'backlog', 2)?.action).toEqual({ kind: 'update', body: { rank: 31 } });
  });

  it('asks nothing when the ticket lands where it was', () => {
    expect(drop('b', 'backlog', 1)).toBeUndefined();
    expect(drop('r', 'build', 0)).toBeUndefined();
    expect(Board.dropOf(tickets, before, before, 'nope', NOW)).toBeUndefined();
  });

  it('starts a backlog ticket at the place it was dropped', () => {
    expect(drop('a', 'plan', 1)).toEqual({
      action: { kind: 'update', body: { status: 'in_progress', rank: -4 } },
      patch: { station: 'plan', status: 'in_progress', gate: undefined, rank: -4 },
    });
  });

  it('approves the gate, and expects forge to put the ticket on top', () => {
    expect(drop('q', 'build', 1)).toEqual({
      action: { kind: 'approve', gateId: 'g1' },
      patch: { station: 'build', status: 'in_progress', gate: undefined, rank: -NOW },
    });
  });

  it('asks nothing for a column forge has no action for', () => {
    expect(drop('a', 'build', 0)).toBeUndefined();
    expect(drop('a', 'done', 0)).toBeUndefined();
    expect(drop('p', 'build', 0)).toBeUndefined();
    expect(drop('q', 'backlog', 0)).toBeUndefined();
    expect(drop('d', 'review', 0)).toBeUndefined();
  });
});
