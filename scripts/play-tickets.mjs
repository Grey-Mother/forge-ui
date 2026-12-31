// Plays the agents and GitHub for a local forge, so that tickets really move: to see the Office page
// (or the board) alive without a cluster, a GitHub App or a cent spent. Forge itself is the real one
// and decides everything; people still decide the gates.
//
//   GITHUB_API_URL=http://host.docker.internal:4599 RUN_SWEEP_INTERVAL=5000 pnpm devstack
//   pnpm play              # adds invented tickets when forge has none, then works on them
//   pnpm play --busy       # a working day: colleagues decide most gates, a few are left for you, and
//                          # new tickets keep coming, so there is always work at every stage
//
// Env: FORGE_API_URL (http://localhost:4500), PLAY_GITHUB_PORT (4599), PLAY_SPEED (1; 3 is faster).
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

const FORGE = process.env.FORGE_API_URL ?? 'http://localhost:4500';
const { hostname } = new URL(FORGE);
if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
  // NOTE: it reports runs and approves gates, so never on a forge that people use.
  throw new Error(`Only for a forge on this computer, not ${hostname}`);
}
const SPEED = Number(process.env.PLAY_SPEED ?? 1);
const BUSY = process.argv.includes('--busy');
/** On a busy day: how many gates are left for you, how many tickets are worked on, and lie ready. */
const YOURS = 3;
const ACTIVE = 10;
const READY = 4;
/** No new tickets beyond this many, so that a demo left on overnight does not fill forge. */
const MOST = 150;
/** The least time between two starts, so that not all of them reach the same stage at once. */
const START_MS = 25_000 / SPEED;
const CHECKS_MS = 30_000 / SPEED;

const wait = (ms) => sleep(ms / SPEED);
const between = (low, high) => low + Math.random() * (high - low);

// ---- GitHub ----

const pulls = new Map();
const pullOf = (repo, number) => {
  const key = `${repo}#${number}`.toLowerCase();
  if (!pulls.has(key)) pulls.set(key, { state: 'OPEN', sha: randomUUID(), since: Date.now() });
  return pulls.get(key);
};

function graphql({ query, variables }) {
  const { owner, name, number } = variables;
  if (!number) return { markPullRequestReadyForReview: { clientMutationId: null } };
  const pull = pullOf(`${owner}/${name}`, number);
  if (query.includes('latestOpinionatedReviews')) {
    const reviews = { nodes: [] };
    return {
      repository: {
        pullRequest: {
          state: pull.state,
          headRefOid: pull.sha,
          baseRefName: 'main',
          mergeable: 'MERGEABLE',
          latestOpinionatedReviews: reviews,
          reviews,
        },
      },
    };
  }
  const isOver = Date.now() - pull.since > CHECKS_MS;
  const run = {
    databaseId: number,
    event: 'pull_request',
    url: `https://example.com/${name}/actions/${number}`,
    workflow: { databaseId: 1, name: 'CI' },
  };
  const status = isOver ? 'COMPLETED' : 'IN_PROGRESS';
  const conclusion = isOver ? (pull.isBroken ? 'FAILURE' : 'SUCCESS') : null;
  const checks = ['lint', 'unit tests', 'integration tests'].map((job, i) => ({
    __typename: 'CheckRun',
    databaseId: number * 10 + i,
    name: job,
    status,
    conclusion: conclusion && i !== 1 ? 'SUCCESS' : conclusion,
    detailsUrl: run.url,
    checkSuite: { app: { slug: 'github-actions' }, workflowRun: run },
  }));
  const commit = {
    oid: pull.sha,
    checkSuites: {
      totalCount: 1,
      nodes: [{ status, conclusion, checkRuns: { totalCount: checks.length }, workflowRun: run }],
    },
    statusCheckRollup: {
      contexts: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: checks },
    },
  };
  return {
    repository: {
      pullRequest: { state: pull.state, isDraft: false, commits: { nodes: [{ commit }] } },
    },
  };
}

