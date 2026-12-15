import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setPref } from '../lib/prefs';
import {
  ApiError,
  createArtifact,
  createTicket,
  decideGate,
  deleteArtifact,
  deleteTicket,
  getTicket,
  listArtifacts,
  listTickets,
  updateTicket,
} from './index';

const fetchMock = vi.fn<typeof fetch>();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const call = (n = 0) => {
  const [url, init] = fetchMock.mock.calls[n]!;
  return { url: String(url), init: init!, headers: init!.headers as Record<string, string> };
};

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

it('sends a fresh request id and the current user on every request', async () => {
  setPref('me', 'maya');
  fetchMock.mockImplementation(() => Promise.resolve(json({ id: 't1' })));
  await getTicket('t1');
  await getTicket('t1');
  expect(call().url).toBe('/api/v1/tickets/t1');
  expect(call().headers['X-User-Id']).toBe('maya');
  expect(call().headers['X-Request-Id']).toMatch(/^[0-9a-f-]{36}$/);
  expect(call(1).headers['X-Request-Id']).not.toBe(call().headers['X-Request-Id']);
});

it('reads as anonymous before you say who you are, but does not write', async () => {
  fetchMock.mockResolvedValue(json({ id: 't1' }));
  await getTicket('t1');
  expect(call().headers['X-User-Id']).toBe('anonymous');
  await expect(deleteTicket('t1')).rejects.toThrow('Say who you are in Settings first.');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('pages through the list until it has every ticket', async () => {
  const page = (n: number, size: number) =>
    json({
      metadata: { limit: 50, page: n, total: 120 },
      data: Array.from({ length: size }, (_, i) => ({ id: `${n}-${i}` })),
    });
  fetchMock
    .mockResolvedValueOnce(page(1, 50))
    .mockResolvedValueOnce(page(2, 50))
    .mockResolvedValueOnce(page(3, 20));
  const tickets = await listTickets();
  expect(tickets).toHaveLength(120);
  expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
    '/api/v1/tickets?sort=rank&limit=50&page=1',
    '/api/v1/tickets?sort=rank&limit=50&page=2',
    '/api/v1/tickets?sort=rank&limit=50&page=3',
  ]);
});

it('stops paging when a page comes back empty', async () => {
  fetchMock.mockResolvedValue(json({ metadata: { limit: 50, page: 1, total: 7 }, data: [] }));
  expect(await listTickets()).toEqual([]);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('posts a ticket as JSON and answers nothing for a 204', async () => {
  setPref('me', 'maya');
  fetchMock.mockResolvedValueOnce(json({ id: 't1', key: 'GM-28' }, 201));
  const body = {
    title: 'T',
    description: 'D',
    origin: 'ui' as const,
    repositories: ['a/b'],
    dod: ['x'],
  };
  expect(await createTicket(body)).toMatchObject({ key: 'GM-28' });
  expect(call().init.method).toBe('POST');
  expect(call().headers['Content-Type']).toBe('application/json');
  expect(JSON.parse(call().init.body as string)).toEqual(body);

  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(await deleteTicket('t1')).toBeUndefined();
});

it.each([
  {
    name: "a validation error's list",
    response: () =>
      json(
        {
          description:
            '["body/title should NOT be shorter than 1 characters","body should have required property \'dod\'"]',
        },
        400,
      ),
    status: 400,
    message:
      "body/title should NOT be shorter than 1 characters; body should have required property 'dod'",
  },
  {
    name: 'a plain description',
    response: () => json({ description: "Ticket 't1' does not exist" }, 404),
    status: 404,
    message: "Ticket 't1' does not exist",
  },
  {
    name: 'a proxy that cannot reach forge',
    response: () => new Response('<html>Bad Gateway</html>', { status: 502 }),
    status: 502,
    message: 'Forge is not reachable. Is it running?',
  },
  {
    name: 'an error with no readable body',
    response: () => new Response('', { status: 500 }),
    status: 500,
    message: 'Forge answered 500.',
  },
])('turns $name into a readable error', async ({ response, status, message }) => {
  fetchMock.mockResolvedValue(response());
  const error = await getTicket('t1').catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ status, message });
});

it('says forge is unreachable when the request never gets there', async () => {
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  await expect(getTicket('t1')).rejects.toMatchObject({
    status: 0,
    message: 'Forge is not reachable. Is it running?',
  });
});

it('asks for one page of artifacts, filtered and sorted by forge', async () => {
  const page = { metadata: { limit: 25, page: 2, total: 30 }, data: [{ id: 'a1' }] };
  fetchMock.mockImplementation(() => Promise.resolve(json(page)));
  expect(await listArtifacts({ type: 'design', sort: 'modified', page: 2 })).toEqual(page);
  expect(call().url).toBe('/api/v1/artifacts?sort=modified&page=2&limit=25&type=design');
  await listArtifacts();
  expect(call(1).url).toBe('/api/v1/artifacts?sort=-created&page=1&limit=25');
});

it('tells a new artifact (201) from a url forge already had (200)', async () => {
  setPref('me', 'maya');
  const body = { type: 'link' as const, name: 'Docs', url: 'https://example.com/docs' };
  fetchMock.mockResolvedValueOnce(json({ id: 'a1', ...body }, 201));
  expect(await createArtifact(body)).toEqual({ artifact: { id: 'a1', ...body }, existed: false });
  expect(call().init.method).toBe('POST');
  expect(JSON.parse(call().init.body as string)).toEqual(body);

  fetchMock.mockResolvedValueOnce(json({ id: 'a1', ...body, name: 'The first name' }, 200));
  expect(await createArtifact(body)).toMatchObject({
    artifact: { name: 'The first name' },
    existed: true,
  });
});

it('deletes an artifact, and passes on a 404', async () => {
  setPref('me', 'maya');
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(await deleteArtifact('a1')).toBeUndefined();
  expect(call().url).toBe('/api/v1/artifacts/a1');
  fetchMock.mockResolvedValueOnce(json({ description: "Artifact 'a1' does not exist" }, 404));
  await expect(deleteArtifact('a1')).rejects.toMatchObject({ status: 404 });
});

it("patches a ticket and decides a gate, and passes on forge's refusal", async () => {
  setPref('me', 'maya');
  fetchMock.mockResolvedValueOnce(json({ id: 't1', rank: 2.5 }));
  expect(await updateTicket('t1', { rank: 2.5 })).toEqual({ id: 't1', rank: 2.5 });
  expect(call().url).toBe('/api/v1/tickets/t1');
  expect(call().init.method).toBe('PATCH');
  expect(JSON.parse(call().init.body as string)).toEqual({ rank: 2.5 });

  fetchMock.mockResolvedValueOnce(json({ id: 'g1', status: 'approved' }));
  await decideGate('g1', { status: 'approved' });
  expect(call(1).url).toBe('/api/v1/gates/g1');
  expect(call(1).init.method).toBe('PATCH');
  expect(JSON.parse(call(1).init.body as string)).toEqual({ status: 'approved' });

  fetchMock.mockResolvedValueOnce(json({ description: "Gate 'g1' was already decided" }, 409));
  await expect(decideGate('g1', { status: 'approved' })).rejects.toMatchObject({
    status: 409,
    message: "Gate 'g1' was already decided",
  });
});

it('gives up on a request forge does not answer, and says the change may have gone through', async () => {
  setPref('me', 'maya');
  fetchMock.mockRejectedValueOnce(new DOMException('signal timed out', 'TimeoutError'));
  await expect(deleteTicket('t1')).rejects.toThrow('Forge did not answer in 30 seconds.');
  expect(call().init.signal).toBeInstanceOf(AbortSignal);
});
