import { describe, expect, it } from 'vitest';
import type { Station, RunSummary, TicketStatus, TicketSummary } from '../api/types';
import type { ChecksStatus, GateKind, PullRequest, RiskLevel } from '../api/types';
import type { LinkedTicket, UpdateTicket, Ticket, Gate } from '../api/types';
import { epicTicket, linkedTicket, proposedTasks, taskOf } from '../test/helpers';
import * as Board from './board';
import { doingOf, stationSteps } from './pipeline';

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
  pipeline: { id: 'p1', config: '9f2c1e7ab04d5c63', version: 1 },
  user_id: 'maya',
  station: 'intake',
  rank: 0,
  auto_approve: false,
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
    expect(Board.columnOf({ station, status })).toBe(column);
  });

  it('knows which tickets left the factory without shipping', () => {
    expect(
      (['cancelled', 'rolled_back'] as const).every((status) => Board.isClosed({ status })),
    ).toBe(true);
    expect(
      (['ready', 'in_progress', 'waiting', 'done', 'failed'] as const).some((status) =>
        Board.isClosed({ status }),
      ),
    ).toBe(false);
  });
});

describe('isWaitingForChecks', () => {
  const pull = (status?: ChecksStatus, merged?: string): PullRequest => ({
    repository: 'example/api',
    number: 7,
    url: 'https://github.com/example/api/pull/7',
    ...(merged && { merged }),
    ...(status && { checks: { status, failed: [] } }),
  });
  const MERGED = '2026-12-08T10:15:00.000Z';

  it.each<[string, boolean, Partial<TicketSummary>]>([
    [
      'one of its pull requests is pending',
      true,
      { pull_requests: [pull('passed'), pull('pending')] },
    ],
    ['the pending one is merged', false, { pull_requests: [pull('pending', MERGED)] }],
    ['its checks passed', false, { pull_requests: [pull('passed')] }],
    ['its checks failed', false, { pull_requests: [pull('failed')] }],
    ['it has no checks', false, { pull_requests: [pull('none')] }],
    ['its checks were never read', false, { pull_requests: [pull()] }],
    ['it has no pull requests', false, {}],
    ['it is at review', false, { station: 'review', pull_requests: [pull('pending')] }],
    ['it was cancelled', false, { status: 'cancelled', pull_requests: [pull('pending')] }],
  ])('when %s: %s', (_, waits, over) => {
    const t = ticket({ station: 'build', status: 'in_progress', ...over });
    expect(Board.isWaitingForChecks(t)).toBe(waits);
    expect(doingOf(t) === 'Waiting for checks').toBe(waits);
    if (waits) expect(Board.dropHint(t, 'review')).toBe('Forge moves it when its checks finish');
    // Without its runs, the build reads as done while forge waits, and as running otherwise.
    if (t.station === 'build' && t.status === 'in_progress')
      expect(stationSteps(t)[2]!.state).toBe(waits ? 'succeeded' : 'running');
  });
});

describe('an epic', () => {
  it.each<{ name: string; epic: TicketSummary; open: boolean; says: string }>([
    { name: 'open', epic: epicTicket(), open: true, says: '1 of 4 tasks done' },
    {
      name: 'paused',
      epic: epicTicket({ parts_paused: true }),
      open: true,
      says: 'Paused, 1 of 4 tasks done',
    },
    { name: 'done', epic: epicTicket({ status: 'done' }), open: false, says: 'Done' },
    {
      name: 'cancelled',
      epic: epicTicket({ status: 'cancelled' }),
      open: false,
      says: 'Cancelled',
    },
  ])('that is $name is never work of its own, and says how far it is', ({ epic, open, says }) => {
    expect(Board.isEpic(epic)).toBe(true);
    expect(Board.isOpenEpic(epic)).toBe(open);
    expect(Board.isWorking(epic)).toBe(false);
    expect(doingOf(epic)).toBe(says);
    expect(Board.standingOf(epic)).toBe(says);
  });

  it('is no ticket from an older forge, and none of its tasks', () => {
    const planned: TicketSummary = ticket({ station: 'plan', status: 'in_progress' });
    const task: TicketSummary = taskOf(epicTicket(), 1);
    expect([planned, task].map(Board.isEpic)).toEqual([false, false]);
    expect([planned, task].map(Board.isWorking)).toEqual([true, true]);
    expect([planned, task].map(doingOf)).toEqual(['Planning…', 'Building…']);
  });
});

