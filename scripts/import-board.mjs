// Imports a Grey Mother board export into forge's Postgres, keeping each ticket's key and its
// place on the board. The board's designs become artifacts of type `design`. Reads src/seed/board.local.json, or src/seed/demo.json when that is missing.
//
//   pnpm import:board             write to Postgres through `docker exec`
//   pnpm import:board --dry-run   print the SQL instead
//
// Forge must be running: every ticket keeps a copy of the pipeline it was made under, and forge
// answers the one to copy.
//
// Env: FORGE_PG_CONTAINER (postgres), FORGE_PG_USER (postgres), FORGE_PG_DB (forge),
// FORGE_API_URL (http://localhost:4500), TICKET_KEY_PREFIX (GM).
// Run it again at any time: it first deletes the tickets it imported before, that is those with
// origin = 'import' and a key it writes again, or that key zero-padded as the earlier script wrote
// it (GM-007 for GM-7). A ticket a forge client created with origin 'import' and one of those keys
// goes too, with its runs, gates and pull requests. A ticket dropped from the board since the last
// import is not deleted: it stays in forge.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FALLBACK_REPO = 'Grey-Mother/forge';
const FALLBACK_DOD = 'Imported from the Grey Mother board';
const MS_PER_SECOND = 1000;
const PRIORITIES = ['low', 'medium', 'high', 'critical'];

