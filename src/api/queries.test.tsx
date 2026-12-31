import type { ArtifactTicket, ModelList, Pipeline, PipelineAgent, TicketSummary } from './types';
import { act, renderHook, waitFor, type RenderHookResult } from '@testing-library/react';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { settleStartAsk, useStartAsk, type StartAsk } from '../lib/startAnyway';
import { onlineManager } from '@tanstack/react-query';
import { useToast, type Toast } from '../lib/toast';
import type { SaveAgentSettings } from './types';
import { Suspense, type ReactNode } from 'react';
import { linkedTicket } from '../test/helpers';
import { ApiError } from '.';
import {
  createQueryClient,
  useArtifacts,
  useDeleteTicket,
  useHistory,
  useLinkArtifact,
  useModels,
  usePipeline,
  usePlanComments,
  useRefetching,
  useSaveAgentSettings,
  useSignOut,
  useTicketAction,
  type TicketChange,
} from './queries';

describe('the session', () => {
  const answer = (status: number) =>
    vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(status === 204 ? null : '{}', { status })),
    );
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    { status: 401, asks: true },
    { status: 403, asks: true },
    { status: 404, asks: false },
  ])('asks who is signed in again after a $status: $asks', async ({ status, asks }) => {
    const client = createQueryClient();
    const isOld = () => client.getQueryState(['me'])?.isInvalidated;
    const refused = () => Promise.reject(new ApiError(status, 'no'));
    client.setQueryData(['me'], {});
    await client
      .fetchQuery({ queryKey: ['tickets'], queryFn: refused, retry: false })
      .catch(() => {});
    expect(isOld()).toBe(asks);

    client.setQueryData(['me'], {});
    const change = client.getMutationCache().build(client, { mutationFn: refused });
    await change.execute(undefined).catch(() => {});
    expect(isOld()).toBe(asks);
  });

  it('ends at forge on sign-out, and every tab loads anew, with no place kept', async () => {
    const heard = vi.fn();
    const otherTab = new BroadcastChannel('forge-ui:sign-out');
    otherTab.addEventListener('message', heard);
    sessionStorage.setItem('return-to', '/tickets/t1');
    const assign = vi.fn();
    const fetchMock = answer(204);
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('location', { assign });
    const client = createQueryClient();
    const { result } = renderHook(() => useSignOut(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    act(() => result.current.mutate());
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/?signin=signed_out'));
    expect(fetchMock.mock.calls[0]).toMatchObject(['/api/v1/auth/session', { method: 'DELETE' }]);
    expect(sessionStorage).toHaveLength(0);
    await waitFor(() => expect(heard).toHaveBeenCalledOnce());
    expect(assign).toHaveBeenCalledOnce();
    otherTab.close();
  });
});