describe('filters', () => {
  it('adds up the values of one facet, and narrows by each other facet', () => {
    const t = ticket({ user_id: 'maya', tags: ['api'] });
    expect(Board.matchesFilter(t, { user: ['theo', 'maya'], tag: ['web', 'api'] })).toBe(true);
    expect(Board.matchesFilter(t, { user: ['theo', 'maya'], tag: ['web'] })).toBe(false);
  });

  it("narrows by a ticket's organization, and never matches one that has none", () => {
    const acme = ticket({ organization: 'acme' });
    expect(Board.matchesFilter(acme, { org: ['acme', 'acme-labs'] })).toBe(true);
    expect(Board.matchesFilter(acme, { org: ['acme-labs'] })).toBe(false);
    // A forge that works with one organization names none on its tickets.
    expect(Board.matchesFilter(ticket({}), { org: ['acme'] })).toBe(false);
    expect(Board.matchesFilter(ticket({}), { org: [] })).toBe(true);
  });

  it('reads back the filter it wrote to the URL, and keeps the other params', () => {
    const filter: Board.TicketFilter = {
      q: 'rate limit',
      scope: 'waiting',
      closed: true,
      epic: ['GM-6', 'GM-7'],
      user: ['maya', 'theo'],
      tag: ['a&b'],
      priority: ['high'],
      risk: [],
      org: ['acme'],
    };
    const params = Board.writeFilter(new URLSearchParams('view=pipeline&tag=old'), filter);
    expect(Board.readFilter(new URLSearchParams(params.toString()))).toEqual(filter);
    expect(params.get('view')).toBe('pipeline');
    expect(Board.writeFilter(params, Board.NO_FILTER).toString()).toBe('view=pipeline');
    expect(Board.readFilter(new URLSearchParams('scope=nonsense')).scope).toBe('all');
  });

  it('narrows to the tasks of the picked epics, and to an epic itself', () => {
    const epic: TicketSummary = epicTicket();
    const task: TicketSummary = taskOf(epic, 1);
    const other: TicketSummary = taskOf(epicTicket({ key: 'GM-7' }), 1);
    const shown = (keys: string[]): string[] =>
      [epic, task, other, ticket()]
        .filter((t) => Board.matchesFilter(t, { epic: keys }))
        .map(({ key }) => key);

    expect(shown(['GM-6'])).toEqual(['GM-6', 'GM-61']);
    expect(shown(['GM-6', 'GM-7'])).toEqual(['GM-6', 'GM-61', 'GM-71']);
    expect(shown(['GM-999'])).toEqual([]);
    expect(shown([])).toHaveLength(4);
  });

  it('picks one epic alone, and lets it go when it was alone', () => {
    const picked = (epic: string[]): string[] =>
      Board.pickEpic({ ...Board.NO_FILTER, epic }, 'GM-6').epic;

    expect(picked([])).toEqual(['GM-6']);
    expect(picked(['GM-7'])).toEqual(['GM-6']);
    expect(picked(['GM-6', 'GM-7'])).toEqual(['GM-6']);
    expect(picked(['GM-6'])).toEqual([]);
  });

  it('finds the tasks of an epic by its key', () => {
    const task: TicketSummary = taskOf(epicTicket(), 1, { key: 'GM-90' });
    expect(Board.matchesFilter(task, { q: 'gm-6' })).toBe(true);
    expect(Board.matchesFilter({ ...task, parent: undefined }, { q: 'gm-6' })).toBe(false);
  });

  it('leaves epics out of the filter menu and of its count', () => {
    expect(Board.MENU_FACETS).toEqual(['user', 'tag', 'priority', 'risk', 'org']);
    expect(Board.filterCount({ ...Board.NO_FILTER, epic: ['GM-6'], tag: ['api'] })).toBe(1);
  });

  it('matches creator, tag and search text', () => {
    const t = ticket();
    expect(Board.matchesFilter(t, { user: ['maya'], tag: ['api'], q: 'RATE' })).toBe(true);
    expect(Board.matchesFilter(t, { q: 'gm-007' })).toBe(true);
    expect(Board.matchesFilter(t, { user: ['theo'] })).toBe(false);
    expect(Board.matchesFilter(t, { tag: ['web'] })).toBe(false);
    expect(Board.matchesFilter(t, { q: 'webhook' })).toBe(false);
    expect(Board.matchesFilter(t, { q: 'cohen' }, () => 'Maya Cohen')).toBe(true);
    expect(Board.matchesFilter(t, { q: 'maya' }, () => 'May')).toBe(true);
    expect(Board.matchesFilter(t, { q: t.user_id })).toBe(true);
  });

  it('finds words that are apart, as the search does', () => {
    const t = ticket({ title: 'Checkout behind a flag' });
    expect(Board.matchesFilter(t, { q: 'checkout flag' })).toBe(true);
    expect(Board.matchesFilter(t, { q: 'checkout banner' })).toBe(false);
  });

  it('counts values, most used first', () => {
    const tickets = [
      ticket({ tags: ['api', 'web'] }),
      ticket({ tags: ['web'] }),
      ticket({ tags: [] }),
    ];
    expect(Board.countBy(tickets, (t) => t.tags)).toEqual([
      ['web', 2],
      ['api', 1],
    ]);
  });
});