const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** The body of the first `## heading` section whose title matches. */
function section(markdown, title) {
  const lines = (markdown ?? '').split('\n');
  const start = lines.findIndex((l) => /^#{1,6}\s/.test(l) && title.test(l.replace(/^#+\s*/, '')));
  if (start < 0) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^#{1,6}\s/.test(l));
  return rest.slice(0, end < 0 ? undefined : end).join('\n');
}

/** owner/repo names: GitHub links, and "Repo: owner/repo" lines. First spelling wins. */
export function repositoriesOf(ticket) {
  const text = [ticket.desc, ticket.pr, section(ticket.plan, /^repos?\b/i)].join('\n');
  const found = [
    ...text.matchAll(/github\.com\/([\w.-]+\/[\w.-]+)|\bRepos?:\s*([\w.-]+\/[\w.-]+)/gi),
  ].map((m) => (m[1] ?? m[2]).replace(/\.git$|\.$/, ''));
  const seen = new Set();
  const repos = found.filter((r) => !seen.has(r.toLowerCase()) && seen.add(r.toLowerCase()));
  return repos.length ? repos : [FALLBACK_REPO];
}

/**
 * The plan's done criteria, one per top-level bullet. Nested bullets belong to their parent item,
 * so "Hook:" with sub-bullets becomes one item: "Hook: a; b."
 */
export function dodOf(ticket) {
  const items = [];
  let top;
  for (const line of section(ticket.plan, /^(done\b|definition of done|acceptance)/i).split('\n')) {
    const match = line.match(/^(\s*)(?:[-*]|\d+\.)\s+(?:\[[ xX]\]\s*)?(.+)/);
    if (!match) continue;
    const [, indent, text] = match;
    top ??= indent.length;
    if (indent.length <= top || !items.length) items.push({ text: text.trim(), subs: [] });
    else items.at(-1).subs.push(text.trim().replace(/[.;]$/, ''));
  }
  const dod = items.map(({ text, subs }) =>
    subs.length ? `${text.replace(/[:.]?$/, ':')} ${subs.join('; ')}.` : text,
  );
  return dod.length ? dod : [FALLBACK_DOD];
}

const pullRequest = (url) => {
  const m = url?.match(/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/);
  return m && { repository: m[1], number: Number(m[2]), url };
};

/**
 * One board ticket as forge rows: the ticket, its runs and its gates.
 * `number` is the key's number; `now` is when the import runs;
 * `pipeline` is forge's own, which its gates, skips and retries follow.
 */
export function mapTicket(ticket, { number, now, pipeline, prefix = 'GM', uuid = randomUUID }) {
  const id = uuid();
  // Written as forge writes keys, so tickets_key_unique refuses one forge already gave out.
  const key = `${prefix}-${number}`;
  const who = (ticket.who ?? '').trim();
  const created = ticket.createdAt ?? now;
  const modified = Math.max(ticket.updatedAt ?? created, created);
  const repositories = repositoriesOf(ticket);
  const pr = pullRequest(ticket.pr);
  const hasPlan = !!ticket.plan?.trim();

  // The agent's output document (agent: docs/output.md), which forge stores whole.
  const run = (station, status, result, at = modified) => {
    const runId = uuid();
    const agent_type = station === 'build' ? 'code' : station;
    return {
      id: runId,
      ticket_id: id,
      ticket_key: key,
      station,
      status,
      attempt: 1,
      output: result
        ? { version: 1, run_id: runId, ticket_id: id, agent_type, status, error: null, result }
        : null,
      // Only an ended run has a result.
      finished: result ? at : null,
      created: at,
      modified: at,
    };
  };
  const gate = (kind, status, at = modified) => ({
    id: uuid(),
    ticket_id: id,
    kind,
    status,
    decided_by: status === 'open' ? null : who.toLowerCase() || 'import',
    decided: status === 'open' ? null : at,
    comment: null,
    created: at,
    modified: at,
  });

  const planRun = () =>
    run(
      'plan',
      'succeeded',
      {
        title: ticket.title,
        repositories,
        plan_md: ticket.plan,
      },
      ticket.planAt ?? modified,
    );
  const buildRun = () =>
    run('build', 'succeeded', {
      pull_requests: pr ? [{ ...pr, state: 'open' }] : [],
      unpublished: [],
    });
  // forge reads result.reviews[].verdict; the board's review notes go in the summary.
  const reviewRun = () =>
    run('review', 'succeeded', {
      reviews: [{ ...pr, verdict: 'approve', summary: ticket.review ?? '' }],
      missing: [],
    });

  // The row forge keeps per pull request of a build run; without it an approve merges nothing.
  const pullRequests = (build) =>
    pr
      ? [
          {
            id: uuid(),
            ticket_id: id,
            run_id: build.id,
            repo: pr.repository.toLowerCase(),
            number: pr.number,
            url: pr.url,
            merged: ticket.col === 'done' ? modified : null,
            merge_error: null,
            created: modified,
            modified,
          },
        ]
      : [];

  let station = 'intake';
  let status = 'ready';
  let build;
  const runs = [];
  const gates = [];
  switch (ticket.col) {
    case 'plan':
      station = 'plan';
      if (hasPlan) {
        status = 'waiting';
        runs.push(planRun());
        gates.push(gate('plan_approval', 'open', ticket.planAt ?? modified));
      } else {
        status = 'in_progress';
        // Requested now, so forge's run timeout counts from the import.
        runs.push(run('plan', 'requested', null, now));
      }
      break;
    case 'doing':
      station = 'build';
      status = 'in_progress';
      if (hasPlan) runs.push(planRun());
      if (ticket.approved) gates.push(gate('plan_approval', 'approved'));
      runs.push(run('build', 'running', null, now));
      break;
    case 'review':
      station = 'review';
      status = 'waiting';
      if (hasPlan) runs.push(planRun());
      build = buildRun();
      runs.push(build, reviewRun());
      gates.push(gate('code_review', 'open'));
      break;
    case 'done':
      station = 'deploy';
      status = 'done';
      if (hasPlan) runs.push(planRun());
      build = buildRun();
      runs.push(build, reviewRun());
      gates.push(gate('plan_approval', 'approved'), gate('code_review', 'approved'));
      break;
  }

  return {
    ticket: {
      id,
      key,
      title: ticket.title.slice(0, 300),
      description: ticket.desc?.trim() ? ticket.desc : ticket.title,
      // The values forge's own create sets (tickets.model.ts).
      type: 'triage',
      status,
      origin: 'import',
      risk_level: null,
      risk_reason: null,
      repositories,
      tags: ticket.part ? [slug(ticket.part)] : [],
      priority: PRIORITIES.includes(ticket.prio) ? ticket.prio : null,
      dod: dodOf(ticket),
      project_id: null,
      pipeline_id: uuid(),
      // The board keeps who claimed a ticket, not who created it.
      user_id: 'import',
      station,
      auto_approve: false,
      pipeline,
      // The board's own order where it has one, in forge's scale: the board counts seconds and
      // forge ranks by -ms. Otherwise forge's default, newest on top.
      rank: Number.isFinite(ticket.order) ? ticket.order * MS_PER_SECOND : -created,
      created,
      modified,
    },
    runs,
    gates,
    pull_requests: build ? pullRequests(build) : [],
  };
}

/**
 * A board design as a forge artifact of type `design`, or undefined when forge would refuse its
 * url. Forge keeps artifact times as epoch ms, like tickets.
 */
export function mapDesign(design, { now, uuid = randomUUID }) {
  const url = httpsOrS3(design.url);
  if (!url) return undefined;
  const created = Number(design.createdAt) || now;
  return {
    id: uuid(),
    type: 'design',
    name: (design.name?.trim() || url).slice(0, 300),
    // A link's content is its link.
    content: url,
    user_id: (design.by ?? design.who ?? '').trim().toLowerCase() || 'import',
    created,
    modified: created,
  };
}
const httpsOrS3 = (url) =>
  typeof url === 'string' && url.length <= 512 && /^(https|http|s3):\/\/\S+$/.test(url) ? url : '';

/** Every ticket mapped. Tickets without a number get the next ones, oldest first. */
export function mapBoard(tickets, options) {
  let next = Math.max(0, ...tickets.map((t) => t.num ?? 0));
  return [...tickets]
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
    .map((t) => mapTicket(t, { ...options, number: t.num ?? ++next }));
}

// ---- SQL ----

const text = (v) => `'${String(v).replaceAll('\0', '').replaceAll("'", "''")}'`;
// jsonb refuses an escaped NUL and a lone surrogate, which JSON.stringify writes as escapes.
const storable = (_key, v) => (typeof v === 'string' ? v.replaceAll('\0', '').toWellFormed() : v);
const literal = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `ARRAY[${v.map(text).join(', ')}]::text[]`;
  if (typeof v === 'object') return `${text(JSON.stringify(v, storable))}::jsonb`;
  return text(v);
};
// NaN or Infinity would reach Postgres as a bare word, and fail without saying which value it was.
const value = ([column, v]) => {
  if (typeof v === 'number' && !Number.isFinite(v))
    throw new Error(`${column} is ${v}, not a number`);
  return literal(v);
};
const insert = (table, row, onConflict = '') =>
  `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.entries(row).map(value).join(', ')})${onConflict};`;

