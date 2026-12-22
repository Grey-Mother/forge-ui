import { createServer, request } from 'node:http';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { askClaude } from './ask-claude.mjs';
import { comments } from './comments-plugin.mjs';

vi.mock('./ask-claude.mjs', () => ({ askClaude: vi.fn() }));

const MINUTE = 60_000;
/** What the page was told. */
const told = vi.fn();
const unhandled = vi.fn();
let server;
let host;
/** How many times a session listened. */
let waits;

/** Sends a request, and answers with its status and body. */
const call = (method, path, { body, headers } = {}) =>
  new Promise((resolve, reject) => {
    const { port } = server.address();
    const req = request({ port, method, path: `/__comments${path}`, headers }, async (res) => {
      let text = '';
      for await (const chunk of res) text += chunk;
      resolve({ status: res.statusCode, text });
    });
    req.on('error', reject);
    req.end(body && JSON.stringify(body));
  });
const comment = (id) => call('POST', '', { body: { id, comment: 'Bigger' } });
/** A session takes the comment of this id. */
const take = async (id) => {
  const wait = call('GET', '/wait');
  // Until it listens, the dev server takes the comment itself.
  await vi.waitFor(() => expect(waits).toBe(1));
  await comment(id);
  expect(JSON.parse((await wait).text)).toMatchObject([{ id }]);
};

beforeEach(async () => {
  // Only these: the sockets need the rest.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  process.on('unhandledRejection', unhandled);
  askClaude.mockResolvedValue('Made it bigger');
  let handler;
  waits = 0;
  server = createServer((req, res) => {
    req.url = req.url.replace('/__comments', '') || '/';
    void handler(req, res);
    if (req.url === '/wait') waits += 1;
  });
  comments().configureServer({
    config: { root: '/app' },
    httpServer: server,
    ws: { send: told },
    middlewares: { use: (_, own) => (handler = own) },
  });
  await new Promise((resolve) => server.listen(0, resolve));
  host = `localhost:${server.address().port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  process.off('unhandledRejection', unhandled);
  vi.useRealTimers();
  vi.clearAllMocks();
});

it.each([
  { from: 'a sandboxed page', headers: { origin: 'null' } },
  { from: 'another site', headers: { origin: 'https://evil.example' } },
  { from: "another site's image", headers: { 'sec-fetch-site': 'cross-site' } },
  { from: 'another port', headers: { 'sec-fetch-site': 'same-site' } },
  { from: 'the address bar', headers: { 'sec-fetch-site': 'none' } },
])('refuses every route to $from', async ({ headers }) => {
  const refused = { status: 403, text: "Comments come only from this dev server's own page." };
  expect(await call('GET', '/wait', { headers })).toEqual(refused);
  expect(await call('POST', '', { headers, body: { id: 'c1' } })).toEqual(refused);
  expect(await call('POST', '/result', { headers, body: { id: 'c1' } })).toEqual(refused);
  expect(told).not.toHaveBeenCalled();
  expect(askClaude).not.toHaveBeenCalled();
});

it.each([
  { from: 'curl', headers: () => ({}) },
  { from: 'the page', headers: () => ({ origin: `http://${host}` }) },
  {
    from: 'the page over https',
    headers: () => ({ origin: `https://${host}`, 'sec-fetch-site': 'same-origin' }),
  },
])('takes a comment from $from, and says what Claude did', async ({ headers }) => {
  const sent = await call('POST', '', { headers: headers(), body: { id: 'c1' } });
  expect(sent).toEqual({ status: 200, text: '{"listening":true}' });
  await vi.waitFor(() =>
    expect(told).toHaveBeenCalledWith('comment:done', { id: 'c1', note: 'Made it bigger' }),
  );
});

it('survives an upload that is cut off, and one that is no comment', async () => {
  const { port } = server.address();
  const arrived = new Promise((resolve) => server.once('request', resolve));
  const headers = { 'content-length': 99 };
  const cut = request({ port, method: 'POST', path: '/__comments', headers });
  cut.on('error', () => {});
  cut.write('{"id":');
  const req = await arrived;
  const closed = new Promise((resolve) => req.once('close', resolve));
  cut.destroy();
  await closed;
  await call('POST', '/result', { body: null });
  // A rejection is reported once the microtasks are done, before the next round of the event loop.
  await new Promise((resolve) => setImmediate(resolve));
  expect(unhandled).not.toHaveBeenCalled();
});

it('fails what a session took and never answered, 10 minutes after its last word', async () => {
  await take('c1');
  await comment('c2');
  vi.advanceTimersByTime(9 * MINUTE);
  // An answer to something else is a word too.
  await call('POST', '/result', { body: { id: 'c0', note: 'Done' } });
  told.mockClear();
  vi.advanceTimersByTime(9 * MINUTE);
  expect(told).not.toHaveBeenCalled();
  expect(askClaude).not.toHaveBeenCalled();

  vi.advanceTimersByTime(MINUTE);
  const note = expect.stringContaining('went quiet');
  expect(told).toHaveBeenCalledWith('comment:done', { id: 'c1', note, failed: true });
  // The one it never took is the dev server's now.
  await vi.waitFor(() =>
    expect(told).toHaveBeenCalledWith('comment:done', { id: 'c2', note: 'Made it bigger' }),
  );
  expect(told).toHaveBeenCalledTimes(2);
});

it('does not fail what a session answered', async () => {
  await take('c1');
  await call('POST', '/result', { body: { id: 'c1', note: 'Done' } });
  told.mockClear();
  vi.advanceTimersByTime(10 * MINUTE);
  expect(told).not.toHaveBeenCalled();
});

it('leaves no timer behind when the dev server closes', async () => {
  await take('c1');
  expect(vi.getTimerCount()).toBe(1);
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  expect(vi.getTimerCount()).toBe(0);
});