function github(method, path, body) {
  if (path === '/app') return { slug: 'forge-play' };
  if (path.endsWith('/installation')) return { id: 1 };
  if (path.endsWith('/access_tokens'))
    return { token: 'play', expires_at: new Date(Date.now() + 3_600_000).toISOString() };
  if (path === '/graphql') return { data: graphql(body) };
  const [, repo, number, merge] =
    /^\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)(\/merge)?$/.exec(path) ?? [];
  if (!repo) return undefined;
  const pull = pullOf(repo, Number(number));
  if (merge) pull.state = 'MERGED';
  if (method === 'PATCH' && body.state === 'closed') pull.state = 'CLOSED';
  return {
    number: Number(number),
    node_id: `${repo}#${number}`,
    state: pull.state === 'OPEN' ? 'open' : 'closed',
    merged: pull.state === 'MERGED',
    draft: false,
    title: `Pull request ${number}`,
    head: { sha: pull.sha, ref: 'play', repo: { full_name: repo } },
    base: { ref: 'main', repo: { full_name: repo } },
    user: { login: 'forge-play[bot]' },
  };
}

createServer(async (req, res) => {
  let text = '';
  for await (const chunk of req) text += chunk;
  const answer = github(req.method, req.url, text ? JSON.parse(text) : {});
  res.writeHead(answer ? 200 : 404, { 'content-type': 'application/json' });
  res.end(JSON.stringify(answer ?? { message: 'Not Found' }));
}).listen(Number(process.env.PLAY_GITHUB_PORT ?? 4599));

// ---- forge ----

async function forge(method, path, body, tries = 3) {
  const res = await fetch(`${FORGE}/v1${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-request-id': randomUUID() },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  // A busy forge must not end a run half way.
  if (res.status >= 500 && tries > 1) {
    await wait(2_000);
    return forge(method, path, body, tries - 1);
  }
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : undefined;
}

const TICKETS = [
  ['Remember the last filter on the orders page', 'R2', 'high', 'orders'],
  ['Send a receipt by email after a refund', 'R2', 'medium', 'billing'],
  ['Show delivery times in the customer’s own time zone', 'R1', 'medium', 'storefront'],
  ['Stop double charges when a payment is retried', 'R3', 'critical', 'billing'],
  ['Import products from a spreadsheet', 'R2', 'medium', 'catalog'],
  ['Make search forgive spelling mistakes', 'R1', 'high', 'catalog'],
  ['Move image resizing to its own worker', 'R2', 'low', 'media'],
  ['Let people save a basket for later', 'R2', 'medium', 'storefront'],
  ['Alert when the queue is older than a minute', 'R1', 'medium', 'orders'],
  ['Dark mode for the store', 'R1', 'low', 'storefront'],
  ['Delete an account and all its data', 'R3', 'high', 'accounts'],
  ['Sign in with a passkey', 'R3', 'medium', 'accounts'],
  ['Retry webhooks that a shop did not take', 'R2', 'medium', 'orders'],
  ['Gift cards at checkout', 'R2', 'low', 'billing'],
  ['Show stock per shop on the product page', 'R1', 'medium', 'catalog'],
  ['Let support resend an order email', 'R1', 'low', 'orders'],
  ['Round taxes the same way everywhere', 'R3', 'high', 'billing'],
  ['Faster first load of the home page', 'R2', 'high', 'storefront'],
  ['Export orders as a spreadsheet', 'R1', 'medium', 'orders'],
  ['Crop product photos to a square', 'R1', 'low', 'media'],
  ['Warn before a card expires', 'R2', 'medium', 'billing'],
  ['Sort reviews by how helpful they are', 'R1', 'low', 'catalog'],
  ['Log out all devices at once', 'R2', 'high', 'accounts'],
  ['Keep the basket when someone signs in', 'R2', 'high', 'storefront'],
];
/** How many of them start at once; the rest is the backlog. */
const STARTED = 9;
const FIRST = 14;
/** Its builds fail, so it ends up stopped. */
const UNLUCKY = 'Move image resizing to its own worker';

async function seed() {
  const { metadata } = await forge('GET', '/tickets?limit=1');
  if (metadata.total) return;
  for (const [i, ticket] of TICKETS.slice(0, FIRST).entries()) {
    await add(ticket, i < STARTED ? 'in_progress' : 'ready');
    if (i < STARTED) await wait(4_000);
  }
}

const add = ([title, level, priority, repo], status) =>
  forge('POST', '/tickets', {
    title,
    description: `## What we want\n\n${title}, in \`${repo}\`.\n\n## Why\n\nPeople ask for it every week.`,
    origin: 'api',
    type: title.startsWith('Stop') ? 'bug' : 'feature',
    priority,
    risk: { level, reason: 'Invented, to see the factory work.' },
    dod: ['It works as described', 'Tests cover it'],
    status,
  });