/** One mapped ticket's inserts. A value Postgres would refuse names the ticket it came from. */
function ticketSql(m) {
  try {
    return [
      insert('tickets', m.ticket),
      ...m.runs.map((r) => insert('runs', { reason: null, ...r })),
      ...m.gates.map((g) => insert('gates', g)),
      // A pull request forge already has belongs to a ticket made in forge; it stays there.
      ...(m.pull_requests ?? []).map((p) =>
        insert('pull_requests', p, ' ON CONFLICT (repo, number) DO NOTHING'),
      ),
    ];
  } catch (error) {
    throw new Error(`${m.ticket.key}: ${error.message}`, { cause: error });
  }
}

const keysOf = (mapped) => mapped.map((m) => m.ticket.key);

// The earlier script padded the number to three digits; their tickets are replaced too.
const padded = (key) => key.replace(/\d+$/, (n) => n.padStart(3, '0'));

export function toSql(mapped, artifacts = []) {
  // The key's number is its trailing digits, whatever dashes the prefix has.
  const max = Math.max(0, ...mapped.map((m) => Number(m.ticket.key.match(/\d+$/)?.[0] ?? 0)));
  const keys = keysOf(mapped);
  const replaced = [...new Set([...keys, ...keys.map(padded)])];
  const replacedTickets = `SELECT id FROM tickets WHERE origin = 'import' AND key = ANY(${literal(replaced)})`;
  return [
    'BEGIN;',
    // A literal escapes only its quotes, which is safe only with standard strings.
    'SET standard_conforming_strings = on;',
    "SET client_encoding = 'UTF8';",
    // Runs outlive their ticket, so they go first; one with a real cost stays for the spend, without its documents.
    `DELETE FROM runs WHERE cost_usd IS NULL AND ticket_id IN (${replacedTickets});`,
    `UPDATE runs SET output = NULL, reason = NULL WHERE ticket_id IN (${replacedTickets});`,
    `DELETE FROM tickets WHERE id IN (${replacedTickets});`,
    ...mapped.flatMap(ticketSql),
    // Artifacts have no origin to delete by, so a re-run skips a design forge already has.
    ...artifacts.map(
      (a) =>
        `INSERT INTO artifacts (${Object.keys(a).join(', ')}) SELECT ${Object.entries(a).map(value).join(', ')} WHERE NOT EXISTS (SELECT 1 FROM artifacts WHERE type = ${literal(a.type)} AND content = ${literal(a.content)});`,
    ),
    // New tickets continue after the highest key, imported or not; the sequence never goes back.
    `SELECT setval('tickets_key_seq', GREATEST(${max}, (SELECT COALESCE(MAX(substring(key from '[0-9]+$')::int), 0) FROM tickets), (SELECT last_value FROM tickets_key_seq), 1));`,
    'COMMIT;',
  ].join('\n');
}

