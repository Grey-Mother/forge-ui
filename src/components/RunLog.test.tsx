import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { act, fireEvent, render, screen, type RenderResult } from '@testing-library/react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { RunEvent, RunStatus, RunSummary } from '../api/types';
import { createQueryClient } from '../api/queries';
import { listedTicket } from '../test/helpers';
import type { PassNode } from '../lib/passes';
import type { ReactElement } from 'react';
import { StopDetail } from './RunDetail';
import { setPref } from '../lib/prefs';
import { RunLog } from './RunLog';

describe('the log of a run', () => {
  const NOW: number = Date.parse('2026-12-28T14:20:00.000Z');
  const event = (seq: number, type: RunEvent['type'], text: string): RunEvent => ({
    seq,
    time: '2026-12-28T14:19:40.000Z',
    type,
    text,
  });

  /** What forge answers next: the run's events, or the status it refuses with. */
  let forge: { events: RunEvent[]; has_events: boolean; status?: number };
  let asked: string[];

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true });
    forge = { events: [], has_events: false };
    asked = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        asked.push(url);
        const after: number = Number(url.split('after=')[1]);
        const { events, has_events, status } = forge;
        const data: RunEvent[] = events.filter((e) => e.seq > after);
        return Promise.resolve(
          status
            ? new Response(JSON.stringify({ description: 'Database too slow' }), { status })
            : new Response(JSON.stringify({ data, has_events, kept_days: 7 })),
        );
      }),
    );
  });

  afterEach(() => {
    setPref('log', '');
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const runAs = (status: RunStatus, finished?: string): RunSummary => ({
    id: 'r1',
    station: 'build',
    status,
    attempt: 3,
    created: '2026-12-28T14:00:00.000Z',
    ...(finished && { finished }),
  });

  function show(run: RunSummary): (next: RunSummary) => void {
    const client: QueryClient = createQueryClient();
    const tree = (of: RunSummary): ReactElement => (
      <QueryClientProvider client={client}>
        <RunLog ticketId="t1" run={of} asToday={<p>as today</p>} />
      </QueryClientProvider>
    );

    const { rerender }: RenderResult = render(tree(run));

    return (next: RunSummary): void => rerender(tree(next));
  }

  const pass = (ms: number): Promise<unknown> => act(() => vi.advanceTimersByTimeAsync(ms));
  const lines = (): (string | null)[] =>
    screen.getAllByRole('listitem').map((li) => li.textContent);

  const summary = (): Promise<HTMLElement> => screen.findByText('log · attempt 3');

  it('shows steps and errors with counts, then every call, and remembers the choice', async () => {
    forge = {
      has_events: true,
      events: [
        event(1, 'step', 'Reading the settings'),
        event(2, 'tool', 'read a.ts'),
        event(3, 'error', 'shell pnpm test (exit code 1)'),
      ],
    };

    show(runAs('running'));
    await screen.findByText('1 file read');
    expect(lines()[2]).toContain('! Error: shell pnpm test (exit code 1)');
    expect(screen.queryByText('read a.ts')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Log lines' })).toHaveAttribute('tabindex', '0');

    const user: UserEvent = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    screen.getByRole('radio', { name: 'Short' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'All' })).toBeChecked();
    expect(screen.getByText('read a.ts')).toBeInTheDocument();
    expect(localStorage.getItem('forge-ui:log')).toBe('all');
  });

  it('adds what is new without reading the rest again, and says how long it is quiet', async () => {
    forge = { has_events: true, events: [event(1, 'step', 'First')] };
    show(runAs('running'));
    await screen.findByText('First');
    expect(screen.getByText('Last activity 20s ago')).toBeInTheDocument();

    forge.events.push(event(2, 'step', 'Second'));
    await pass(5000);
    expect(await screen.findByText('Second')).toBeInTheDocument();
    expect(lines()).toHaveLength(2);
    expect(asked.at(-1)).toBe('/api/v1/tickets/t1/runs/r1/events?after=1');
    expect(screen.getByText('Last activity 25s ago')).toBeInTheDocument();
  });

  it('keeps asking for 30 seconds after the run ended, then stops', async () => {
    forge = { has_events: true, events: [event(1, 'step', 'First')] };
    const rerender: (next: RunSummary) => void = show(runAs('running'));
    await screen.findByText('First');
    rerender(runAs('failed', new Date(NOW).toISOString()));
    expect(screen.queryByText(/Last activity/)).not.toBeInTheDocument();

    forge.events.push(event(2, 'error', 'Out of turns'));
    await pass(5000);
    expect(await screen.findByText('Out of turns')).toBeInTheDocument();

    await pass(40_000);
    const count: number = asked.length;
    await pass(20_000);
    expect(asked).toHaveLength(count);
  });

  it.each([
    { status: 'failed', open: true },
    { status: 'incomplete', open: true },
    { status: 'succeeded', open: false },
  ] as const)('opens the log of a $status run: $open', async ({ status, open }) => {
    forge = { has_events: true, events: [event(1, 'step', 'First')] };
    show(runAs(status, '2026-12-28T14:00:00.000Z'));
    const title: HTMLElement = await summary();
    expect(!!screen.queryByText('First')).toBe(open);
    fireEvent.click(title);
    expect(!!screen.queryByText('First')).toBe(!open);
  });

  it.each([
    { status: 'running', has_events: false, text: 'The agent is at work. No events yet.' },
    { status: 'failed', has_events: false, text: 'This run has no log.' },
    {
      status: 'failed',
      has_events: true,
      text: 'This log was deleted: forge keeps a log for 7 days.',
    },
  ] as const)('says "$text"', async ({ status, has_events, text }) => {
    forge = { events: [], has_events };
    show(runAs(status));
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('says a read failed, keeps what it had, and tries again', async () => {
    forge = { events: [], has_events: false, status: 503 };
    show(runAs('running'));
    await pass(2000);
    expect(
      await screen.findByText('Could not read the log: Database too slow'),
    ).toBeInTheDocument();

    forge = { has_events: true, events: [event(1, 'step', 'Back')] };
    await pass(5000);
    expect(await screen.findByText('Back')).toBeInTheDocument();
    expect(screen.queryByText(/Could not read/)).not.toBeInTheDocument();

    forge.status = 503;
    await pass(8000);
    expect(await screen.findByText(/Could not read/)).toBeInTheDocument();
    expect(screen.getByText('Back')).toBeInTheDocument();
  });

  it('tries a failed read again on a run that ended long ago', async () => {
    forge = { events: [], has_events: false, status: 503 };
    show(runAs('failed', '2026-12-28T14:00:00.000Z'));
    await pass(2000);
    expect(await screen.findByText(/Could not read/)).toBeInTheDocument();

    forge = { has_events: true, events: [event(1, 'step', 'Back')] };
    await pass(5000);
    expect(await screen.findByText('Back')).toBeInTheDocument();
  });

  it('leaves the page as it was with a forge that keeps no logs, and asks it once', async () => {
    forge = { events: [], has_events: false, status: 404 };
    show(runAs('running'));
    await pass(20_000);
    expect(screen.getByText('as today')).toBeInTheDocument();
    expect(screen.queryByText(/log/)).not.toBeInTheDocument();
    expect(asked).toHaveLength(1);
  });

  it('shows markup and links as the text they are', async () => {
    const text: string = '<img src=x onerror=alert(1)> [docs](http://example.com) **now**';
    forge = { has_events: true, events: [event(1, 'step', text)] };
    show(runAs('running'));
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('stops following once the person scrolls up, until Jump to latest', async () => {
    // NOTE: jsdom lays nothing out, so the box says how tall it is.
    const height: MockInstance<() => number> = vi
      .spyOn(Element.prototype, 'scrollHeight', 'get')
      .mockReturnValue(1000);

    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(300);
    forge = { has_events: true, events: [event(1, 'step', 'First')] };
    show(runAs('running'));
    const box: HTMLElement = await screen.findByRole('region', { name: 'Log lines' });
    expect(box.scrollTop).toBe(1000);

    height.mockReturnValue(1100);
    forge.events.push(event(2, 'step', 'Second'));
    await pass(5000);
    expect(await screen.findByText('Second')).toBeInTheDocument();
    expect(box.scrollTop).toBe(1100);

    box.scrollTop = 100;
    fireEvent.scroll(box);
    forge.events.push(event(3, 'step', 'Third'));
    await pass(5000);
    expect(await screen.findByText('Third')).toBeInTheDocument();
    expect(box.scrollTop).toBe(100);

    fireEvent.click(screen.getByRole('button', { name: 'Jump to latest' }));
    expect(box.scrollTop).toBe(1100);
    expect(box).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });

  // NOTE: a browser resets the scroll of a node that moves, which jsdom does not.
  it('keeps the log where it is in the page when the run fails', async () => {
    forge = { has_events: true, events: [event(1, 'step', 'First')] };
    const client: QueryClient = createQueryClient();
    const stop = (status: RunStatus): ReactElement => {
      const run: RunSummary = runAs(status);
      const node: PassNode = {
        key: run.id,
        station: 'build',
        state: status,
        pass: 0,
        run,
        label: 'Build',
        gates: [],
      };

      return (
        <QueryClientProvider client={client}>
          <StopDetail
            ticket={{ ...listedTicket({ id: 't1' }), runs: [run] }}
            node={node}
            isLatest
          />
        </QueryClientProvider>
      );
    };

    const { rerender }: RenderResult = render(stop('running'));
    const log: HTMLElement = (await summary()).closest('details')!;
    const moves: MutationObserver = new MutationObserver(() => {});
    moves.observe(log.parentElement!, { childList: true });
    rerender(stop('failed'));
    const removed: Node[] = moves.takeRecords().flatMap((record) => [...record.removedNodes]);
    expect(removed).not.toContain(log);
    expect(log).toBeInTheDocument();
  });
});
