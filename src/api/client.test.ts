import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { linkedTicket, planComment } from '../test/helpers';
import type { LinkedTicket, Ticket } from './types';
import * as Api from './index';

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

it('sends a fresh request id on every request, and leaves who is asking to the session', async () => {
  fetchMock.mockImplementation(() => Promise.resolve(json({ id: 't1' })));
  await Api.getTicket('t1');
  await Api.getTicket('t1');
  expect(call().url).toBe('/api/v1/tickets/t1');
  expect(call().headers).not.toHaveProperty('X-User-Id');
  expect(call().headers['X-Request-Id']).toMatch(/^[0-9a-f-]{36}$/);
  expect(call(1).headers['X-Request-Id']).not.toBe(call().headers['X-Request-Id']);
});

it("reads an older forge's `stations` as the ticket's runs", async () => {
  const run = { id: 'r1', status: 'running', attempt: 1 };
  fetchMock.mockResolvedValue(json({ id: 't1', stations: [{ ...run, name: 'build' }] }));
  expect(await Api.getTicket('t1')).toEqual({ id: 't1', runs: [{ ...run, station: 'build' }] });
  fetchMock.mockResolvedValue(json({ ...run, name: 'build' }));
  expect(await Api.getRun('t1', 'r1')).toEqual({ ...run, station: 'build' });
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
  const tickets = await Api.listTickets();
  expect(tickets).toHaveLength(120);
  expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
    '/api/v1/tickets?sort=rank&limit=50&page=1',
    '/api/v1/tickets?sort=rank&limit=50&page=2',
    '/api/v1/tickets?sort=rank&limit=50&page=3',
  ]);
});