describe('useTicketAction', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  // NOTE: only the fields the hook reads and writes matter here.
  const LIST = [
    { id: 't1', key: 'GM-001', station: 'intake', status: 'ready', rank: 1 },
    { id: 't2', key: 'GM-002', station: 'intake', status: 'ready', rank: 2 },
  ] as TicketSummary[];
  const START: TicketChange = {
    ticket: LIST[0]!,
    action: { kind: 'update', body: { status: 'in_progress' } },
    patch: { station: 'plan', status: 'in_progress' },
  };
  let qc: QueryClient;
  const list = () => qc.getQueryData<TicketSummary[]>(['tickets']);
  const setup = () =>
    renderHook(() => ({ act: useTicketAction(), toast: useToast().text, poll: useRefetching() }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      ),
    });

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    qc = new QueryClient();
    qc.setQueryData(['tickets'], LIST);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('shows the move at once and keeps it when forge accepts', async () => {
    let answer: (response: Response) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const { result } = setup();
    act(() => result.current.act.mutate(START));
    await waitFor(() =>
      expect(list()![0]).toMatchObject({ station: 'plan', status: 'in_progress' }),
    );
    expect(list()![1]).toBe(LIST[1]);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('/api/v1/tickets/t1');
    expect(init).toMatchObject({ method: 'PATCH', body: '{"status":"in_progress"}' });
    await act(async () => answer(json({ ...LIST[0], ...START.patch })));
    await waitFor(() => expect(result.current.act.isSuccess).toBe(true));
    expect(result.current.toast).toBe('');
  });

  it('stops polling while a change is in flight, and starts again when forge answers', async () => {
    let answer: (response: Response) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const { result } = setup();
    const ON = { refetchInterval: 5000, refetchOnWindowFocus: true, refetchOnReconnect: true };
    const OFF = { refetchInterval: false, refetchOnWindowFocus: false, refetchOnReconnect: false };
    expect(result.current.poll).toEqual(ON);
    act(() => result.current.act.mutate(START));
    await waitFor(() => expect(result.current.poll).toEqual(OFF));
    await act(async () => answer(json({ ...LIST[0], ...START.patch })));
    await waitFor(() => expect(result.current.poll).toEqual(ON));
  });

  it('reads the list again only after the last change in flight, so none wipes another', async () => {
    const answers: ((response: Response) => void)[] = [];
    const stale = () => qc.getQueryState(['tickets'])?.isInvalidated;
    fetchMock.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const RANK: TicketChange = {
      ticket: LIST[1]!,
      action: { kind: 'update', body: { rank: 0.5 } },
      patch: { rank: 0.5 },
    };
    const first = setup().result;
    const second = setup().result;
    act(() => first.current.act.mutate(START));
    act(() => second.current.act.mutate(RANK));
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[1]!(json({ ...LIST[1], rank: 0.5 })));
    await waitFor(() => expect(second.current.act.isSuccess).toBe(true));
    // The start is still out: the list is not read again, and its patch still shows.
    expect(stale()).toBe(false);
    expect(list()![0]).toMatchObject({ station: 'plan' });
    await act(async () => answers[0]!(json({ ...LIST[0], ...START.patch })));
    await waitFor(() => expect(stale()).toBe(true));
  });

  describe('refused as the start comes too early', () => {
    type Asked = { current: StartAsk | undefined };
    const tooEarly = (): Response =>
      json({ description: 'It waits', unfinished: [linkedTicket()] }, 409);

    const ask = (): Asked => renderHook(() => useStartAsk()).result;

    it('puts the ticket back and asks, with no toast', async () => {
      fetchMock.mockResolvedValueOnce(tooEarly());
      const { result } = setup();
      const asked: Asked = ask();
      act(() => result.current.act.mutate(START));
      await waitFor(() => expect(asked.current).toMatchObject({ what: 'GM-001' }));
      expect(asked.current?.unfinished).toMatchObject([{ key: 'GM-6' }]);
      expect(list()).toEqual(LIST);
      expect(result.current.toast).toBe('');
    });

    it('sends the same start again, and moves the ticket, once what asked is gone', async () => {
      const onSuccess: Mock<() => void> = vi.fn();
      fetchMock.mockResolvedValueOnce(tooEarly());
      const wrapper = ({ children }: { children: ReactNode }): ReactNode => (
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      );

      const { result, unmount } = renderHook(() => useTicketAction({ onSuccess }), { wrapper });
      const asked: Asked = ask();
      act(() => result.current.mutate(START));
      await waitFor(() => expect(asked.current).toBeDefined());
      unmount();
      fetchMock.mockResolvedValueOnce(json({ ...LIST[0], ...START.patch }));
      act(() => asked.current?.start());
      await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
      expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(
        '{"status":"in_progress","start_anyway":true}',
      );

      expect(list()![0]).toMatchObject({ station: 'plan', status: 'in_progress' });
    });

    it('asks about two refused starts one after the other', async () => {
      fetchMock.mockImplementation(() => Promise.resolve(tooEarly()));
      const { result } = setup();
      const asked: Asked = ask();
      act(() => result.current.act.mutate(START));
      await waitFor(() => expect(asked.current?.what).toBe('GM-001'));
      act(() => result.current.act.mutate({ ...START, ticket: LIST[1]! }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(result.current.act.isError).toBe(true));
      expect(asked.current?.what).toBe('GM-001');
      act(() => settleStartAsk(asked.current!));
      expect(asked.current?.what).toBe('GM-002');
      act(() => settleStartAsk(asked.current!));
      expect(asked.current).toBeUndefined();
    });

    it('asks nothing on another 409, and says why', async () => {
      fetchMock.mockResolvedValueOnce(json({ description: 'It has already been started' }, 409));
      const { result } = setup();
      const asked: Asked = ask();
      act(() => result.current.act.mutate(START));
      await waitFor(() => expect(result.current.toast).toBe('It has already been started'));
      expect(asked.current).toBeUndefined();
    });
  });

  it('does not take an approve back when only the read after it fails', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ id: 'g1', status: 'approved' }))
      .mockResolvedValueOnce(json({ description: 'boom' }, 500));
    const { result } = setup();
    act(() =>
      result.current.act.mutate({
        ticket: LIST[1]!,
        action: { kind: 'approve', gateId: 'g1' },
        patch: { station: 'build' },
        to: 'build',
      }),
    );
    await waitFor(() => expect(result.current.act.isSuccess).toBe(true));
    expect(list()![1]).toMatchObject({ station: 'build' });
    expect(result.current.toast).toBe('GM-002 is approved; refreshing to see where it is.');
  });

  it.each([
    {
      name: 'merging it',
      to: 'done',
      read: () => json({ ...LIST[1], station: 'review', status: 'in_progress' }),
      said: 'GM-002 is approved. Forge is still merging it.',
    },
    {
      name: 'still waiting at the same gate',
      to: 'done',
      read: () => json({ ...LIST[1], station: 'review', status: 'waiting', gate: { id: 'g1' } }),
      said:
        'GM-002 is still waiting at review. Forge did not answer in 120 seconds. ' +
        'It may have gone through. Check before you try again.',
    },
    {
      name: 'still waiting at the plan gate',
      to: 'build',
      read: () => json({ ...LIST[1], station: 'plan', status: 'waiting', gate: { id: 'g1' } }),
      said:
        'GM-002 is still waiting at plan. Forge did not answer in 120 seconds. ' +
        'It may have gone through. Check before you try again.',
    },
    {
      name: 'past the plan gate',
      to: 'build',
      read: () => json({ ...LIST[1], station: 'build', status: 'in_progress' }),
      said: 'GM-002 moved to Build.',
    },
    {
      name: 'unreadable',
      to: 'done',
      read: () => json({ description: 'boom' }, 500),
      said:
        'GM-002: Forge did not answer in 120 seconds. ' +
        'It may have gone through. Check before you try again.',
    },
  ] as const)(
    'keeps an approve that timed out, and says so truthfully when forge has the ticket $name',
    async ({ to, read, said }) => {
      fetchMock
        .mockRejectedValueOnce(new DOMException('signal timed out', 'TimeoutError'))
        .mockResolvedValueOnce(read());
      const { result } = setup();
      act(() =>
        result.current.act.mutate({
          ticket: LIST[1]!,
          action: { kind: 'approve', gateId: 'g1' },
          patch: { station: 'deploy', status: 'done' },
          to,
        }),
      );
      await waitFor(() => expect(result.current.act.isSuccess).toBe(true));
      expect(list()![1]).toMatchObject({ station: 'deploy' });
      expect(result.current.toast).toBe(said);
    },
  );

  it("rolls the list back on a 409 and says forge's reason in plain words", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ description: "Ticket 't1' is in_progress at plan; it cannot take created" }, 409),
    );
    const { result } = setup();
    act(() => result.current.act.mutate(START));
    await waitFor(() => expect(result.current.act.isError).toBe(true));
    expect(list()).toEqual(LIST);
    expect(result.current.toast).toBe('GM-001 is in progress at plan; it has already been started');
  });

  it('approves a gate through the gate, and rolls back when it was already decided', async () => {
    fetchMock.mockResolvedValueOnce(json({ description: "Gate 'g1' was already decided" }, 409));
    const { result } = setup();
    act(() =>
      result.current.act.mutate({
        ticket: LIST[1]!,
        action: { kind: 'approve', gateId: 'g1' },
        patch: { station: 'build' },
      }),
    );
    await waitFor(() => expect(result.current.act.isError).toBe(true));
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('/api/v1/gates/g1');
    expect(init).toMatchObject({ method: 'PATCH', body: '{"status":"approved"}' });
    expect(list()).toEqual(LIST);
    expect(result.current.toast).toBe("Gate 'g1' was already decided");
  });
});