const STEPS = {
  plan: [
    [
      'I read the repositories to see how this works today.',
      ['read README.md', 'grep src', 'read src/index.ts', 'read src/routes.ts'],
    ],
    [
      'The data comes from one service, so I check who else calls it.',
      ['grep src/clients', 'glob **/*.test.ts', 'read src/service.ts'],
    ],
    ['I write the design and the steps.', ['write plan.md', 'read plan.md', 'edit plan.md']],
    ['The plan is ready, so I ask for the checks.', ['CHECKS']],
  ],
  build: [
    [
      'I start with the plan and the tests that are there.',
      ['read plan.md', 'read src/service.ts', 'read tests/service.test.ts'],
    ],
    [
      'Now the service itself.',
      ['edit src/service.ts', 'edit src/types.ts', 'write src/rules.ts', 'edit src/routes.ts'],
    ],
    [
      'I add a test for each new behaviour.',
      ['write tests/rules.test.ts', 'edit tests/service.test.ts', 'shell pnpm test'],
    ],
    [
      'One test fails on an empty list. I fix the guard.',
      ['!shell pnpm test (exit code 1)', 'edit src/rules.ts', 'shell pnpm test', 'shell pnpm lint'],
    ],
    ['The code is done, so I ask for the checks.', ['shell git push', 'CHECKS']],
    [
      'I fix what the checks found and open the pull request.',
      ['edit src/rules.ts', 'shell pnpm test', 'shell gh pr create --draft'],
    ],
  ],
  review: [
    [
      'I compare the pull request with the ticket.',
      ['shell gh pr diff', 'read src/rules.ts', 'read tests/rules.test.ts'],
    ],
    ['I check the callers of what changed.', ['grep src', 'read src/routes.ts']],
    ['I ask the reviewers for a second look.', ['CHECKS']],
  ],
};

const agentsAt = async (station) => {
  const { stations } = await forge('GET', '/pipeline');
  const { checks = [], advisors = [] } = stations.find(({ key }) => key === station) ?? {};
  return [...checks, ...advisors]
    .filter(({ enabled }) => enabled !== false)
    .map(({ name }) => name);
};

async function resultOf(ticket, station) {
  const repository = `Grey-Mother/${/`([\w-]+)`/.exec(ticket.description)?.[1] ?? 'orders'}`;
  if (station === 'plan') {
    const plan = await forge('POST', '/artifacts', {
      type: 'plan',
      name: ticket.title,
      content: `## Goal\n\n${ticket.title}.\n\n## Design\n\nThe rule lives in one place, \`src/rules.ts\`, and the route calls it.\n\n## Steps\n\n1. Add the rule and its tests.\n2. Call it from the route.\n3. Show the result to people.\n\n## Risks and open questions\n\nNone that block the work.`,
    });
    if (Number(ticket.key.split('-')[1]) % 2)
      return { artifacts: [{ id: plan.id }], repositories: [repository] };
    const design = await forge('POST', '/artifacts', {
      type: 'design',
      name: `Design: ${ticket.title}`,
      content: `# What people see\n\nOne line under the title says what happened, and one button does the next step.\n\n## Layout\n\n- The title, at most two lines\n- The state, in the color of its meaning\n- One main button, at the right\n\n## States\n\n- **Empty:** a sentence that says what will be here\n- **Loading:** the same shape in grey\n- **Failed:** what went wrong, and Try again\n\n## On a phone\n\nThe button goes under the text and takes the whole width.`,
    });
    return { artifacts: [{ id: plan.id }, { id: design.id }], repositories: [repository] };
  }
  const known = ticket.pull_requests ?? [];
  if (station === 'build') {
    const number = known[0]?.number ?? 100 + Number(ticket.key.split('-')[1]);
    const pull = pullOf(repository, number);
    // Now and then a first build breaks a test, and the next one mends it.
    const isBroken = !known.length && Math.random() < 0.3;
    Object.assign(pull, { state: 'OPEN', sha: randomUUID(), since: Date.now(), isBroken });
    const url = `https://github.com/${repository}/pull/${number}`;
    return { pull_requests: [{ repository, number, url }] };
  }
  return {
    reviews: known.map((pr) => ({
      repository: pr.repository,
      number: pr.number,
      verdict: 'approve',
    })),
  };
}