describe('stationSteps', () => {
  const states = (t: Parameters<typeof stationSteps>[0]) => stationSteps(t).map((s) => s.state);
  const run = (station: Station, status: RunSummary['status'], attempt = 1): RunSummary => ({
    id: `${station}-${attempt}`,
    station,
    status,
    attempt,
    created: '',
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
      runs: [run('plan', 'succeeded'), run('build', 'failed'), run('build', 'requested', 2)],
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
      states({ station: 'build', status: 'in_progress', runs: [run('build', 'running')] }),
    ).toEqual(['succeeded', 'skipped', 'running', 'pending', 'pending']);
  });

  it('waits for a person even though the last run succeeded', () => {
    expect(
      states({ station: 'plan', status: 'waiting', runs: [run('plan', 'succeeded')] })[1],
    ).toBe('waiting');
  });
});

describe('moving a ticket', () => {
  const gate = (kind: GateKind) => ({
    id: `gate-${kind}`,
    kind,
    created: '2026-12-08T10:15:00.000Z',
  });
  const isBacklogRow = (row: { station: Station; status: TicketStatus }): boolean =>
    row.station === 'intake' && row.status === 'ready';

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
      to: 'plan',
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
    { station: 'build', status: 'waiting', gate: 'ui_check' },
    { station: 'review', status: 'in_progress' },
    { station: 'review', status: 'waiting' },
    { station: 'review', status: 'waiting', gate: 'plan_approval' },
    { station: 'plan', status: 'waiting', gate: 'code_review' },
    { station: 'plan', status: 'waiting', gate: 'budget' },
    { station: 'review', status: 'waiting', gate: 'budget' },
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
    // Its own column and the ones its move takes hold it (Plan too, for any backlog ticket).
    const starts: boolean = isBacklogRow(row);
    const plan: Board.ColumnId[] = starts ? ['plan'] : [];
    const takes: Board.ColumnId[] = [...(row.to ? [row.to] : []), ...plan];
    const holds = Board.COLUMNS.map((c) => c.id).filter((c) => Board.canHold(t, c));
    expect(holds.sort()).toEqual([...new Set([Board.columnOf(t), ...takes])].sort());
  });

  describe('at the gate of a plan with tasks', () => {
    const atPlanGate = (over: Partial<TicketSummary> = {}): TicketSummary =>
      ticket({ station: 'plan', status: 'waiting', gate: gate('plan_approval'), ...over });

    it('has no move, and says to open the ticket', () => {
      const split: TicketSummary = atPlanGate({ proposed_parts: proposedTasks() });
      expect(Board.moveOf(split)).toBeUndefined();
      expect(Board.canHold(split, 'build')).toBe(false);
      expect(Board.dropHint(split, 'build')).toBe(
        'Its plan has tasks. Open it to choose how to build it',
      );

      expect(Board.dropSaid(split, 'build')).toBe(
        'Its plan has tasks. Open it to choose how to build it',
      );
    });

    it('says only who it waits for to someone who cannot decide', () => {
      const split: TicketSummary = atPlanGate({ proposed_parts: proposedTasks() });
      expect(Board.dropHint(Board.withoutGate(split), 'build')).toBe(
        'It waits for a person who can approve it',
      );
    });

    it('moves as before when the list of tasks is empty', () => {
      const whole: TicketSummary = atPlanGate({ proposed_parts: [] });
      expect(Board.moveOf(whole)?.to).toBe('build');
      expect(Board.dropHint(whole, 'build')).toBe('Drop to approve the plan');
    });
  });

  describe('that is a task in the backlog', () => {
    const task: TicketSummary = taskOf(epicTicket(), 1, { station: 'intake', status: 'ready' });

    it('starts at Build, as its epic has the plan', () => {
      expect(Board.moveOf(task)).toEqual({
        to: 'build',
        action: { kind: 'update', body: { status: 'in_progress' } },
        does: 'start it',
      });
    });

    it.each<{ column: Board.ColumnId; hint?: string; said?: string }>([
      { column: 'backlog', hint: undefined, said: undefined },
      {
        column: 'plan',
        hint: 'Its epic already has the plan',
        said: 'Its epic already has the plan',
      },
      { column: 'build', hint: 'Drop to start it', said: 'This starts it' },
      { column: 'review', hint: 'It has to be built first', said: 'It has to be built first' },
      { column: 'done', hint: 'It has to be built first', said: 'It has to be built first' },
    ])('says on $column: $hint', ({ column, hint, said }) => {
      expect(Board.dropHint(task, column)).toBe(hint);
      expect(Board.dropSaid(task, column)).toBe(said);
    });

    it('is an ordinary ticket again once its epic is deleted', () => {
      const alone: TicketSummary = { ...task, parent: undefined };
      expect(Board.moveOf(alone)?.to).toBe('plan');
      expect(Board.dropSaid(alone, 'plan')).toBe('This starts it');
      expect(Board.dropHint(alone, 'build')).toBe('It needs a plan first');
    });

    it('says when only a person starts it, until someone did', () => {
      const byHand: TicketSummary = { ...task, start_by_hand: true };
      expect(Board.standingOf(byHand)).toBe('Start by hand');
      expect(Board.standingOf(task)).toBe('Ready');
      expect(Board.standingOf({ ...byHand, station: 'build', status: 'in_progress' })).toBe(
        'Building…',
      );
    });
  });

  it('says what a drop does, and why it is refused', () => {
    const review = { station: 'review', status: 'waiting' } as const;
    expect(Board.dropHint(ticket(), 'backlog')).toBeUndefined();
    expect(Board.dropHint(ticket(), 'plan')).toBe('Drop to start it');
    expect(Board.dropHint(ticket(), 'build')).toBe('It needs a plan first');
    expect(Board.dropHint(ticket({ ...review, gate: gate('code_review') }), 'done')).toBe(
      'Drop to open it and merge',
    );
    expect(Board.dropHint(ticket({ ...review, gate: gate('budget') }), 'done')).toBe(
      'It reached its spending limit, so decide that first',
    );
    expect(Board.dropHint(ticket(review), 'done')).toBe('It stopped. Open it to try again');
    const atGate = ticket({ ...review, gate: gate('code_review') });
    expect(Board.dropHint(Board.withoutGate(atGate), 'done')).toBe(
      'It waits for a person who can approve it',
    );
    expect(Board.dropHint(ticket({ ...review, status: 'in_progress' }), 'plan')).toBe(
      'Tickets don’t go back',
    );
    expect(Board.dropHint(ticket({ station: 'build', status: 'in_progress' }), 'review')).toBe(
      'Forge moves it when the code is ready',
    );
    expect(Board.dropHint(ticket({ station: 'plan', status: 'failed' }), 'build')).toBe(
      'It stopped. Open it to try again',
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

  it.each([
    {
      name: 'it got there',
      now: { station: 'deploy', status: 'done' },
      said: 'GM-007 moved to Done.',
    },
    {
      name: 'forge left it done at review',
      now: { station: 'review', status: 'done' },
      said: 'GM-007 moved to Done.',
    },
    {
      name: 'the merge failed',
      now: {
        station: 'review',
        status: 'waiting',
        pull_requests: [
          { repository: 'example/api', number: 7, url: 'u', merged: '2026-12-08T10:15:00.000Z' },
          {
            repository: 'example/web',
            number: 9,
            url: 'u',
            merge_error: 'Pull Request is not mergeable',
          },
        ],
      },
      said: 'GM-007 was approved, but its merge failed: Pull Request is not mergeable',
    },
    {
      name: 'it still waits at review',
      now: { station: 'review', status: 'waiting', pull_requests: [] },
      said: 'GM-007 did not move to Done; it is waiting at review.',
    },
    {
      name: 'forge is still merging',
      now: { station: 'review', status: 'in_progress', pull_requests: [] },
      said: 'GM-007 is approved. Forge is still merging it.',
    },
  ] as const)('says how a move to Done went when $name', ({ now, said }) => {
    expect(
      Board.moveOutcome(
        { key: 'GM-007', ...now, pull_requests: [...(now.pull_requests ?? [])] },
        'done',
      ),
    ).toBe(said);
  });

  const api = { repository: 'example/api', number: 7, url: 'u' };
  const web = { repository: 'example/web', number: 9, url: 'u' };
  const old = {
    repository: 'example/docs',
    number: 2,
    url: 'u',
    merged: '2026-12-08T09:00:00.000Z',
  };
  const merged = '2026-12-08T10:15:00.000Z';

  it.each<{ name: string; now: Partial<TicketSummary>; said: string }>([
    {
      name: 'the rest merged meanwhile',
      now: { station: 'deploy', status: 'done', pull_requests: [{ ...api, merged }] },
      said: 'GM-007 moved to Done.',
    },
    {
      name: 'the chosen one merged, whatever an earlier merge did',
      now: { status: 'waiting', pull_requests: [old, { ...api, merged }, web] },
      said: 'GM-007: 1 of 2 merged. It waits for a decision on the rest.',
    },
    {
      name: 'the chosen one merged, and the other has an old merge error',
      now: {
        status: 'waiting',
        pull_requests: [
          { ...api, merged },
          { ...web, merge_error: 'old' },
        ],
      },
      said: 'GM-007: 1 of 2 merged. It waits for a decision on the rest.',
    },
    {
      name: 'the merge of the chosen one failed',
      now: {
        status: 'waiting',
        pull_requests: [
          { ...web, merge_error: 'old' },
          { ...api, merge_error: 'CI failed' },
        ],
      },
      said: 'GM-007 was approved, but its merge failed: CI failed',
    },
    {
      name: 'forge is still merging, and the other has an old merge error',
      now: { status: 'in_progress', pull_requests: [api, { ...web, merge_error: 'old' }] },
      said: 'GM-007 is approved. Forge is still merging it.',
    },
  ])('says how an approval of only one went when $name', ({ now, said }) => {
    const after = ticket({ station: 'review', ...now });
    const chosen = [{ repository: 'Example/API', number: 7 }];

    expect(Board.partialOutcome(after, chosen)).toBe(said);
  });

  const decided = '2026-12-08T10:14:00.000Z';
  const approved: Gate = {
    id: 'g1',
    kind: 'code_review',
    status: 'approved',
    created: '2026-12-08T10:00:00.000Z',
    decided,
    pull_requests: [{ repository: 'Example/API', number: 7 }],
  };

  const later: RunSummary = {
    id: 'r2',
    station: 'review',
    status: 'succeeded',
    attempt: 1,
    created: merged,
  };

  const failedPulls: PullRequest[] = [
    { ...api, merged },
    { ...web, merge_error: 'failed' },
  ];

  const open: Gate = { id: 'g3', kind: 'code_review', status: 'open', created: merged };

  it.each<{ name: string; now: Partial<Ticket>; error?: string }>([
    { name: 'none that counts when the chosen one merged', now: { gates: [approved, open] } },
    {
      name: 'none that counts when a budget was approved since',
      now: {
        gates: [
          approved,
          { ...approved, id: 'g2', kind: 'budget', pull_requests: undefined },
          open,
        ],
      },
    },
    {
      name: 'the error after an approval of all',
      now: { gates: [{ ...approved, pull_requests: undefined }, open] },
      error: 'failed',
    },
    {
      name: 'the error after changes were requested since',
      now: { gates: [approved, { ...approved, id: 'g2', status: 'changes_requested' }, open] },
      error: 'failed',
    },
    {
      name: 'the error after a newer run, whose merge takes all',
      now: { gates: [approved, open], runs: [later] },
      error: 'failed',
    },
    { name: 'the error while the gates are not read yet', now: {}, error: 'failed' },
    {
      name: 'the error while the gates were read before the open one',
      now: { gates: [approved, { ...open, id: 'g2' }] },
      error: 'failed',
    },
  ])('finds $name', ({ now, error }) => {
    expect(Board.lastMergeErrorOf({ gate: open, pull_requests: failedPulls, ...now })).toBe(error);
  });

  it('says where a ticket is when another move did not land', () => {
    expect(Board.moveOutcome(ticket({ station: 'build', status: 'in_progress' }), 'build')).toBe(
      'GM-007 moved to Build.',
    );
    expect(Board.moveOutcome(ticket({ station: 'plan', status: 'waiting' }), 'build')).toBe(
      'GM-007 did not move to Build; it is waiting at plan.',
    );
  });

  it('only a move to Done merges', () => {
    const merging = Board.COLUMNS.map((c) => c.id).filter((to) => Board.mergesOnMove({ to }));
    expect(merging).toEqual(['done']);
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
      to: 'plan',
    });
  });

  it('starts a task at the place it was dropped in Build', () => {
    const over: Partial<TicketSummary> = { station: 'intake', status: 'ready', rank: 5 };
    const task: TicketSummary = taskOf(epicTicket(), 1, over);
    const all: TicketSummary[] = [task, ...tickets];
    const was: Board.ColumnMap = Board.toColumns(all);
    const dropped = (to: Board.ColumnId): ReturnType<typeof Board.dropOf> =>
      Board.dropOf(all, was, Board.moveInColumns(was, task.id, to, 1), task.id, NOW);

    expect(dropped('build')).toEqual({
      action: { kind: 'update', body: { status: 'in_progress', rank: 5 } },
      patch: { station: 'build', status: 'in_progress', gate: undefined, rank: 5 },
      to: 'build',
    });
    expect(dropped('plan')).toBeUndefined();
  });

  it('starts into an empty column with no rank, so forge puts it on top', () => {
    const lone = [ticket({ id: 'a', rank: 10 })];
    const was = Board.toColumns(lone);
    expect(Board.dropOf(lone, was, Board.moveInColumns(was, 'a', 'plan', 0), 'a', NOW)).toEqual({
      action: { kind: 'update', body: { status: 'in_progress' } },
      patch: { station: 'plan', status: 'in_progress', gate: undefined, rank: -NOW },
      to: 'plan',
    });
  });

  it('starts an R0 ticket with repositories into Plan, and refuses it on Build', () => {
    const r0 = ticket({ key: 'GM-9', risk: { level: 'R0' }, repositories: ['example/api'] });
    expect(Board.moveOf(r0)?.to).toBe('plan');
    expect(Board.dropsOn(r0, 'build')).toBe(false);
    expect(Board.dropHint(r0, 'build')).toBe('It needs a plan first');
  });

  it('approves the review on a drop in Done, and expects the ticket done on top', () => {
    const review = { id: 'g2', kind: 'code_review' as const, created: gate.created };
    const waiting = [
      ticket({ id: 'v', station: 'review', status: 'waiting', gate: review }),
      ...tickets,
    ];
    const was = Board.toColumns(waiting);
    expect(Board.dropOf(waiting, was, Board.moveInColumns(was, 'v', 'done', 1), 'v', NOW)).toEqual({
      action: { kind: 'approve', gateId: 'g2' },
      patch: { station: 'deploy', status: 'done', gate: undefined, rank: -NOW },
      to: 'done',
    });
  });

  it('approves the gate, and expects forge to put the ticket on top', () => {
    expect(drop('q', 'build', 1)).toEqual({
      action: { kind: 'approve', gateId: 'g1' },
      patch: { station: 'build', status: 'in_progress', gate: undefined, rank: -NOW },
      to: 'build',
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

describe('a ticket that waits for others', () => {
  const saysReady = (t: TicketSummary): boolean => Board.standingOf(t) === 'Ready to start';
  const linked = (status: TicketStatus): LinkedTicket => linkedTicket({ status });

  it.each<{ name: string; over: Partial<TicketSummary>; ready: boolean }>([
    { name: 'all are done', over: { waits_for: [linked('done'), linked('done')] }, ready: true },
    {
      name: 'one is unfinished',
      over: { waits_for: [linked('done'), linked('waiting')] },
      ready: false,
    },
    { name: 'one is cancelled', over: { waits_for: [linked('cancelled')] }, ready: false },
    { name: 'it waits for none', over: { waits_for: [] }, ready: false },
    { name: 'forge is older', over: {}, ready: false },
    {
      name: 'it was started',
      over: { waits_for: [linked('done')], station: 'plan', status: 'in_progress' },
      ready: false,
    },
  ])('when $name, is ready to start: $ready', ({ over, ready }) => {
    const t: TicketSummary = ticket(over);
    expect(Board.isReadyToStart(t)).toBe(ready);
    expect(saysReady(t)).toBe(ready);
  });

  it('starts anyway with the same body, and leaves an approve as it is', () => {
    const body: UpdateTicket = { status: 'in_progress', rank: 3 };
    expect(Board.startedAnyway({ kind: 'update', body })).toEqual({
      kind: 'update',
      body: { status: 'in_progress', rank: 3, start_anyway: true },
    });

    const approve: Board.TicketAction = { kind: 'approve', gateId: crypto.randomUUID() };
    expect(Board.startedAnyway(approve)).toEqual(approve);
  });
});
