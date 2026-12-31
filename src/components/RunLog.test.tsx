import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { act, fireEvent, render, screen, within, type RenderResult } from '@testing-library/react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { RunEvent, RunStatus, RunSummary } from '../api/types';
import { createQueryClient } from '../api/queries';
import { listedTicket } from '../test/helpers';
import type { PassNode } from '../lib/passes';
import type { ReactElement } from 'react';
import { StopDetail } from './RunDetail';
import { setPref } from '../lib/prefs';
import { RunLog, RunLogDialog } from './RunLog';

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
  const openLog = async (): Promise<void> => {
    fireEvent.click(await summary());
  };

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
    await openLog();
    await screen.findByText('1 file read');
    expect(lines()[2]).toContain('! Error: shell pnpm test (exit code 1)');
    expect(lines().join()).not.toContain('read a.ts');
    expect(screen.getByRole('region', { name: 'Log lines' })).toHaveAttribute('tabindex', '0');

    const user: UserEvent = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    screen.getByRole('radio', { name: 'Short' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'All' })).toBeChecked();
    expect(lines()[1]).toContain('read a.ts');
    expect(localStorage.getItem('forge-ui:log')).toBe('all');
  });

  it('adds what is new without reading the rest again, and says how long it is quiet', async () => {
    forge = { has_events: true, events: [event(1, 'step', 'First')] };
    show(runAs('running'));
    await openLog();
    await screen.findByText('First');
    expect(screen.getByText('Last activity 20s ago')).toBeInTheDocument();

    forge.events.push(event(2, 'step', 'Second'));
    await pass(1000);
    expect(await screen.findByText('Second')).toBeInTheDocument();
    expect(lines()).toHaveLength(2);
    expect(asked[1]).toBe('/api/v1/tickets/t1/runs/r1/events?after=1');
    expect(screen.getByText('Live')).toBeInTheDocument();

    await pass(4000);
    expect(asked.at(-1)).toBe('/api/v1/tickets/t1/runs/r1/events?after=2');
    expect(screen.getByText('Last activity 25s ago')).toBeInTheDocument();
  });

  it('keeps asking for 30 seconds after the run ended, then stops', async () => {
    forge = { has_events: true, events: [event(1, 'step', 'First')] };
    const rerender: (next: RunSummary) => void = show(runAs('running'));
    await openLog();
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

  it.each(['running', 'failed', 'succeeded'] as const)(
    'keeps the log of a %s run closed until it is clicked',
    async (status) => {
      forge = { has_events: true, events: [event(1, 'step', 'First')] };
      show(runAs(status));
      await summary();
      expect(screen.queryByText('First')).not.toBeInTheDocument();
      await openLog();
      expect(screen.getByText('First')).toBeInTheDocument();
      await openLog();
      expect(screen.queryByText('First')).not.toBeInTheDocument();
    },
  );

  it('asks less often while the log is closed', async () => {
    forge = { has_events: true, events: [event(1, 'step', 'First')] };
    show(runAs('running'));
    await summary();
    await pass(3000);
    expect(asked).toHaveLength(1);
    await openLog();
    await pass(3000);
    expect(asked.length).toBeGreaterThan(2);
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
    await openLog();
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('says a read failed, keeps what it had, and tries again', async () => {
    forge = { events: [], has_events: false, status: 503 };
    show(runAs('running'));
    await pass(2000);
    await openLog();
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
    await openLog();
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
    await openLog();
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
    await openLog();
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

  it('opens over the page, finds words in every call, and stays open when the run succeeds', async () => {
    forge = {
      has_events: true,
      events: [
        event(1, 'step', 'First'),
        event(2, 'tool', 'read a.ts'),
        event(3, 'error', 'shell pnpm test (exit code 1)'),
      ],
    };

    const rerender: (next: RunSummary) => void = show(runAs('running'));
    await openLog();
    fireEvent.click(await screen.findByRole('button', { name: 'Open the log on the whole page' }));
    const big: HTMLElement = screen.getByRole('dialog', { name: 'Log · Build, attempt 3' });
    const bigLines = (): (string | null)[] =>
      within(big)
        .queryAllByRole('listitem')
        .map((li) => li.textContent);

    fireEvent.change(within(big).getByLabelText('Find in the log'), { target: { value: 'A.TS' } });
    expect(bigLines()).toEqual([expect.stringContaining('read a.ts')]);

    fireEvent.change(within(big).getByLabelText('Find in the log'), { target: { value: '' } });
    fireEvent.click(within(big).getByRole('radio', { name: 'Errors' }));
    expect(bigLines()).toEqual([expect.stringContaining('exit code 1')]);

    rerender(runAs('succeeded', new Date(NOW).toISOString()));
    expect(big).toBeInTheDocument();
    expect(within(big).queryByText('Live')).not.toBeInTheDocument();
  });

  // NOTE: a browser resets the scroll of a node that moves, which jsdom does not.
  it('opens straight over the page where there is no smaller log', async () => {
    forge = { has_events: true, events: [event(1, 'tool', 'read a.ts')] };
    const onClose = vi.fn();
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RunLogDialog ticketId="t1" run={runAs('running')} onClose={onClose} />
      </QueryClientProvider>,
    );

    const big: HTMLElement = screen.getByRole('dialog', { name: 'Log · Build, attempt 3' });
    expect(await within(big).findByRole('listitem')).toHaveTextContent('1 file read');
    fireEvent.click(within(big).getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });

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