describe('the tickets of each artifact', () => {
  const KEY = ['artifacts'];
  const TICKET: ArtifactTicket = {
    id: 't1',
    key: 'GM-001',
    title: 'Metrics',
    station: 'plan',
    status: 'waiting',
  };
  const listed = (on: boolean) => [{ id: 'a1', tickets: on ? [TICKET] : [] }];
  let qc: QueryClient;
  /** The writes forge has yet to answer. */
  let answers: ((response: Response) => void)[];
  /** What forge has: whether the ticket has the artifact. */
  let attached: boolean;
  let reads: number;
  const setup = () =>
    renderHook(() => ({ link: useLinkArtifact(), del: useDeleteTicket(), list: useArtifacts() }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      ),
    }).result;

  beforeEach(() => {
    answers = [];
    attached = false;
    reads = 0;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (init?.method) return new Promise((resolve) => answers.push(resolve));
      const isList: boolean = url.includes('/v1/artifacts?');
      if (isList) reads += 1;
      const body = { data: isList ? listed(attached) : [], metadata: { total: isList ? 1 : 0 } };
      return Promise.resolve(new Response(JSON.stringify(body)));
    });
    qc = new QueryClient();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    act(() => focusManager.setFocused(undefined));
  });

  it('sends changes one after another, and reads what forge has after the last', async () => {
    const hook = setup();
    await waitFor(() => expect(hook.current.list.data).toEqual(listed(false)));
    act(() => hook.current.link.mutate({ artifactId: 'a1', ticket: TICKET, on: true }));
    act(() => hook.current.link.mutate({ artifactId: 'a1', ticket: TICKET, on: false }));
    act(() => hook.current.link.mutate({ artifactId: 'a1', ticket: TICKET, on: true }));
    await waitFor(() => expect(hook.current.list.data).toEqual(listed(true)));
    expect(answers).toHaveLength(1);

    await act(async () => answers[0]!(new Response('{}')));
    await waitFor(() => expect(answers).toHaveLength(2));
    // Old enough to be read again, which coming back to the window would do.
    act(() => {
      qc.setQueryData(KEY, listed(true), { updatedAt: 1 });
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await act(async () => answers[1]!(new Response('{}')));
    await waitFor(() => expect(answers).toHaveLength(3));
    expect(reads).toBe(1);
    expect(hook.current.list.data).toEqual(listed(true));

    // Forge refuses the last one, so the page goes back to what forge has.
    await act(async () => answers[2]!(new Response('{}', { status: 409 })));
    await waitFor(() => expect(hook.current.list.data).toEqual(listed(false)));
    expect(reads).toBe(2);
  });

  it('are read again once a ticket is deleted', async () => {
    attached = true;
    const hook = setup();
    await waitFor(() => expect(hook.current.list.data).toEqual(listed(true)));
    act(() => hook.current.del.mutate('t1'));
    await waitFor(() => expect(answers).toHaveLength(1));
    attached = false;
    await act(async () => answers[0]!(new Response(null, { status: 204 })));
    await waitFor(() => expect(hook.current.list.data).toEqual(listed(false)));
  });
});