it('stops paging when a page comes back empty', async () => {
  fetchMock.mockResolvedValue(json({ metadata: { limit: 50, page: 1, total: 7 }, data: [] }));
  expect(await Api.listTickets()).toEqual([]);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('posts a ticket as JSON and answers nothing for a 204', async () => {
  fetchMock.mockResolvedValueOnce(json({ id: 't1', key: 'GM-28' }, 201));
  const body = {
    title: 'T',
    description: 'D',
    origin: 'ui' as const,
    dod: ['x'],
  };
  expect(await Api.createTicket(body)).toMatchObject({ key: 'GM-28' });
  expect(call().init.method).toBe('POST');
  expect(call().headers['Content-Type']).toBe('application/json');
  expect(JSON.parse(call().init.body as string)).toEqual(body);

  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(await Api.deleteTicket('t1')).toBeUndefined();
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
  const error = await Api.getTicket('t1').catch((e: unknown) => e);
  expect(error).toBeInstanceOf(Api.ApiError);
  expect(error).toMatchObject({ status, message });
});

it('says forge is unreachable when the request never gets there', async () => {
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  await expect(Api.getTicket('t1')).rejects.toMatchObject({
    status: 0,
    message: 'Forge is not reachable. Is it running?',
  });
});

it('reads every page of artifacts, newest first', async () => {
  const page = (n: number, id: string) =>
    json({ metadata: { limit: 50, page: n, total: 2 }, data: [{ id }] });
  fetchMock.mockResolvedValueOnce(page(1, 'a1')).mockResolvedValueOnce(page(2, 'a2'));
  expect(await Api.listArtifacts()).toEqual([{ id: 'a1' }, { id: 'a2' }]);
  expect(call().url).toBe('/api/v1/artifacts?sort=-created&limit=50&page=1');
  expect(call(1).url).toBe('/api/v1/artifacts?sort=-created&limit=50&page=2');
});

it('saves an artifact with its content, and reads one back with it', async () => {
  const body = { type: 'plan' as const, name: 'Plan', content: '# Plan' };
  fetchMock.mockResolvedValueOnce(json({ id: 'a1', ...body }, 201));
  expect(await Api.createArtifact(body)).toEqual({ id: 'a1', ...body });
  expect(call().init.method).toBe('POST');
  expect(JSON.parse(call().init.body as string)).toEqual(body);

  fetchMock.mockResolvedValueOnce(json({ id: 'a 1', ...body }));
  expect(await Api.getArtifact('a 1')).toMatchObject({ content: '# Plan' });
  expect(call(1).url).toBe('/api/v1/artifacts/a%201');
});

it('patches an artifact', async () => {
  fetchMock.mockResolvedValueOnce(json({ id: 'a1', name: 'New' }));
  expect(await Api.updateArtifact('a1', { name: 'New' })).toEqual({ id: 'a1', name: 'New' });
  expect(call().url).toBe('/api/v1/artifacts/a1');
  expect(call().init.method).toBe('PATCH');
  expect(JSON.parse(call().init.body as string)).toEqual({ name: 'New' });
});

it('deletes an artifact, and passes on a 404', async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(await Api.deleteArtifact('a1')).toBeUndefined();
  expect(call().url).toBe('/api/v1/artifacts/a1');
  fetchMock.mockResolvedValueOnce(json({ description: "Artifact 'a1' does not exist" }, 404));
  await expect(Api.deleteArtifact('a1')).rejects.toMatchObject({ status: 404 });
});

it("patches a ticket and decides a gate, and passes on forge's refusal", async () => {
  fetchMock.mockResolvedValueOnce(json({ id: 't1', rank: 2.5 }));
  expect(await Api.updateTicket('t1', { rank: 2.5 })).toEqual({ id: 't1', rank: 2.5 });
  expect(call().url).toBe('/api/v1/tickets/t1');
  expect(call().init.method).toBe('PATCH');
  expect(JSON.parse(call().init.body as string)).toEqual({ rank: 2.5 });

  fetchMock.mockResolvedValueOnce(json({ id: 'g1', status: 'approved' }));
  await Api.decideGate('g1', { status: 'approved' });
  expect(call(1).url).toBe('/api/v1/gates/g1');
  expect(call(1).init.method).toBe('PATCH');
  expect(JSON.parse(call(1).init.body as string)).toEqual({ status: 'approved' });

  fetchMock.mockResolvedValueOnce(json({ description: "Gate 'g1' was already decided" }, 409));
  await expect(Api.decideGate('g1', { status: 'approved' })).rejects.toMatchObject({
    status: 409,
    message: "Gate 'g1' was already decided",
  });
});

describe('when forge does not answer', () => {
  const TIMEOUT = () => new DOMException('signal timed out', 'TimeoutError');

  it.each([
    {
      name: 'a read',
      send: () => Api.getTicket('t1'),
      message: 'Forge did not answer in 30 seconds.',
    },
    {
      name: 'a write',
      send: () => Api.deleteTicket('t1'),
      message:
        'Forge did not answer in 30 seconds. It may have gone through. Check before you try again.',
    },
    {
      name: 'a gate decision',
      send: () => Api.decideGate('g1', { status: 'approved' }),
      message:
        'Forge did not answer in 120 seconds. It may have gone through. Check before you try again.',
    },
  ])('gives up on $name and says what that means', async ({ send, message }) => {
    fetchMock.mockRejectedValueOnce(TIMEOUT());
    const error = await send().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Api.TimedOutError);
    expect(error).toMatchObject({ status: 0, message });
    expect(call().init.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    { name: 'a read', send: () => Api.getTicket('t1'), ms: 30_000 },
    { name: 'an edit', send: () => Api.updateTicket('t1', { rank: 2 }), ms: 30_000 },
    { name: 'a cancel', send: () => Api.updateTicket('t1', { status: 'cancelled' }), ms: 120_000 },
    {
      name: 'a gate decision',
      send: () => Api.decideGate('g1', { status: 'approved' }),
      ms: 120_000,
    },
  ])('waits longer for what calls GitHub: $name gets $ms ms', async ({ send, ms }) => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    fetchMock.mockResolvedValueOnce(json({ id: 't1' }));
    await send();
    expect(timeout).toHaveBeenCalledWith(ms);
    timeout.mockRestore();
  });

  it('counts a stall in the body as no answer too', async () => {
    const response = json({ id: 't1' });
    vi.spyOn(response, 'text').mockRejectedValueOnce(TIMEOUT());
    fetchMock.mockResolvedValueOnce(response);
    await expect(Api.getTicket('t1')).rejects.toMatchObject({
      status: 0,
      message: 'Forge did not answer in 30 seconds.',
    });
  });

  it.each([
    {
      name: 'a read',
      send: () => Api.getTicket('t1'),
      type: Api.ApiError,
      message: "Forge's answer could not be read.",
    },
    {
      name: 'a write',
      send: () => Api.decideGate('g1', { status: 'approved' }),
      type: Api.TimedOutError,
      message:
        "Forge's answer could not be read. It may have gone through. Check before you try again.",
    },
  ])(
    'says a body cut off after a 2xx on $name is not a refusal',
    async ({ send, type, message }) => {
      const response = json({ id: 'g1' });
      vi.spyOn(response, 'text').mockRejectedValueOnce(new TypeError('network error'));
      fetchMock.mockResolvedValueOnce(response);
      const error = await send().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(type);
      expect(error).toMatchObject({ status: 200, message });
    },
  );

  it('says a proxy error on a write may have let the change through', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>Gateway Time-out</html>', { status: 504 }));
    await expect(Api.decideGate('g1', { status: 'approved' })).rejects.toMatchObject({
      status: 504,
      message: "Forge's proxy answered 504. It may have gone through. Check before you try again.",
    });
  });

  it('says an answer that is not JSON could not be read', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    const error = await Api.getTicket('t1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Api.ApiError);
    expect(error).toMatchObject({ status: 200, message: "Forge's answer could not be read." });
  });
});

