// The built image, locked down as in a pod, in front of a real forge.
// Start both first: pnpm devstack --app-image <image>
import { expect, it } from 'vitest';

const UI: string = import.meta.env.UI_URL ?? 'http://localhost:8090';

// As scripts/dependencies/docker-compose.yaml gives it.
const COMPANY: string = import.meta.env.COMPANY_NAME ?? 'devstack';

const headers = () => ({
  'Content-Type': 'application/json',
  'X-Request-Id': crypto.randomUUID(),
  'X-User-Id': 'integration-test',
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
  expect(await read.json()).toMatchObject({ id, user_id: 'integration-test' });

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