describe('useHistory', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads a ticket again that changed just after it was read', async () => {
    const was = { id: 't1', status: 'in_progress', modified: '2026-12-31T10:00:00Z' };
    const now = { ...was, status: 'done', modified: '2026-12-31T10:00:01Z' };
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(now))));
    vi.stubGlobal('fetch', fetchMock);
    const client = createQueryClient();
    client.setQueryData(['tickets', 't1'], was);
    const { result } = renderHook(() => useHistory([now as TicketSummary], 0, true), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });

    await waitFor(() => expect(result.current.data?.[0]?.status).toBe('done'));
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe('useModels', () => {
  const LIST: ModelList = {
    metadata: { source: 'gateway', available: true, fetched: '2026-12-28T10:00:00Z' },
    data: [{ id: 'opus', efforts: ['low', 'high'] }],
  };

  const fetchMock: Mock<typeof fetch> = vi.fn<typeof fetch>();
  const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status });

  let qc: QueryClient;
  const setup = (): RenderHookResult<ReturnType<typeof useModels>, unknown> =>
    renderHook(() => useModels(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
      ),
    });

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    act(() => {
      focusManager.setFocused(undefined);
      onlineManager.setOnline(true);
    });
  });

  it('is undefined until forge answers, then the list, and neither focus nor a reconnect reads it again', async () => {
    fetchMock.mockResolvedValue(json(LIST));
    const { result } = setup();
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toEqual(LIST));
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });

    await act(async () => {
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    });

    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('is read each time the page opens, however fresh', async () => {
    qc = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });
    fetchMock.mockImplementation(() => Promise.resolve(json(LIST)));
    const { result, unmount } = setup();
    await waitFor(() => expect(result.current).toEqual(LIST));
    unmount();
    setup();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('is null from an older forge', async () => {
    fetchMock.mockResolvedValue(json({ description: 'Not Found' }, 404));
    const { result } = setup();
    await waitFor(() => expect(result.current).toBeNull());
  });

  it('passes on that forge cannot fetch the list', async () => {
    const down: ModelList = {
      metadata: { source: 'gateway', available: false, error: 'The gateway answered 500.' },
      data: [],
    };

    fetchMock.mockResolvedValue(json(down));
    const { result } = setup();
    await waitFor(() => expect(result.current).toEqual(down));
  });

  it.each([
    {
      name: 'a 500',
      answer: () => Promise.resolve(json({ description: 'boom' }, 500)),
      error: 'boom',
    },
    {
      name: 'a forge that cannot be reached',
      answer: () => Promise.reject(new TypeError('Failed to fetch')),
      error: 'Forge is not reachable. Is it running?',
    },
  ])('says why after $name, and keeps the list read before', async ({ answer, error }) => {
    fetchMock.mockImplementation(answer);
    const { result, unmount } = setup();
    await waitFor(() =>
      expect(result.current).toEqual({
        metadata: { source: 'gateway', available: false, error },
        data: [],
      }),
    );

    unmount();

    qc.setQueryData(['models'], LIST);
    const { result: later } = setup();
    await waitFor(() =>
      expect(later.current).toEqual({
        metadata: { ...LIST.metadata, available: false, error },
        data: LIST.data,
      }),
    );
  });

  it('leaves the end of a session to the sign-in', async () => {
    fetchMock.mockResolvedValue(json({ description: 'Sign in first' }, 401));
    const { result } = setup();
    await waitFor(() => expect(qc.getQueryState(['models'])?.status).toBe('error'));
    expect(result.current).toBeUndefined();
  });
});