it('lists the organizations forge works with, and none for a forge from before it had them', async () => {
  const data = [{ login: 'acme', name: 'Acme', default: true }];
  fetchMock.mockResolvedValueOnce(json({ data }));
  expect(await Api.listOrganizations()).toEqual(data);
  expect(call().url).toBe('/api/v1/organizations');
  // An older forge has no such route.
  fetchMock.mockResolvedValueOnce(json({ description: 'Not Found' }, 404));
  expect(await Api.listOrganizations()).toEqual([]);
  // Any other failure is forge's, and is not read as "one organization".
  fetchMock.mockResolvedValueOnce(json({ description: 'Internal Server Error' }, 500));
  await expect(Api.listOrganizations()).rejects.toThrow('Internal Server Error');
});

describe('a start that comes too early', () => {
  const DESCRIPTION: string = 'It waits for tickets that are not done';
  const FALLBACK: string = 'Forge answered 409.';
  let id: string;
  let unfinished: LinkedTicket[];

  const refusalOf = async (response: Response): Promise<unknown> => {
    fetchMock.mockResolvedValue(response);
    try {
      const started: Ticket = await Api.updateTicket(id, { status: 'in_progress' });

      return started;
    } catch (refusal) {
      return refusal;
    }
  };

  beforeEach(() => {
    id = crypto.randomUUID();
    unfinished = [linkedTicket()];
  });

  it("keeps forge's reason and the unfinished tickets", async () => {
    const response: Response = json({ description: DESCRIPTION, unfinished }, 409);
    const refusal: unknown = await refusalOf(response);
    expect(refusal).toMatchObject({ status: 409, message: DESCRIPTION });
    expect(Api.unfinishedOf(refusal)).toEqual(unfinished);
  });

  it.each([
    { name: 'no list', body: JSON.stringify({ description: DESCRIPTION }), message: DESCRIPTION },
    {
      name: 'an empty list',
      body: JSON.stringify({ description: DESCRIPTION, unfinished: [] }),
      message: DESCRIPTION,
    },
    {
      name: 'no array',
      body: JSON.stringify({ description: DESCRIPTION, unfinished: 'GM-6' }),
      message: DESCRIPTION,
    },
    { name: 'no JSON', body: '<html>Conflict</html>', message: FALLBACK },
    { name: 'null', body: 'null', message: FALLBACK },
  ])('has no unfinished tickets for a body with $name', async ({ body, message }) => {
    const refusal: unknown = await refusalOf(new Response(body, { status: 409 }));
    expect(refusal).toMatchObject({ status: 409, message });
    expect(Api.unfinishedOf(refusal)).toBeUndefined();
  });

  it('has no unfinished tickets for what is no answer of forge', () => {
    expect(Api.unfinishedOf(new Error('boom'))).toBeUndefined();
  });
});

describe('the comments on a plan', () => {
  const PATH: string = '/api/v1/tickets/t%2F1/plan-comments';

  it.each([
    { sent: undefined, query: '' },
    { sent: false, query: '?sent=false' },
    { sent: true, query: '?sent=true' },
  ])('are listed with sent $sent', async ({ sent, query }) => {
    const comment = planComment();
    fetchMock.mockResolvedValue(json({ metadata: { total: 1 }, data: [comment] }));
    expect(await Api.listPlanComments('t/1', { sent })).toEqual([comment]);
    expect(call().url).toBe(`${PATH}${query}`);
  });

  it('are added, changed and deleted, each on its own path', async () => {
    const { artifact_id, version, start_line, end_line, body } = planComment();
    const add = { artifact_id, version, start_line, end_line, body };
    fetchMock.mockImplementation((_, init) =>
      Promise.resolve(init?.method === 'DELETE' ? new Response(null, { status: 204 }) : json({})),
    );

    await Api.createPlanComment('t/1', add);
    await Api.updatePlanComment('t/1', 'c/1', { body: 'Else' });
    expect(await Api.deletePlanComment('t/1', 'c/1')).toBeUndefined();
    expect([0, 1, 2].map((n) => [call(n).url, call(n).init.method, call(n).init.body])).toEqual([
      [PATH, 'POST', JSON.stringify(add)],
      [`${PATH}/c%2F1`, 'PATCH', '{"body":"Else"}'],
      [`${PATH}/c%2F1`, 'DELETE', undefined],
    ]);
  });
});