/** How many of this import's pull requests forge kept; one it already had for another ticket is skipped. */
export const keptPullsSql = (mapped) =>
  `SELECT count(*) FROM pull_requests WHERE ticket_id IN (SELECT id FROM tickets WHERE origin = 'import' AND key = ANY(${literal(keysOf(mapped))}));`;

// ---- command line ----

/** Runs the SQL through psql in forge's Postgres container, and answers psql's output. */
function runPsql(sql, keptSql) {
  const {
    FORGE_PG_CONTAINER = 'postgres',
    FORGE_PG_USER = 'postgres',
    FORGE_PG_DB = 'forge',
  } = process.env;
  const psql = [
    'exec',
    '-i',
    FORGE_PG_CONTAINER,
    'psql',
    '-qAt',
    '-U',
    FORGE_PG_USER,
    '-d',
    FORGE_PG_DB,
    '-v',
    'ON_ERROR_STOP=1',
  ];
  const done = spawnSync('docker', psql, {
    input: `${sql}\n${keptSql}\n`,
    stdio: ['pipe', 'pipe', 'inherit'],
    encoding: 'utf8',
  });
  if (done.error || done.status !== 0) {
    console.error(done.error?.message ?? `psql exited with ${done.status}; nothing was imported.`);
    process.exit(1);
  }
  return done.stdout;
}

/** What was imported, by station and status, and how many pull requests forge kept. */
function printSummary(mapped, artifacts, file, stdout) {
  const count = (key) =>
    Object.entries(Object.groupBy(mapped, (m) => m.ticket[key]))
      .map(([k, v]) => `${k} ${v.length}`)
      .join(', ');
  console.log(`Imported ${mapped.length} tickets from ${file}`);
  console.log(`  station: ${count('station')}`);
  console.log(`  status:  ${count('status')}`);
  const pulls = mapped.flatMap((m) => m.pull_requests).length;
  const kept = Number(stdout.trim().split('\n').at(-1));
  console.log(
    `  pull requests: ${kept} of ${pulls} (${pulls - kept} skipped: already linked to another ticket)`,
  );
  console.log(
    `  designs: ${artifacts.length} sent as design artifacts (a url forge already has is left as it is)`,
  );
}

/** The pipeline forge stamps on a new ticket, in the form it stores. */
async function fetchPipeline(forge) {
  const response = await fetch(`${forge}/v1/pipeline`, {
    headers: { 'X-Request-Id': randomUUID(), 'X-User-Id': 'import' },
  });
  if (!response.ok) throw new Error(`it answered ${response.status}`);
  return response.json();
}

async function main() {
  const seed = (name) => fileURLToPath(new URL(`../src/seed/${name}`, import.meta.url));
  const file = [seed('board.local.json'), seed('demo.json')].find(existsSync);
  const { tickets, designs = [] } = JSON.parse(readFileSync(file, 'utf8'));
  const { FORGE_API_URL = 'http://localhost:4500' } = process.env;
  let pipeline;
  try {
    pipeline = await fetchPipeline(FORGE_API_URL);
  } catch (error) {
    console.error(
      `No pipeline from forge at ${FORGE_API_URL}: ${error.cause?.code ?? error.message}. ` +
        'Is a forge newer than 1.2.0 running there? Nothing was imported.',
    );
    process.exit(1);
  }
  const now = Date.now();
  const artifacts = designs.map((d) => mapDesign(d, { now })).filter(Boolean);
  const mapped = mapBoard(tickets, {
    now,
    pipeline,
    prefix: process.env.TICKET_KEY_PREFIX || 'GM',
  });
  const sql = toSql(mapped, artifacts);
  if (process.argv.includes('--dry-run')) return void process.stdout.write(`${sql}\n`);
  const stdout = runPsql(sql, keptPullsSql(mapped));
  printSummary(mapped, artifacts, file, stdout);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
