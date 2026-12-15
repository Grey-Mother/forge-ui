import { describe, expect, it } from 'vitest';
import { dodOf, mapBoard, mapDesign, mapTicket, repositoriesOf, toSql } from './import-board.mjs';

const NOW = 1_800_000_000_000;
let n = 0;
const options = { number: 7, now: NOW, uuid: () => `id-${++n}` };
const PLAN = `## Repos
[example/api](https://github.com/example/api)

## Goal
Limit requests.

## Done when
- [ ] A client over its limit gets 429.
- [x] Limits are shared.
`;
const ticket = (over = {}) => ({
  id: 'b1',
  num: 7,
  title: 'Rate limit the API',
  desc: 'Limit every endpoint.',
  part: 'Forge Backend',
  who: 'Maya',
  prio: 'high',
  col: 'ready',
  createdAt: 1000,
  updatedAt: 2000,
  ...over,
});
const runs = (m) => m.stations.map((r) => `${r.name} ${r.status}`);
const gates = (m) => m.gates.map((g) => `${g.kind} ${g.status}`);

describe('mapTicket', () => {
  it('keeps the key, owner, part and times, and sets what forge sets on create', () => {
    expect(mapTicket(ticket(), options).ticket).toMatchObject({
      key: 'GM-007',
      title: 'Rate limit the API',
      description: 'Limit every endpoint.',
      type: 'triage',
      origin: 'import',
      user_id: 'maya',
      tags: ['forge-backend'],
      priority: 'high',
      risk_level: null,
      auto_approve: false,
      config_version: 1,
      created: 1000,
      modified: 2000,
    });
  });

  it("ranks a ticket by the board's order, or newest first without one", () => {
    expect(mapTicket(ticket({ order: 3.5 }), options).ticket.rank).toBe(3.5);
    expect(mapTicket(ticket(), options).ticket.rank).toBe(-1000);
    expect(mapTicket(ticket({ createdAt: undefined }), options).ticket.rank).toBe(-NOW);
  });

  it('fills in what forge requires when the board has nothing', () => {
    const { ticket: t } = mapTicket(ticket({ desc: ' ', who: '', part: '', prio: '' }), options);
    expect(t).toMatchObject({
      description: 'Rate limit the API',
      user_id: 'unassigned',
      tags: [],
      priority: null,
      repositories: ['Grey-Mother/forge'],
      dod: ['Imported from the Grey Mother board'],
    });
  });

  it.each([
    ['ready', {}, 'intake', 'ready', [], []],
    ['plan', { plan: PLAN }, 'plan', 'waiting', ['plan succeeded'], ['plan_approval open']],
    ['plan', {}, 'plan', 'in_progress', ['plan requested'], []],
    [
      'doing',
      { plan: PLAN, approved: true },
      'build',
      'in_progress',
      ['plan succeeded', 'build running'],
      ['plan_approval approved'],
    ],
    ['doing', {}, 'build', 'in_progress', ['build running'], []],
    [
      'review',
      { plan: PLAN },
      'review',
      'waiting',
      ['plan succeeded', 'build succeeded', 'review succeeded'],
      ['code_review open'],
    ],
    [
      'done',
      { plan: PLAN },
      'deploy',
      'done',
      ['plan succeeded', 'build succeeded', 'review succeeded'],
      ['plan_approval approved', 'code_review approved'],
    ],
    [
      'done',
      {},
      'deploy',
      'done',
      ['build succeeded', 'review succeeded'],
      ['plan_approval approved', 'code_review approved'],
    ],
  ])('column %s %j is station %s, status %s', (col, over, station, status, wantRuns, wantGates) => {
    const mapped = mapTicket(ticket({ col, ...over }), options);
    expect(mapped.ticket).toMatchObject({ station, status });
    expect(runs(mapped)).toEqual(wantRuns);
    expect(gates(mapped)).toEqual(wantGates);
  });

  it('leaves at most one open run per ticket, which forge enforces with an index', () => {
    for (const col of ['ready', 'plan', 'doing', 'review', 'done']) {
      const open = mapTicket(ticket({ col }), options).stations.filter((r) =>
        ['requested', 'running'].includes(r.status),
      );
      expect(open.length).toBeLessThanOrEqual(1);
    }
  });

  it('starts an open run now, so the run timeout counts from the import', () => {
    const [run] = mapTicket(ticket({ col: 'plan' }), options).stations;
    expect(run).toMatchObject({ created: NOW, modified: NOW, output: null });
  });

  it('writes run outputs in the shape of the agent output document', () => {
    const pr = 'https://github.com/example/api/pull/41';
    const mapped = mapTicket(
      ticket({ col: 'review', plan: PLAN, pr, review: 'Looks right.' }),
      options,
    );
    const [plan, build, review] = mapped.stations;
    expect(plan.output).toMatchObject({
      version: 1,
      run_id: plan.id,
      ticket_id: mapped.ticket.id,
      agent_type: 'plan',
      status: 'succeeded',
      error: null,
      result: {
        title: 'Rate limit the API',
        plan_md: PLAN,
        repos: [{ repo: 'example/api', access: 'write' }],
      },
    });
    expect(build.output).toMatchObject({
      agent_type: 'code',
      result: { pull_requests: [{ repo: 'example/api', number: 41, url: pr }] },
    });
    // forge reads result.reviews[].verdict
    expect(review.output.result.reviews).toEqual([
      { repo: 'example/api', number: 41, url: pr, verdict: 'approve', summary: 'Looks right.' },
    ]);
  });

  it('records who approved a gate, and nobody on an open one', () => {
    const [approved] = mapTicket(ticket({ col: 'doing', approved: true }), options).gates;
    expect(approved).toMatchObject({ decided_by: 'maya', decided: 2000 });
    const [open] = mapTicket(ticket({ col: 'review' }), options).gates;
    expect(open).toMatchObject({ decided_by: null, decided: null });
  });
});

