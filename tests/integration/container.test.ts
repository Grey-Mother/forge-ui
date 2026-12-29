// The built image, locked down as in a pod, in front of a real forge.
// Start both first: pnpm devstack --app-image <image>
import { expect, it } from 'vitest';

const UI: string = import.meta.env.UI_URL ?? 'http://localhost:8090';

// As scripts/dependencies/docker-compose.yaml gives it.
const COMPANY: string = import.meta.env.COMPANY_NAME ?? 'devstack';

const headers = () => ({
  'Content-Type': 'application/json',
  'X-Request-Id': crypto.randomUUID(),
  // NOTE: what the agents send to read a ticket with no session: nginx must not pass it on.
  'X-User-Id': '*',
});

const ticket = (description: string) => ({
  title: 'A ticket made through the UI container',
  description,
  dod: ['The ticket comes back through the proxy'],
  type: 'chore',
  origin: 'ui',
  repositories: ['Grey-Mother/forge-ui'],
});

it('answers the probes itself', async () => {
  const response = await fetch(`${UI}/health`);
  expect(response.status).toBe(200);
  expect(await response.text()).toBe('ok\n');
});

it.each(['/', '/tickets/some-id', '/artifacts?type=design'])(
  'serves the app, never cached, at %s',
  async (path) => {
    const response = await fetch(UI + path);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toContain('<div id="root">');
  },
);

it('writes the company into the page', async () => {
  const html = await (await fetch(`${UI}/tickets/some-id`)).text();
  expect(html).toContain(`<meta name="company" content="${COMPANY}"`);
});

it.each(['/', '/people'])('keeps other sites from framing the app, at %s', async (path) => {
  const response = await fetch(UI + path);
  expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
});

it('serves the built assets, cached forever', async () => {
  const html = await (await fetch(UI)).text();
  const script = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
  const response = await fetch(UI + script);
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain('javascript');
  expect(response.headers.get('cache-control')).toContain('immutable');
});

it('answers 404, not the app, for an asset of another build', async () => {
  expect((await fetch(`${UI}/assets/gone-123.js`)).status).toBe(404);
});

it('passes /api to forge, and forge reaches its database', async () => {
  const response = await fetch(`${UI}/api/health`);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ status: 'ok' });
});

it('answers 404, not the app, to a client that asks how to sign in', async () => {
  const response = await fetch(`${UI}/.well-known/oauth-protected-resource`);
  expect(response.status).toBe(404);
});

// NOTE: the forge of devstack has sign-in off, so it has none of these and answers 404 itself, in JSON.
it.each([
  '/.well-known/oauth-protected-resource/mcp',
  '/.well-known/oauth-authorization-server',
  '/oauth/authorize',
])('passes %s to forge, not to the app', async (path) => {
  const response = await fetch(UI + path, { redirect: 'manual' });
  expect(response.headers.get('content-type')).not.toContain('text/html');
});

it('passes /mcp to forge, not to the app', async () => {
  const response = await fetch(`${UI}/mcp`, {
    method: 'POST',
    headers: { ...headers(), Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  // NOTE: the forge of devstack has sign-in off, so it lists its tools; another one asks for a token.
  expect([200, 401]).toContain(response.status);
  expect(response.headers.get('content-type')).toMatch(/json|event-stream/);
});

it.each([
  { method: 'GET', path: '/api/docs' },
  { method: 'GET', path: '/api/metrics' },
  { method: 'PATCH', path: '/api/v1/tickets/some-id/runs/some-run' },
  { method: 'PATCH', path: '/api/v1/Tickets/some-id/Runs/some-run/' },
  { method: 'GET', path: '/api/v1/tickets/some-id/runs/some-run/instructions' },
  { method: 'GET', path: '/api/v1/tickets/some-id/%72uns/some-run/instructions' },
  { method: 'GET', path: '/api/v1//tickets/some-id/runs/some-run/../some-run/instructions' },
  { method: 'GET', path: '/api/v1/tickets/some-id/runs/some-run/ai-credentials/claude' },
  { method: 'GET', path: '/api/v1/tickets/some-id/runs/some-run/mcp-servers' },
  { method: 'POST', path: '/api/v1/tickets/some-id/runs/some-run/events' },
  { method: 'GET', path: '/api/v1/tickets/some-id/runs/some-run/events/more' },
  { method: 'GET', path: '/api/v1/budget' },
  { method: 'GET', path: '/api/v1/Budget/' },
])('keeps $method $path from the browser', async ({ method, path }) => {
  const response = await fetch(UI + path, { method, headers: headers() });
  expect(response.status).toBe(404);
  // NOTE: nginx's own page: forge answers JSON.
  expect(response.headers.get('content-type')).toContain('text/html');
});

// NOTE: forge refuses these ids itself, or has no such route yet, in JSON either way.
it("passes the read of a run's log to forge", async () => {
  const path: string = '/api/v1/tickets/some-id/runs/some-run/events?after=0';
  const response: Response = await fetch(UI + path, { headers: headers() });
  expect(response.headers.get('content-type')).not.toContain('text/html');
});

it('creates, reads, lists and deletes a ticket through the proxy', async () => {
  const created = await fetch(`${UI}/api/v1/tickets`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(ticket('Made by the integration tests.')),
  });
  expect(created.status, await created.clone().text()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const url = `${UI}/api/v1/tickets/${id}`;

  const read = await fetch(url, { headers: headers() });
  expect(await read.json()).toMatchObject({ id, user_id: 'anonymous' });

  const listed = await fetch(`${UI}/api/v1/tickets?sort=-created&limit=50&page=1`, {
    headers: headers(),
  });
  const { data } = (await listed.json()) as { data: { id: string }[] };
  expect(data.map((t) => t.id)).toContain(id);

  expect((await fetch(url, { method: 'DELETE', headers: headers() })).status).toBe(204);
  expect((await fetch(url, { headers: headers() })).status).toBe(404);
});

it("passes on forge's own refusal, also for a body over nginx's default 1 MB", async () => {
  const response = await fetch(`${UI}/api/v1/tickets`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ ...ticket('x'.repeat(2_000_000)), type: 'no-such-type' }),
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toHaveProperty('description');
});
