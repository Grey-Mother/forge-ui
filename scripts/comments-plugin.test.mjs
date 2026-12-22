import { createServer, request } from 'node:http';
import { connect, createServer as createHttp2Server } from 'node:http2';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { askClaude } from './ask-claude.mjs';
import { comments } from './comments-plugin.mjs';

vi.mock('./ask-claude.mjs', () => ({ askClaude: vi.fn() }));

const MINUTE = 60_000;
const QUIET = {
  note: 'The Claude session that took this went quiet for 10 minutes. It may be half done: look at the diff, then reply to ask again.',
  failed: true,
};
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
    req.end(JSON.stringify(body));
  });
const comment = (id) => call('POST', '', { body: { id, comment: 'Bigger' } });
/** Puts the plugin on a server, and answers with its handler. */
const plugInto = (httpServer) => {
  let handler;
  comments().configureServer({
    config: { root: '/app' },
    httpServer,
    ws: { send: told },
    middlewares: { use: (_, own) => (handler = own) },
  });
  return handler;
};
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
  waits = 0;
  server = createServer((req, res) => {
    req.url = req.url.replace('/__comments', '') || '/';
    void handler(req, res);
    if (req.url === '/wait') waits += 1;
  });
  const handler = plugInto(server);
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

it('takes a comment from the page over HTTP/2, which has no Host header', async () => {
  const http2 = createHttp2Server();
  const handler = plugInto(http2);
  http2.on('request', (req, res) => {
    req.url = '/';
    void handler(req, res);
  });
  await new Promise((resolve) => http2.listen(0, resolve));
  const { port } = http2.address();
  const client = connect(`http://localhost:${port}`);
  const req = client.request({ ':method': 'POST', origin: `https://localhost:${port}` });
  req.end('{"id":"c1"}');
  // An answer nobody reads keeps the connection open.
  req.resume();
  const { ':status': status } = await new Promise((resolve) => req.once('response', resolve));
  await new Promise((resolve) => client.close(resolve));
  await new Promise((resolve) => http2.close(resolve));
  expect(status).toBe(200);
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
  await call('POST', '', { body: null });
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
  expect(told).toHaveBeenCalledWith('comment:done', { id: 'c1', ...QUIET });
  // The one it never took is the dev server's now.
  await vi.waitFor(() =>
    expect(told).toHaveBeenCalledWith('comment:done', { id: 'c2', note: 'Made it bigger' }),
  );
  expect(told).toHaveBeenCalledTimes(2);
});

it('gives a session that listens again 10 more minutes', async () => {
  await take('c1');
  vi.advanceTimersByTime(9 * MINUTE);
  // It is cut off when the server closes.
  const wait = call('GET', '/wait').catch(() => undefined);
  await vi.waitFor(() => expect(waits).toBe(2));
  vi.advanceTimersByTime(9 * MINUTE);
  expect(told).not.toHaveBeenCalled();
  vi.advanceTimersByTime(MINUTE);
  expect(told.mock.calls).toEqual([['comment:done', { id: 'c1', ...QUIET }]]);
  server.closeAllConnections();
  await wait;
});

it.each([
  { result: 'nothing', body: null },
  { result: 'no note', body: { id: 'c1' } },
  { result: 'no id', body: { note: 'Done' } },
  { result: 'a note that is no text', body: { id: 'c1', note: 1 } },
])('refuses a result with $result, and still waits for a real one', async ({ body }) => {
  await take('c1');
  const answer = await call('POST', '/result', { body });
  expect(answer).toEqual({ status: 400, text: 'A result needs an id and a note.' });
  expect(told).not.toHaveBeenCalled();
  vi.advanceTimersByTime(10 * MINUTE);
  expect(told.mock.calls).toEqual([['comment:done', { id: 'c1', ...QUIET }]]);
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