describe('repositories and done criteria', () => {
  it('finds repositories in the description, the pull request and the plan, once each', () => {
    expect(
      repositoriesOf({
        desc: 'Repo: Example/api. See https://github.com/example/web/issues/3.',
        pr: 'https://github.com/example/api/pull/41',
        plan: PLAN,
      }),
    ).toEqual(['Example/api', 'example/web']);
  });

  it("reads the plan's done criteria without their checkboxes", () => {
    expect(dodOf({ plan: PLAN })).toEqual([
      'A client over its limit gets 429.',
      'Limits are shared.',
    ]);
    expect(dodOf({ plan: '## Goal\nx' })).toEqual(['Imported from the Grey Mother board']);
  });

  it('folds nested bullets into their parent item', () => {
    const plan = `## Done when
- [ ] Tests pass.
- [ ] Hook:
  - Bad signature → 401.
  - A redelivery applies once.
- [ ] Merge
  - Merged PRs are skipped`;
    expect(dodOf({ plan })).toEqual([
      'Tests pass.',
      'Hook: Bad signature → 401; A redelivery applies once.',
      'Merge: Merged PRs are skipped.',
    ]);
  });
});

describe('mapBoard and toSql', () => {
  const board = [
    ticket(),
    ticket({ id: 'b2', num: undefined, createdAt: 5 }),
    ticket({ id: 'b3', num: 12 }),
  ];

  it('gives tickets without a number the next ones', () => {
    expect(mapBoard(board, { now: NOW }).map((m) => m.ticket.key)).toEqual([
      'GM-013',
      'GM-007',
      'GM-012',
    ]);
  });

  it('replaces earlier imports in one transaction and moves the key sequence past them', () => {
    const sql = toSql(mapBoard([ticket({ title: "It's done", col: 'review' })], { now: NOW }));
    const lines = sql.split('\n');
    expect(lines[0]).toBe('BEGIN;');
    expect(lines[1]).toBe("DELETE FROM tickets WHERE origin = 'import';");
    expect(lines.at(-1)).toBe('COMMIT;');
    expect(lines.at(-2)).toContain("setval('tickets_key_seq', GREATEST(7,");
    expect(sql).toContain("'It''s done'");
    expect(sql).toContain("ARRAY['forge-backend']::text[]");
    expect(lines.filter((l) => l.startsWith('INSERT INTO stations'))).toHaveLength(2);
    expect(lines.filter((l) => l.startsWith('INSERT INTO gates'))).toHaveLength(1);
  });
});

describe('designs', () => {
  const design = {
    id: 'd1',
    name: 'API reference',
    url: 'https://example.com/designs/api',
    createdAt: '1000',
  };
  const uuid = () => 'a1';

  it('become design artifacts, with times in epoch ms and import as the owner', () => {
    expect(mapDesign(design, { now: NOW, uuid })).toEqual({
      id: 'a1',
      type: 'design',
      name: 'API reference',
      url: 'https://example.com/designs/api',
      user_id: 'import',
      created: 1000,
      modified: 1000,
    });
  });

  it('keep their creator when the board has one, and fall back to now and the url', () => {
    expect(mapDesign({ url: design.url, by: 'Maya' }, { now: NOW, uuid })).toMatchObject({
      name: design.url,
      user_id: 'maya',
      created: NOW,
    });
  });

  it('are skipped when forge would refuse the url', () => {
    expect(mapDesign({ ...design, url: 'ftp://example.com/x' }, { now: NOW })).toBeUndefined();
    expect(
      mapDesign({ ...design, url: `https://example.com/${'x'.repeat(512)}` }, { now: NOW }),
    ).toBeUndefined();
    expect(mapDesign({ ...design, url: undefined }, { now: NOW })).toBeUndefined();
  });

  it('are inserted once per url, and only where forge has an artifacts table', () => {
    const sql = toSql([], [mapDesign(design, { now: NOW, uuid })]);
    expect(sql).toContain("IF to_regclass('artifacts') IS NOT NULL THEN");
    expect(sql).toContain(
      "INSERT INTO artifacts (id, type, name, url, user_id, created, modified) VALUES ('a1', 'design', 'API reference', 'https://example.com/designs/api', 'import', 1000, 1000) ON CONFLICT (url) DO NOTHING;",
    );
    expect(toSql([])).not.toContain('artifacts');
  });
});
