import { describe, expect, it } from 'vitest';
import {
  repositoriesOf,
  keptPullsSql,
  mapDesign,
  mapTicket,
  mapBoard,
  toSql,
  dodOf,
} from './import-board.mjs';

const NOW = 1_800_000_000_000;
let n = 0;
const PIPELINE = { version: 1, config: 'sha', briefs: { work: "Do the ticket's work" } };
const options = { number: 7, now: NOW, pipeline: PIPELINE, uuid: () => `id-${++n}` };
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
const runs = (m) => m.runs.map((r) => `${r.station} ${r.status}`);
const gates = (m) => m.gates.map((g) => `${g.kind} ${g.status}`);

describe('mapTicket', () => {
  it('keeps the key, part and times, and sets what forge sets on create', () => {
    // Unpadded, as forge writes keys, so tickets_key_unique refuses a key forge already gave out.
    expect(mapTicket(ticket(), options).ticket).toMatchObject({
      key: 'GM-7',
      title: 'Rate limit the API',
      description: 'Limit every endpoint.',
      type: 'triage',
      origin: 'import',
      user_id: 'import',
      tags: ['forge-backend'],
      priority: 'high',
      risk_level: null,
      auto_approve: false,
      pipeline: PIPELINE,
      created: 1000,
      modified: 2000,
    });
  });

  it("ranks a ticket by the board's order, or newest first without one", () => {
    // The board counts seconds; forge ranks by -ms.
    expect(mapTicket(ticket({ order: 3.5 }), options).ticket.rank).toBe(3500);
    expect(mapTicket(ticket({ order: -1797262812 }), options).ticket.rank).toBe(-1797262812000);
    expect(mapTicket(ticket(), options).ticket.rank).toBe(-1000);
    expect(mapTicket(ticket({ createdAt: undefined }), options).ticket.rank).toBe(-NOW);
  });

  it.each([
    { col: 'review', merged: null },
    { col: 'done', merged: 2000 },
  ])('gives a $col ticket its pull request row, on the build run', ({ col, merged }) => {
    const pr = 'https://github.com/Example/API/pull/41';
    const m = mapTicket(ticket({ col, pr }), options);
    const build = m.runs.find((r) => r.station === 'build');
    expect(m.pull_requests).toEqual([
      {
        id: expect.any(String),
        ticket_id: m.ticket.id,
        run_id: build.id,
        repo: 'example/api',
        number: 41,
        url: pr,
        merged,
        merge_error: null,
        created: 2000,
        modified: 2000,
      },
    ]);
  });

  it.each([
    { name: 'a review ticket without a pull request', over: { col: 'review' } },
    { name: 'a backlog ticket', over: { col: 'ready', pr: 'https://github.com/a/b/pull/1' } },
    { name: 'a build ticket', over: { col: 'doing', pr: 'https://github.com/a/b/pull/1' } },
  ])('gives $name no pull request row', ({ over }) => {
    expect(mapTicket(ticket(over), options).pull_requests).toEqual([]);
  });

  it('fills in what forge requires when the board has nothing', () => {
    const { ticket: t } = mapTicket(ticket({ desc: ' ', who: '', part: '', prio: '' }), options);
    expect(t).toMatchObject({
      description: 'Rate limit the API',
      user_id: 'import',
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
      const open = mapTicket(ticket({ col }), options).runs.filter((r) =>
        ['requested', 'running'].includes(r.status),
      );
      expect(open.length).toBeLessThanOrEqual(1);
    }
  });

  it('starts an open run now, so the run timeout counts from the import', () => {
    const [run] = mapTicket(ticket({ col: 'plan' }), options).runs;
    expect(run).toMatchObject({ created: NOW, modified: NOW, output: null });
  });

  it('writes run outputs in the shape of the agent output document', () => {
    const pr = 'https://github.com/example/api/pull/41';
    const mapped = mapTicket(
      ticket({ col: 'review', plan: PLAN, pr, review: 'Looks right.' }),
      options,
    );
    const [plan, build, review] = mapped.runs;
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
        repositories: ['example/api'],
      },
    });
    expect(build.output).toMatchObject({
      agent_type: 'code',
      result: { pull_requests: [{ repository: 'example/api', number: 41, url: pr }] },
    });
    // forge reads result.reviews[].verdict
    expect(review.output.result.reviews).toEqual([
      {
        repository: 'example/api',
        number: 41,
        url: pr,
        verdict: 'approve',
        summary: 'Looks right.',
      },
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
      'GM-13',
      'GM-7',
      'GM-12',
    ]);
  });

  it('replaces earlier imports of its keys in one transaction and moves the key sequence past them', () => {
    const sql = toSql(
      mapBoard([ticket({ title: "It's done", col: 'review' })], { now: NOW, pipeline: PIPELINE }),
    );
    const lines = sql.split('\n');
    const replaced =
      "SELECT id FROM tickets WHERE origin = 'import' AND key = ANY(ARRAY['GM-7', 'GM-007']::text[])";
    expect(lines.slice(0, 6)).toEqual([
      'BEGIN;',
      'SET standard_conforming_strings = on;',
      "SET client_encoding = 'UTF8';",
      `DELETE FROM runs WHERE cost_usd IS NULL AND ticket_id IN (${replaced});`,
      `UPDATE runs SET output = NULL, reason = NULL WHERE ticket_id IN (${replaced});`,
      `DELETE FROM tickets WHERE id IN (${replaced});`,
    ]);
    expect(lines.at(-1)).toBe('COMMIT;');
    expect(lines.at(-2)).toContain("setval('tickets_key_seq', GREATEST(7,");
    // Never back: forge may have handed out numbers past the highest key it kept.
    expect(lines.at(-2)).toContain('(SELECT last_value FROM tickets_key_seq), 1));');
    expect(sql).toContain("'It''s done'");
    expect(sql).toContain("ARRAY['forge-backend']::text[]");
    expect(sql).toContain(
      `'{"version":1,"config":"sha","briefs":{"work":"Do the ticket''s work"}}'::jsonb`,
    );
    expect(lines.filter((l) => l.startsWith('INSERT INTO runs'))).toHaveLength(2);
    expect(lines.filter((l) => l.startsWith('INSERT INTO gates'))).toHaveLength(1);
  });

  it('replaces an earlier padded import of each key once, and counts only the pull requests of the keys it wrote', () => {
    const mapped = mapBoard([ticket(), ticket({ id: 'b3', num: 1234 })], { now: NOW });
    expect(toSql(mapped).split('\n')[5]).toBe(
      "DELETE FROM tickets WHERE id IN (SELECT id FROM tickets WHERE origin = 'import' AND key = ANY(ARRAY['GM-7', 'GM-1234', 'GM-007']::text[]));",
    );
    expect(keptPullsSql(mapped)).toBe(
      "SELECT count(*) FROM pull_requests WHERE ticket_id IN (SELECT id FROM tickets WHERE origin = 'import' AND key = ANY(ARRAY['GM-7', 'GM-1234']::text[]));",
    );
  });

  it('inserts a pull request once, and leaves one forge already has', () => {
    const pr = 'https://github.com/example/api/pull/41';
    const sql = toSql(mapBoard([ticket({ col: 'done', pr })], { now: NOW }));
    const rows = sql.split('\n').filter((l) => l.startsWith('INSERT INTO pull_requests'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain(
      "'example/api', 41, 'https://github.com/example/api/pull/41', 2000, NULL",
    );
    expect(rows[0].endsWith(' ON CONFLICT (repo, number) DO NOTHING;')).toBe(true);
  });

  it('reads a key number past a prefix with a dash, and drops NUL and a lone surrogate from stored JSON', () => {
    const mapped = mapBoard([ticket({ col: 'review', review: 'fine\0\ud83d' })], {
      now: NOW,
      prefix: 'GM-X',
    });
    const sql = toSql(mapped);
    expect(mapped[0].ticket.key).toBe('GM-X-7');
    expect(sql).toContain("setval('tickets_key_seq', GREATEST(7,");
    expect(sql).toContain("substring(key from '[0-9]+$')::int");
    expect(sql).toContain('"summary":"fine\ufffd"');
    expect(sql).not.toContain('\\u0000');
    expect(sql).not.toContain('\\ud83d');
  });

  it('refuses a time that is not a number, and names the ticket and the column', () => {
    const mapped = mapBoard([ticket({ createdAt: '2026-12-01T10:00:00Z', updatedAt: undefined })], {
      now: NOW,
    });
    expect(() => toSql(mapped)).toThrow('GM-7: rank is NaN, not a number');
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

  it('become design artifacts, with times in epoch ms and import as the creator', () => {
    expect(mapDesign(design, { now: NOW, uuid })).toEqual({
      id: 'a1',
      type: 'design',
      name: 'API reference',
      content: 'https://example.com/designs/api',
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

  it('are inserted once per link, as plain statements a value cannot break out of', () => {
    const sql = toSql([], [mapDesign({ ...design, name: '$import$; DROP' }, { now: NOW, uuid })]);
    expect(sql).not.toContain('DO $');
    expect(sql).toContain("'$import$; DROP'");
    expect(sql.replace("'$import$; DROP'", "'API reference'")).toContain(
      "INSERT INTO artifacts (id, type, name, content, user_id, created, modified) SELECT 'a1', 'design', 'API reference', 'https://example.com/designs/api', 'import', 1000, 1000 WHERE NOT EXISTS (SELECT 1 FROM artifacts WHERE type = 'design' AND content = 'https://example.com/designs/api');",
    );
    expect(toSql([])).not.toContain('artifacts');
  });
});