describe('useSaveAgentSettings', () => {
  const WORK: PipelineAgent = {
    name: 'planner',
    title: 'Plan agent',
    description: '',
    system_prompt: '',
    skills: [],
    model: 'opus',
    model_from: 'default',
    effort: 'low',
    effort_from: 'default',
  };

  const pipelineWith = (over: Partial<PipelineAgent> = {}): Pipeline => ({
    config: 'c0ffee',
    stations: [{ key: 'plan', max_rounds: 1, work: { ...WORK, ...over } }],
    gates: [],
  });

  const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status });

  let qc: QueryClient;
  /** The saves sent to forge, each with what answers it. */
  let sent: { url: string; body: unknown; answer: (response: Response | Error) => void }[];
  /** What forge has, or nothing when it cannot be read. */
  let saved: Pipeline | undefined;
  let reads: number;
  /** The answer to the next reads, when a test keeps it back. */
  let held: Promise<Response> | undefined;
  interface Hook {
    current: {
      save: ReturnType<typeof useSaveAgentSettings>;
      pipeline: Pipeline;
      toast: Toast;
    };
  }
  const setup = async (): Promise<Hook> => {
    const { result } = renderHook(
      () => ({ save: useSaveAgentSettings(), pipeline: usePipeline(), toast: useToast() }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={qc}>
            <Suspense>{children}</Suspense>
          </QueryClientProvider>
        ),
      },
    );

    await waitFor(() => expect(result.current).not.toBeNull());

    return result;
  };

  const shown = (hook: Hook): PipelineAgent => hook.current.pipeline.stations[0]!.work;
  const answer = (index: number, response: Response | Error): Promise<void> =>
    act(async () => sent[index]!.answer(response));

  beforeEach(() => {
    sent = [];
    saved = pipelineWith();
    reads = 0;
    held = undefined;
    const send = (url: string, init: RequestInit): Promise<Response> => {
      const answered: Promise<Response> = new Promise((resolve, reject) =>
        sent.push({
          url: `${init.method} ${url}`,
          body: JSON.parse(String(init.body)),
          answer: (response) =>
            response instanceof Response ? resolve(response) : reject(response),
        }),
      );

      return answered;
    };

    const read = (): Promise<Response> => {
      reads += 1;
      const response: Response = saved ? json(saved) : json({ description: 'down' }, 503);
      const answered: Promise<Response> = held ?? Promise.resolve(response);

      return answered;
    };

    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      init?.method ? send(url, init) : read(),
    );

    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    act(() => {
      focusManager.setFocused(undefined);
      onlineManager.setOnline(true);
    });
  });

  it('shows a choice at once, sends it, and reads the pipeline again', async () => {
    const hook: Hook = await setup();
    act(() => hook.current.save.mutate({ name: 'planner', body: { model: 'sonnet' } }));
    await waitFor(() =>
      expect(shown(hook)).toMatchObject({ model: 'sonnet', model_from: 'agent' }),
    );

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      url: 'PUT /api/v1/pipeline/agents/planner/settings',
      body: { model: 'sonnet' },
    });

    expect(reads).toBe(1);

    saved = pipelineWith({ model: 'sonnet', model_from: 'agent', effort: 'high' });
    await answer(0, json({ name: 'planner', model: 'sonnet' }));
    await waitFor(() => expect(shown(hook)).toEqual(saved!.stations[0]!.work));
    expect(reads).toBe(2);
    expect(hook.current.toast.text).toBe('');
  });

  it('keeps a saved choice when the read after it fails', async () => {
    const hook: Hook = await setup();
    act(() => hook.current.save.mutate({ name: 'planner', body: { effort: 'max' } }));
    await waitFor(() => expect(sent).toHaveLength(1));
    saved = undefined;
    await answer(0, json({}));
    await waitFor(() => expect(reads).toBe(2));
    expect(shown(hook)).toMatchObject({ effort: 'max', effort_from: 'agent' });
  });

  it('says which effort the chosen model took away, once it is saved', async () => {
    const hook: Hook = await setup();
    const body: SaveAgentSettings = { model: 'haiku', effort: null };
    act(() => hook.current.save.mutate({ name: 'planner', body, dropped: 'max' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(hook.current.toast.text).toBe('');
    await answer(0, json({}));
    await waitFor(() =>
      expect(hook.current.toast.text).toBe(
        'Effort is back to the default: haiku does not support max.',
      ),
    );
  });

  it.each([
    { status: 400, isReadable: true },
    { status: 403, isReadable: true },
    { status: 503, isReadable: false },
  ])(
    "goes back after a $status and says forge's reason (forge readable after it: $isReadable)",
    async ({ status, isReadable }) => {
      const hook: Hook = await setup();
      act(() => hook.current.save.mutate({ name: 'planner', body: { effort: 'max' } }));
      await waitFor(() => expect(shown(hook).effort).toBe('max'));
      await waitFor(() => expect(sent).toHaveLength(1));
      if (!isReadable) saved = undefined;
      await answer(0, json({ description: 'opus does not support max' }, status));
      await waitFor(() => expect(shown(hook)).toEqual(WORK));
      expect(hook.current.toast).toEqual({ text: 'opus does not support max', stays: true });
      await waitFor(() => expect(reads).toBe(2));
      expect(shown(hook)).toEqual(WORK);
    },
  );

  it('goes back to what is saved when forge refuses two choices in a row', async () => {
    const hook: Hook = await setup();
    act(() => hook.current.save.mutate({ name: 'planner', body: { effort: 'high' } }));
    act(() => hook.current.save.mutate({ name: 'planner', body: { effort: 'max' } }));
    saved = undefined;
    await waitFor(() => expect(sent).toHaveLength(1));
    await answer(0, json({ description: 'no' }, 503));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(shown(hook).effort).toBe('max');
    await answer(1, json({ description: 'no' }, 503));
    await waitFor(() => expect(shown(hook)).toEqual(WORK));
  });

  it('says a save that timed out may have gone through, then shows what forge has', async () => {
    const hook: Hook = await setup();
    act(() => hook.current.save.mutate({ name: 'planner', body: { effort: 'max' } }));
    await waitFor(() => expect(sent).toHaveLength(1));
    saved = pipelineWith({ effort: 'max', effort_from: 'agent' });
    await answer(0, new DOMException('signal timed out', 'TimeoutError'));
    await waitFor(() => expect(shown(hook)).toMatchObject({ effort: 'max', effort_from: 'agent' }));
    expect(hook.current.toast.text).toBe(
      'Forge did not answer in 30 seconds. It may have gone through. Check before you try again.',
    );

    expect(reads).toBe(2);
  });

  it('sends two choices in order, and reads once after the second, also on a return to the tab', async () => {
    const hook: Hook = await setup();
    act(() => hook.current.save.mutate({ name: 'planner', body: { model: 'sonnet' } }));
    act(() => hook.current.save.mutate({ name: 'planner', body: { model: 'haiku' } }));
    await waitFor(() => expect(shown(hook).model).toBe('haiku'));
    await waitFor(() => expect(sent).toHaveLength(1));
    // NOTE: old enough to be read again, which coming back to the window would do.
    act(() => {
      qc.setQueryData(['pipeline'], pipelineWith(), { updatedAt: 1 });
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });

    expect(shown(hook).model).toBe('haiku');

    await answer(0, json({}));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent.map(({ body }) => body)).toEqual([{ model: 'sonnet' }, { model: 'haiku' }]);
    expect(shown(hook).model).toBe('haiku');
    expect(reads).toBe(1);

    saved = pipelineWith({ model: 'haiku', model_from: 'agent' });
    await answer(1, json({}));
    await waitFor(() => expect(reads).toBe(2));
    expect(shown(hook).model).toBe('haiku');
  });

  it('reads the pipeline again on a return to the tab, once it is a minute old', async () => {
    const hook: Hook = await setup();
    const comeBack = (age: number): Promise<void> =>
      act(async () => {
        qc.setQueryData(['pipeline'], pipelineWith(), { updatedAt: Date.now() - age });
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });

    saved = pipelineWith({ model: 'sonnet', model_from: 'agent' });
    await comeBack(30_000);
    expect(reads).toBe(1);
    expect(shown(hook).model).toBe('opus');

    await comeBack(60_001);
    await waitFor(() => expect(shown(hook).model).toBe('sonnet'));
    expect(reads).toBe(2);
  });

  it('refuses a choice at once without a network, and does not keep it for later', async () => {
    const hook: Hook = await setup();
    act(() => onlineManager.setOnline(false));
    act(() => hook.current.save.mutate({ name: 'planner', body: { effort: 'max' } }));
    await waitFor(() => expect(sent).toHaveLength(1));
    await answer(0, new TypeError('Failed to fetch'));
    await waitFor(() => expect(shown(hook)).toEqual(WORK));
    expect(hook.current.toast).toEqual({
      text: 'Forge is not reachable. Is it running?',
      stays: true,
    });
  });

  it('keeps a saved choice when a read from before it lands during the next save', async () => {
    const hook: Hook = await setup();
    let answerRead: (response: Response) => void = () => {};
    held = new Promise((resolve) => (answerRead = resolve));
    act(() => void qc.invalidateQueries({ queryKey: ['pipeline'] }));
    await waitFor(() => expect(reads).toBe(2));
    act(() => hook.current.save.mutate({ name: 'planner', body: { effort: 'max' } }));
    act(() => hook.current.save.mutate({ name: 'planner', body: { model: 'sonnet' } }));
    await waitFor(() => expect(sent).toHaveLength(1));
    await answer(0, json({}));
    await waitFor(() => expect(sent).toHaveLength(2));
    await act(async () => answerRead(json(pipelineWith())));
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(shown(hook)).toMatchObject({ effort: 'max', model: 'sonnet' });
  });

  it('sends the name of an agent as one part of the path', async () => {
    const hook: Hook = await setup();
    act(() => hook.current.save.mutate({ name: 'a/b c', body: { effort: 'max' } }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.url).toBe('PUT /api/v1/pipeline/agents/a%2Fb%20c/settings');
    await answer(0, json({}));
  });
});

describe('usePlanComments', () => {
  const POLL: number = 5_000;
  const fetchMock = vi.fn<typeof fetch>();
  let client: QueryClient;
  const reads = (): number =>
    fetchMock.mock.calls.filter(([url]) => String(url).includes('/plan-comments')).length;
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const setup = (id?: string) =>
    renderHook(() => ({ read: usePlanComments(id), act: useTicketAction() }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchMock);
    client = createQueryClient();
    fetchMock.mockImplementation((_, init) =>
      init?.method
        ? new Promise<Response>(() => {})
        : Promise.resolve(new Response(JSON.stringify({ metadata: { total: 0 }, data: [] }))),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('reads them every 5 seconds, but not while a change of the ticket is in flight', async () => {
    const { result } = setup('t1');
    await wait(0);
    expect(result.current.read).toMatchObject({ comments: [], isPending: false });
    expect(reads()).toBe(1);
    await wait(POLL);
    expect(reads()).toBe(2);
    act(() =>
      result.current.act.mutate({
        ticket: { id: 't1', key: 'GM-001' },
        action: { kind: 'update', body: { status: 'cancelled' } },
      }),
    );
    await wait(3 * POLL);
    expect(reads()).toBe(2);
  });

  it('reads none without a ticket, and waits for none', async () => {
    const { result } = setup();
    await wait(POLL);
    expect(reads()).toBe(0);
    expect(result.current.read).toMatchObject({ comments: [], isPending: false });
  });
});
