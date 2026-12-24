import { describe, expect, it } from 'vitest';
import type { Gate, GateKind, RunStatus, Station, RunSummary, Ticket } from '../api/types';
import { duration, money } from './format';
import { loopReason, passCount, passNodes, stationCost, ticketCost, uncosted } from './passes';

const runs = (...list: [Station, RunStatus, number?][]): RunSummary[] =>
  list.map(([station, status, cost_usd], i) => ({
    id: `r${i}`,
    station,
    status,
    attempt: list.slice(0, i + 1).filter(([n]) => n === station).length,
    cost_usd,
  }));

const walk = (station: Station, status: Ticket['status'], list: RunSummary[]) =>
  passNodes({ station, status, runs: list });
const read = (nodes: ReturnType<typeof walk>) =>
  nodes.map((n) => `${n.pass + 1} ${n.label}: ${n.state}`);

describe('passNodes', () => {
  it('starts a pass when a person sends the code back to Build', () => {
    const nodes = walk(
      'review',
      'waiting',
      runs(
        ['plan', 'succeeded'],
        ['build', 'succeeded'],
        ['review', 'succeeded'],
        ['build', 'succeeded'],
        ['review', 'succeeded'],
      ),
    );
    expect(read(nodes)).toEqual([
      '1 Intake: succeeded',
      '1 Plan: succeeded',
      '1 Build #1: succeeded',
      '1 Review #1: changes',
      '2 Build #2: succeeded',
      '2 Review #2: waiting',
      '2 Deploy: pending',
    ]);
    expect(passCount(nodes)).toBe(2);
    expect(loopReason(nodes[3]!, nodes[4]!)).toBe('Changes requested, back to Build');
  });

  it('starts a pass when the checks of a build did not pass, which no person asked for', () => {
    const nodes = walk(
      'build',
      'in_progress',
      runs(['plan', 'succeeded'], ['build', 'succeeded'], ['build', 'running']),
    );
    expect(read(nodes).slice(2, 4)).toEqual(['1 Build #1: succeeded', '2 Build #2: running']);
    expect(loopReason(nodes[2]!, nodes[3]!)).toBe('Checks did not pass, back to Build');
  });

  it('starts a pass when a failed run is tried again, and says why it failed', () => {
    const nodes = walk(
      'build',
      'in_progress',
      runs(['plan', 'succeeded'], ['build', 'failed'], ['build', 'running']),
    );
    expect(read(nodes)).toEqual([
      '1 Intake: succeeded',
      '1 Plan: succeeded',
      '1 Build #1: failed',
      '2 Build #2: running',
      '2 Review: pending',
      '2 Deploy: pending',
    ]);
    expect(loopReason(nodes[2]!, nodes[3]!, 'timeout')).toBe('Failed, tried again: timeout');
  });

  it('keeps a failed last run as failed while the ticket waits for a person', () => {
    const nodes = walk('build', 'waiting', runs(['build', 'failed'], ['build', 'incomplete']));
    expect(read(nodes)).toEqual([
      '1 Intake: succeeded',
      '1 Plan: skipped',
      '1 Build #1: failed',
      '2 Build #2: incomplete',
      '2 Review: pending',
      '2 Deploy: pending',
    ]);
  });

  it('shows a backlog ticket with every station ahead', () => {
    expect(read(walk('intake', 'ready', []))).toEqual([
      '1 Intake: succeeded',
      '1 Plan: pending',
      '1 Build: pending',
      '1 Review: pending',
      '1 Deploy: pending',
    ]);
  });

  it('puts nothing ahead of a stopped ticket', () => {
    expect(read(walk('plan', 'failed', runs(['plan', 'failed'])))).toEqual([
      '1 Intake: succeeded',
      '1 Plan: failed',
    ]);
  });

  it('shows what a person rejected as cancelled, not as done', () => {
    expect(read(walk('plan', 'cancelled', runs(['plan', 'succeeded'])))).toEqual([
      '1 Intake: succeeded',
      '1 Plan: cancelled',
    ]);
  });

  it('does not keep a review queued once the ticket was merged by hand', () => {
    const nodes = walk('deploy', 'done', runs(['build', 'succeeded'], ['review', 'requested']));
    expect(read(nodes).slice(-2)).toEqual(['1 Review: skipped', '1 Deploy: succeeded']);
  });

  it('puts each gate after the run it was opened for', () => {
    const gates = (
      [
        ['plan_approval', 'approved'],
        ['code_review', 'approved'], // its merge failed
        ['code_review', 'changes_requested'],
        ['code_review', 'open'],
      ] as [GateKind, Gate['status']][]
    ).map(([kind, status], i): Gate => ({ id: `g${i}`, kind, status, created: '' }));
    const nodes = passNodes({
      station: 'review',
      status: 'waiting',
      gates,
      runs: runs(
        ['plan', 'failed'],
        ['plan', 'succeeded'],
        ['build', 'succeeded'],
        ['review', 'succeeded'],
        ['build', 'succeeded'],
        ['review', 'failed'],
        ['review', 'succeeded'],
      ),
    });
    const placed = nodes.filter((n) => n.gates.length);
    expect(placed.map((n) => `${n.label}: ${n.gates.map((g) => g.id).join(' ')}`)).toEqual([
      'Plan #2: g0',
      'Review #1: g1 g2',
      'Review #3: g3',
    ]);
  });

  it('puts a gate after its run by time, when a review agent sent the code back itself', () => {
    const minute = (m: number): string => new Date(Date.UTC(2026, 11, 20, 10, m)).toISOString();
    const gates: Gate[] = [
      { id: 'g0', kind: 'code_review', status: 'approved', created: minute(50), decided_by: 'niv' },
    ];
    const ran = runs(
      ['plan', 'succeeded'],
      ['build', 'succeeded'],
      ['review', 'succeeded'], // asked for changes itself, so no gate opened
      ['build', 'succeeded'],
      ['review', 'succeeded'],
    );
    const nodes = passNodes({ station: 'deploy', status: 'in_progress', gates, runs: ran }, (id) =>
      minute(Number(id.slice(1)) * 10),
    );
    const placed = nodes.filter((n) => n.gates.length);
    expect(placed.map((n) => `${n.label}: ${n.gates.map((g) => g.id).join(' ')}`)).toEqual([
      'Review #2: g0',
    ]);
    const review = nodes.find((n) => n.label === 'Review #1')!;
    expect(review.state).toBe('succeeded');
    const next = nodes[nodes.indexOf(review) + 1]!;
    expect(loopReason(review, next)).toBe('Back to Build');
  });

  // Forge opens the review gate itself when the checks still fail after its fix runs.
  describe('a review gate with no review run', () => {
    const minute = (m: number): string => new Date(Date.UTC(2026, 11, 20, 10, m)).toISOString();
    const createdOf = (id: string): string => minute(Number(id.slice(1)) * 10);
    const gateAt = (m: number, status: Gate['status']): Gate => ({
      id: `g${m}`,
      kind: 'code_review',
      status,
      created: minute(m),
    });
    const built = runs(['plan', 'succeeded'], ['build', 'succeeded'], ['build', 'succeeded']);
    const tail = (nodes: ReturnType<typeof walk>, n: number) =>
      nodes
        .slice(-n)
        .map((x) => `${x.pass + 1} ${x.label}: ${x.state} [${x.gates.map((g) => g.id).join()}]`);

    it('shows a person sending the build back as changes requested, not as failed checks', () => {
      const nodes = passNodes(
        {
          station: 'build',
          status: 'in_progress',
          runs: [...built, { id: 'r3', station: 'build', status: 'running', attempt: 3 }],
          gates: [gateAt(25, 'changes_requested')],
        },
        createdOf,
      );
      expect(tail(nodes, 6)).toEqual([
        '1 Build #1: succeeded []',
        '2 Build #2: succeeded []',
        '2 Review: changes [g25]',
        '3 Build #3: running []',
        '3 Review: pending []',
        '3 Deploy: pending []',
      ]);
      expect(loopReason(nodes[2]!, nodes[3]!)).toBe('Checks did not pass, back to Build');
      expect(loopReason(nodes[4]!, nodes[5]!)).toBe('Changes requested, back to Build');
    });

    it.each([
      ['open', 'review', 'waiting', 'waiting'],
      ['approved', 'review', 'in_progress', 'succeeded'],
      ['approved', 'deploy', 'done', 'succeeded'],
      ['rejected', 'review', 'cancelled', 'rejected'],
    ] as const)(
      'puts the %s gate on the review, ticket at %s %s',
      (gate, station, status, state) => {
        const nodes = passNodes(
          { station, status, runs: built, gates: [gateAt(25, gate)] },
          createdOf,
        );
        const review = nodes.findIndex((n) => n.station === 'review');
        expect(tail(nodes.slice(0, review + 1), 2)).toEqual([
          '2 Build #2: succeeded []',
          `2 Review: ${state} [g25]`,
        ]);
      },
    );
  });

  it('keeps a plan sent back by a person as changes requested', () => {
    const nodes = walk('plan', 'in_progress', runs(['plan', 'succeeded'], ['plan', 'running']));
    expect(loopReason(nodes[1]!, nodes[2]!)).toBe('Changes requested, back to Plan');
  });

  it('shows what a person rejected at its gate as rejected', () => {
    const gates: Gate[] = [{ id: 'g', kind: 'plan_approval', status: 'rejected', created: '' }];
    const ran = runs(['plan', 'succeeded']);
    const nodes = passNodes({ station: 'plan', status: 'cancelled', runs: ran, gates });
    expect(read(nodes).at(-1)).toBe('1 Plan: rejected');
  });

  it.each([
    { status: 'waiting', gate: 'open', build: '1 Build: waiting' },
    { status: 'cancelled', gate: 'rejected', build: '1 Build: cancelled' },
  ] as const)('keeps the plan done when a budget gate held the build: $status', (row) => {
    const gates: Gate[] = [{ id: 'g', kind: 'budget', status: row.gate, created: '' }];
    const ran = runs(['plan', 'succeeded']);
    const nodes = passNodes({ station: 'build', status: row.status, runs: ran, gates });
    expect(read(nodes).slice(1, 3)).toEqual(['1 Plan: succeeded', row.build]);
  });

  it('ends at Deploy when done, also when merged by hand during a fix', () => {
    const nodes = walk(
      'deploy',
      'done',
      runs(['build', 'succeeded'], ['review', 'succeeded'], ['build', 'succeeded']),
    );
    expect(read(nodes).slice(-3)).toEqual([
      '2 Build #2: succeeded',
      '2 Review: skipped',
      '2 Deploy: succeeded',
    ]);
  });
});

