import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { settleStartAsk, useStartAsk, type StartAsk } from '../lib/startAnyway';
import { linkedTicket } from '../test/helpers';
import { useToast } from '../lib/toast';
import { ApiError } from '.';
import {
  createQueryClient,
  useArtifacts,
  useDeleteTicket,
  useLinkArtifact,
  useRefetching,
  useSignOut,
  useTicketAction,
  type TicketChange,
} from './queries';
import type { ArtifactTicket, TicketSummary } from './types';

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
