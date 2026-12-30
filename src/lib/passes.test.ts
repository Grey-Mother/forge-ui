import { describe, expect, it } from 'vitest';
import type { RunSummary, RunStatus, RunUsage } from '../api/types';
import type { GateKind, Station, Ticket, Gate } from '../api/types';
import { duration, money } from './format';
import { stationCost, loopReason, ticketCost, costLabel, paymentOf } from './passes';
import { passCount, passNodes, uncosted, spentOn } from './passes';

/** Runs are created ten minutes apart, the first at 0. */
const minute = (m: number): string => new Date(Date.UTC(2026, 11, 20, 10, m)).toISOString();
const runs = (...list: [Station, RunStatus, number?][]): RunSummary[] =>
  list.map(([station, status, cost_usd], i) => ({
    id: `r${i}`,
    station,
    status,
    attempt: list.slice(0, i + 1).filter(([n]) => n === station).length,
    created: minute(i * 10),
    cost_usd,
  }));

const walk = (station: Station, status: Ticket['status'], list: RunSummary[], gates: Gate[] = []) =>
  passNodes({ station, status, runs: list, gates });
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
      [{ id: 'g', kind: 'code_review', status: 'changes_requested', created: minute(25) }],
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

  it('shows a build sent back at Check the UI as changes requested, not as failed checks', () => {
    const nodes = walk(
      'build',
      'waiting',
      runs(['plan', 'succeeded'], ['build', 'succeeded'], ['build', 'succeeded']),
      [
        { id: 'g1', kind: 'ui_check', status: 'changes_requested', created: minute(15) },
        { id: 'g2', kind: 'ui_check', status: 'open', created: minute(25) },
      ],
    );
    expect(read(nodes).slice(2)).toEqual([
      '1 Build #1: changes',
      '2 Build #2: waiting',
      '2 Review: pending',
      '2 Deploy: pending',
    ]);
    expect(loopReason(nodes[2]!, nodes[3]!)).toBe('Changes requested, back to Build');
    expect(nodes.map((n) => n.gates.map((gate) => gate.id)).slice(2, 4)).toEqual([['g1'], ['g2']]);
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
        ['plan_approval', 'approved', 15],
        ['code_review', 'approved', 35], // its merge failed
        ['code_review', 'changes_requested', 36],
        ['code_review', 'open', 65],
      ] as [GateKind, Gate['status'], number][]
    ).map(([kind, status, m], i): Gate => ({ id: `g${i}`, kind, status, created: minute(m) }));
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
    const nodes = passNodes({ station: 'deploy', status: 'in_progress', gates, runs: ran });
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
      const nodes = passNodes({
        station: 'build',
        status: 'in_progress',
        runs: [
          ...built,
          { id: 'r3', station: 'build', status: 'running', attempt: 3, created: minute(30) },
        ],
        gates: [gateAt(25, 'changes_requested')],
      });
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
        const nodes = passNodes({ station, status, runs: built, gates: [gateAt(25, gate)] });
        const review = nodes.findIndex((n) => n.station === 'review');
        expect(tail(nodes.slice(0, review + 1), 2)).toEqual([
          '2 Build #2: succeeded []',
          `2 Review: ${state} [g25]`,
        ]);
      },
    );
  });

  it('keeps a plan sent back by a person as changes requested', () => {
    const ran = runs(['plan', 'succeeded'], ['plan', 'running']);
    const nodes = walk('plan', 'in_progress', ran, [
      { id: 'g', kind: 'plan_approval', status: 'changes_requested', created: minute(5) },
    ]);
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

describe('who paid for a run', () => {
  const run = (over: Partial<RunSummary>): RunSummary => ({
    id: 'r',
    station: 'build',
    status: 'succeeded',
    attempt: 1,
    created: minute(0),
    ...over,
  });
  const usage: RunUsage = {
    input_tokens: 1_000,
    output_tokens: 200,
    reasoning_tokens: 30,
    cache_read_tokens: 4_000,
    cache_write_tokens: 5,
  };

  it.each<{ over: Partial<RunSummary>; payer?: string; reason?: string; spent?: string }>([
    { over: { paid_by: 'plan' }, payer: 'Claude plan', spent: '5.2K tokens' },
    { over: { paid_by: 'gateway', cost_usd: 1.5 }, payer: 'LiteLLM', spent: '$1.50' },
    {
      over: { paid_by: 'gateway', cost_usd: 1.5, status: 'failed', fallback_reason: 'refused' },
      payer: 'LiteLLM',
      reason: 'Claude refused the creator’s token',
      spent: '$1.50',
    },
    {
      over: { paid_by: 'gateway', status: 'running', fallback_reason: 'no_token' },
      payer: 'LiteLLM',
      reason: 'the ticket’s creator has no Claude token',
    },
    {
      over: { paid_by: 'plan', status: 'failed', fallback_reason: 'limit' },
      payer: 'The plan could not pay',
      reason: 'the creator’s plan reached its limit',
    },
    {
      over: { paid_by: 'plan', status: 'failed', fallback_reason: 'no_token' },
      payer: 'The plan could not pay',
      reason: 'the ticket’s creator has no Claude token',
    },
    {
      over: { paid_by: 'gateway', status: 'failed', fallback_reason: 'limit' },
      payer: 'LiteLLM',
      reason: 'the creator’s plan reached its limit',
    },
    { over: { cost_usd: 0.62 }, spent: '$0.62' },
    { over: {} },
  ])('says $payer, $reason and $spent for $over', ({ over, payer, reason, spent }) => {
    const record: RunSummary = run(over);
    expect(paymentOf(record)).toEqual(payer && { payer, reason });
    expect(spentOn(record, usage)).toBe(spent);
  });

  it('has no token count for a plan run whose usage is not known', () => {
    expect(spentOn(run({ paid_by: 'plan' }))).toBeUndefined();
    expect(spentOn(run({ paid_by: 'plan' }), { model: 'claude-opus-5-5' })).toBeUndefined();
  });

  it('misses no cost of a run on a plan, but does of a LiteLLM run that never reported', () => {
    const ended: RunSummary[] = [
      run({ paid_by: 'plan' }),
      run({ paid_by: 'plan', status: 'failed', fallback_reason: 'limit' }),
      run({ paid_by: 'gateway', status: 'failed', fallback_reason: 'no_token' }),
    ];
    expect(uncosted(ended)).toBe(1);
  });

  it.each([
    { given: 'only plan runs', others: [], label: 'Claude plan' },
    {
      given: 'a plan run and a paid LiteLLM run',
      others: [run({ paid_by: 'gateway', cost_usd: 1.5 })],
      label: '$1.50',
    },
    {
      given: 'a plan run and a LiteLLM run that never reported',
      others: [run({ paid_by: 'gateway', status: 'failed' })],
      label: '–',
    },
    {
      given: 'a plan run and one its plan could not pay for',
      others: [run({ paid_by: 'plan', status: 'failed', fallback_reason: 'limit' })],
      label: '–',
    },
  ])('adds up $given to $label', ({ others, label }) => {
    const ran: RunSummary[] = [run({ paid_by: 'plan' }), ...others];
    expect(costLabel(stationCost(ran), ran)).toBe(label);
    // NOTE: forge's own post to Slack changes no total, whether it was sent or cut short.
    const post: RunSummary = run({ station: 'deploy', cost_usd: 0 });
    const posted: RunSummary[] = [...ran, post, { ...post, cost_usd: undefined }];
    expect(costLabel(stationCost(posted), posted)).toBe(label);
    expect(uncosted(posted)).toBe(uncosted(ran));
  });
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