it('adds up what a station cost, and has no cost rather than $0 when no run has one', () => {
  expect(
    stationCost(runs(['build', 'failed', 2.7], ['build', 'running'], ['build', 'failed', 1])),
  ).toBeCloseTo(3.7);
  expect(stationCost(runs(['build', 'running']))).toBeUndefined();
});

it('knows a free ticket from one whose runs sent no cost, and counts the runs that did not', () => {
  const silent = runs(['plan', 'succeeded'], ['build', 'failed'], ['build', 'running']);
  expect(ticketCost({ cost_usd: 0, runs: silent })).toBeUndefined();
  expect(ticketCost({ cost_usd: 0, runs: runs(['plan', 'succeeded', 0]) })).toBe(0);
  expect(ticketCost({ cost_usd: 0, runs: [] })).toBe(0);
  expect(uncosted(silent)).toBe(2);
});

it('writes money and time short', () => {
  expect([undefined, 0, 0.004, 0.15, 1234.5].map(money)).toEqual([
    '–',
    '$0.00',
    '<$0.01',
    '$0.15',
    '$1,234.50',
  ]);
  expect([42_000, 14 * 60_000, 70 * 60_000, 120 * 60_000, 75 * 3_600_000].map(duration)).toEqual([
    '42s',
    '14m',
    '1h 10m',
    '2h',
    '3d 3h',
  ]);
});