async function work(ticket, run) {
  const path = `/tickets/${ticket.id}/runs/${run.id}`;
  let { data } = await forge('GET', `${path}/events`);
  let seq = data.at(-1)?.seq ?? 0;
  const tell = async (type, text) => {
    seq += 1;
    const time = new Date().toISOString();
    await forge('POST', `${path}/events`, { events: [{ seq, time, type, text }] });
  };
  await wait(between(1_500, 4_000));
  await forge('PATCH', path, { status: 'running' });
  for (const [step, calls] of STEPS[run.station]) {
    await tell('step', step);
    await wait(between(4_000, 8_000));
    for (const call of calls) {
      if (call === 'CHECKS') {
        for (const name of await agentsAt(run.station)) {
          await wait(between(3_000, 8_000));
          await tell('tool', `subagent ${name}`);
        }
      } else if (call.startsWith('!')) await tell('error', call.slice(1));
      else await tell('tool', call);
      await wait(between(2_000, 6_000));
    }
  }
  const usage = { model: 'claude-opus-5-6', cost: Number(between(0.4, 6).toFixed(2)) };
  if (ticket.title === UNLUCKY && run.station === 'build') {
    await tell('error', 'shell pnpm build (exit code 1)');
    await forge('PATCH', path, { status: 'failed', error: 'The build ran out of memory', usage });
    return;
  }
  const result = await resultOf(await forge('GET', `/tickets/${ticket.id}`), run.station);
  await forge('PATCH', path, { status: 'succeeded', result, usage });
}

const busy = new Set();
const say = (label) => (error) => console.error(`${label}: ${error.message}`);

const yours = new Set();

/** Colleagues take what waits, but for a few that are left for you. */
function decide(waiting) {
  const open = new Set(waiting.map(({ gate }) => gate.id));
  for (const id of yours) if (!open.has(id)) yours.delete(id);
  for (const { key, station, gate } of waiting) {
    if (busy.has(gate.id) || yours.has(gate.id)) continue;
    // By chance, so that yours are not all of one kind.
    if (yours.size < YOURS && Math.random() < 0.4) {
      yours.add(gate.id);
      continue;
    }
    busy.add(gate.id);
    const isSentBack = station === 'plan' && Math.random() < 0.15;
    const answer = isSentBack
      ? { status: 'changes_requested', comment: 'Please say how we can undo this.' }
      : { status: 'approved' };
    void wait(between(10_000, 45_000))
      .then(() => forge('PATCH', `/gates/${gate.id}`, answer))
      .catch(say(`${key} gate`));
  }
}

let lastStart = 0;

/** Starts what lies ready when there is room, and thinks of new tickets. */
async function fill(tickets, total) {
  const ready = tickets.filter(({ status }) => status === 'ready');
  const active = tickets.filter(({ status }) => status === 'in_progress');
  if (ready.length && active.length < ACTIVE && Date.now() - lastStart > START_MS) {
    lastStart = Date.now();
    await forge('PATCH', `/tickets/${ready.at(-1).id}`, { status: 'in_progress' });
  }
  const live = new Set(tickets.filter(({ status }) => status !== 'done').map(({ title }) => title));
  const next = TICKETS.filter(([title]) => title !== UNLUCKY && !live.has(title));
  if (ready.length < READY && total < MOST && next.length)
    await add(next[Math.floor(Math.random() * next.length)], 'ready');
}

async function look() {
  const { data, metadata } = await forge('GET', '/tickets?limit=50&sort=-modified');
  if (BUSY) {
    decide(data.filter(({ gate }) => gate));
    await fill(data, metadata.total).catch(say('fill'));
  }
  for (const { id } of data.filter(({ status }) => status === 'in_progress')) {
    const ticket = await forge('GET', `/tickets/${id}`);
    const run = ticket.runs.at(-1);
    if (!run || busy.has(run.id) || !STEPS[run.station]) continue;
    if (run.status !== 'requested' && run.status !== 'running') continue;
    busy.add(run.id);
    console.log(`${ticket.key} ${run.station}, attempt ${run.attempt}`);
    void work(ticket, run).catch(say(`${ticket.key} ${run.station}`));
  }
}

console.log(`Playing the agents of ${FORGE}. Ctrl+C stops it.`);
void seed().catch(say('seed'));
for (;;) {
  await look().catch(say('look'));
  await sleep(2_000);
}
