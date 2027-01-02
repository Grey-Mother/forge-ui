import { planComment, stubPlanComments, type ForgeComments } from '../test/helpers';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import type { OpenGate, PlanComment, Station } from '../api/types';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { UNSENT_UNREAD } from '../lib/planComments';
import { Suspense } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ArtifactSummary,
  ChecksStatus,
  Gate,
  GateKind,
  PullRequest,
  Role,
  Run,
  RunSummary,
  Ticket,
  TicketPart,
} from '../api/types';
import { ToastProbe, meAs, screenshot, signedIn, toastText, writes } from '../test/helpers';
import { linkedTicket, refuseEarlyStarts, type Within } from '../test/helpers';
import { StartAnywayDialog } from '../components/StartAnywayDialog';
import { toUpdateTicket } from '../components/EditTicketDialog';
import type { LinkedTicket, Page, TicketSummary } from '../api/types';
import { Component as TicketPage } from './TicketPage';
import { epicTicket, proposedTasks, taskOf, ticketPart } from '../test/helpers';

interface Refusal {
  status: number;
  description: string;
}

const TICKET: Ticket = {
  id: 't1',
  key: 'GM-007',
  title: 'Rate limit the API',
  description: Array.from({ length: 12 }, (_, i) => `Line ${i + 1} of the description.`).join(
    '\n\n',
  ),
  type: 'feature',
  status: 'waiting',
  origin: 'ui',
  repositories: ['example/api'],
  tags: ['api'],
  priority: 'high',
  dod: ['one', 'two', 'three', 'four', 'five', 'six'],
  pipeline: { id: 'p1', config: '9f2c1e7ab04d5c63', version: 1 },
  user_id: 'maya',
  station: 'build',
  rank: 0,
  auto_approve: false,
  created: '2026-12-08T10:15:00.000Z',
  modified: '2026-12-08T10:15:00.000Z',
  runs: [
    {
      id: 'run-plan-1',
      station: 'plan',
      status: 'succeeded',
      attempt: 1,
      created: '2026-12-08T09:00:00.000Z',
    },
    {
      id: 'run-build-1',
      station: 'build',
      status: 'failed',
      attempt: 1,
      created: '2026-12-08T09:00:00.000Z',
    },
    {
      id: 'run-build-2',
      station: 'build',
      status: 'failed',
      attempt: 2,
      created: '2026-12-08T09:00:00.000Z',
    },
  ],
};

const PULL: PullRequest = {
  repository: 'example/api',
  number: 7,
  url: 'https://github.com/example/api/pull/7',
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/**
 * Forge answers every write with `refusal` when there is one, and with the ticket otherwise.
 * Once a write went out, the ticket reads as changed by `after`.
 */
function renderTicket(
  over: Partial<Ticket> = {},
  {
    refusal,
    after,
    runs = {},
    entry = '/tickets/t1',
    role,
    comments = [],
    refuse = {},
    content = '# The plan\n\nAdd a **limit** per key.',
  }: {
    /** What its plan says, or the status that reading it fails with. */
    content?: string | number;
    refusal?: Refusal;
    /** Or the status that reading the ticket then fails with. */
    after?: Partial<Ticket> | number;
    /**
     * What forge has on a run, by its id, or the status it fails with. Any other run is a 404, as
     * from a forge up to 1.3.0.
     */
    runs?: Record<string, Partial<Run> | number>;
    entry?: string;
    role?: Role;
    /** The comments on its plan. */
    comments?: PlanComment[];
    /** What forge answers in place of them. */
    refuse?: ForgeComments['refuse'];
  } = {},
) {
  const asked: Ticket = { ...TICKET, ...over };
  // NOTE: forge tells a run's times on its ticket too.
  const timesOf = (id: string) => {
    const has = runs[id];
    if (typeof has !== 'object') return {};
    const { started, finished } = has;
    return { ...(started && { started }), ...(finished && { finished }) };
  };
  const ticket: Ticket = {
    ...asked,
    runs: asked.runs.map((r) => ({ ...r, ...timesOf(r.id) })),
  };
  let written = false;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (url.endsWith('/users/me'))
        return Promise.resolve(new Response(JSON.stringify(meAs(role ?? 'admin'))));
      const artifactId = /\/v1\/artifacts\/([^/]+)$/.exec(url)?.[1];
      if (artifactId && typeof content === 'number')
        return Promise.resolve(
          new Response(JSON.stringify({ description: 'Forge is down' }), { status: content }),
        );
      if (artifactId)
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ...ticket.artifacts?.find((a) => a.id === artifactId),
              content: ticket.artifacts?.some((a) => a.id === artifactId && a.type === 'image')
                ? 'data:image/png;base64,iVBORw0KGgo='
                : content,
            }),
          ),
        );
      // NOTE: a forge without run logs; RunLog.test.tsx has one with them.
      if (url.includes('/events?'))
        return Promise.resolve(new Response('Not Found', { status: 404 }));

      const runId = /\/runs\/([^/]+)$/.exec(url)?.[1];
      if (runId) {
        const has = runs[runId] ?? 404;
        const run = { ...ticket.runs.find((r) => r.id === runId), created: TICKET.created };
        return Promise.resolve(
          typeof has === 'number'
            ? new Response(JSON.stringify({ description: 'No such route' }), { status: has })
            : new Response(JSON.stringify({ ...run, ...has })),
        );
      }
      if (init?.method && refusal)
        return Promise.resolve(
          new Response(JSON.stringify({ description: refusal.description }), {
            status: refusal.status,
          }),
        );
      if (written && !init?.method && typeof after === 'number')
        return Promise.resolve(
          new Response(JSON.stringify({ description: 'Forge is down' }), { status: after }),
        );
      written ||= !!init?.method;
      return Promise.resolve(
        new Response(
          JSON.stringify(written ? { ...ticket, ...(typeof after === 'object' && after) } : ticket),
        ),
      );
    }),
  );
  stubPlanComments(...comments).refuse = refuse;
  const qc = signedIn(role);
  // NOTE: a refused read is tried again only after a second, about as long as a test waits.
  if (refuse.GET) qc.setDefaultOptions({ queries: { retry: false } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProbe />
        <StartAnywayDialog />
        <Suspense fallback="loading">
          <Routes>
            <Route path="/tickets/:id" element={<TicketPage />} />
          </Routes>
        </Suspense>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}

it('says which organization the ticket belongs to: where its plan will look, and among its details', async () => {
  renderTicket({ organization: 'acme', repositories: [], station: 'plan', status: 'in_progress' });
  const repositories = within(await screen.findByRole('region', { name: 'Repositories' }));
  expect(repositories.getByText('The plan picks them, in acme.')).toBeInTheDocument();
  expect(screen.getByText('organization').nextElementSibling).toHaveTextContent('acme');
});

it('says nothing of an organization for a forge that names none', async () => {
  renderTicket({ repositories: [], station: 'plan', status: 'in_progress' });
  const repositories = within(await screen.findByRole('region', { name: 'Repositories' }));
  expect(repositories.getByText('The plan picks them.')).toBeInTheDocument();
  expect(screen.queryByText('organization')).not.toBeInTheDocument();
});

describe('the pipeline', () => {
  const pipelineOf = async () => within(await screen.findByRole('region', { name: 'Pipeline' }));
  const RUNS: Record<string, Partial<Run>> = {
    'run-build-1': {
      error: 'The run timed out',
      started: '2026-12-08T10:00:00.000Z',
      finished: '2026-12-08T10:14:00.000Z',
    },
    'run-build-2': {
      summary: 'Could not finish the limiter.',
      usage: { model: 'claude-sonnet-5-5', input_tokens: 412_000 },
      result: {
        pull_requests: [{ repository: 'example/api', number: 12, url: 'javascript:alert(1)' }],
        reviews: [{ repository: 'example/api', number: 12, verdict: 'request_changes' }],
        details: [null, { repo: 'Example/API', number: 12, summary: 'No test for the 429.' }],
      },
    },
  };
  const COSTS: Partial<Ticket> = {
    cost_usd: 5.26,
    runs: TICKET.runs.map((r, i) => ({ ...r, cost_usd: [0.62, 1.94, 2.7][i] })),
  };

  it('shows a pass per try, why it went back, and opens a run on a click', async () => {
    const user = userEvent.setup();
    renderTicket(COSTS, { runs: RUNS });
    const pipeline = await pipelineOf();
    expect(pipeline.getByText('Pass 2')).toBeInTheDocument();
    expect(await pipeline.findByText(/Failed, tried again: The run timed out/)).toBeInTheDocument();

    // The latest run is open until another one is picked.
    const latest = within(pipeline.getByRole('region', { name: 'Build #2' }));
    expect(await latest.findByText('Could not finish the limiter.')).toBeInTheDocument();
    expect(latest.getByText('claude-sonnet-5-5')).toBeInTheDocument();
    expect(latest.getByText('412,000')).toBeInTheDocument();
    expect(latest.getByText('asks for changes')).toBeInTheDocument();
    expect(latest.getByText('No test for the 429.')).toBeInTheDocument();
    // An agent's url that is not http(s) is no link.
    for (const link of latest.queryAllByRole('link'))
      expect(link).toHaveAttribute('href', expect.stringMatching(/^https:/));

    const first = pipeline.getByRole('button', { name: /Build #1/ });
    expect(first).toHaveTextContent('14m · $1.94');
    await user.click(first);
    expect(first).toHaveAttribute('aria-pressed', 'true');
    const failed = within(pipeline.getByRole('region', { name: 'Build #1' }));
    expect(failed.getByText('The run timed out')).toBeInTheDocument();
    expect(failed.getByText('run-build-1')).toBeInTheDocument();

    await user.click(pipeline.getByRole('button', { name: /Intake/ }));
    expect(pipeline.getByText(/no agent runs here/)).toBeInTheDocument();

    // The arrows go from run to run, and Esc back to the latest.
    await user.keyboard('{ArrowRight}');
    expect(pipeline.getByRole('region', { name: 'Plan' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(pipeline.getByRole('region', { name: 'Build #2' })).toBeInTheDocument();
  });

  describe('the Slack post at deploy', () => {
    const at = (status: Run['status'], ticket: Ticket['status']): Partial<Ticket> => ({
      station: 'deploy',
      status: ticket,
      runs: [{ id: 'post', station: 'deploy', status, attempt: 1, created: TICKET.created }],
    });
    const deploy = async () => within((await pipelineOf()).getByRole('region', { name: 'Deploy' }));

    it('links the message once it is posted', async () => {
      const permalink = 'https://acme.slack.com/archives/C1/p1';
      renderTicket(at('succeeded', 'done'), {
        runs: { post: { result: { channel: 'deploys', permalink } } },
      });
      const shown = await deploy();
      expect(await shown.findByText(/Posted to #deploys/)).toBeInTheDocument();
      expect(shown.getByRole('link', { name: 'Open the message' })).toHaveAttribute(
        'href',
        permalink,
      );
    });

    it('says why it failed on a ticket that is done all the same', async () => {
      renderTicket(at('failed', 'done'), {
        runs: { post: { error: 'Slack refused it: not_in_channel' } },
      });
      expect(
        await (await deploy()).findByText(/Could not post to Slack: .*not_in_channel/),
      ).toBeInTheDocument();
      expect(screen.getByText('Shipped.')).toBeInTheDocument();
    });

    it('never calls a failed post posted, even before its error is read', async () => {
      renderTicket(at('failed', 'done'), { runs: { post: {} } });
      const shown = await deploy();
      expect(await shown.findByText('Could not post to Slack')).toBeInTheDocument();
      expect(shown.queryByText(/Posted to/)).not.toBeInTheDocument();
    });

    it('names no agent while forge posts', async () => {
      renderTicket(at('running', 'in_progress'));
      const shown = await deploy();
      expect(shown.getByText('posting to Slack')).toBeInTheDocument();
      expect(screen.getByText('Posting to Slack')).toBeInTheDocument();
      expect(screen.queryByText(/agent at work/)).not.toBeInTheDocument();
    });
  });

  describe('at Check the UI', () => {
    const BUILT: RunSummary[] = [
      { ...TICKET.runs[0]!, created: '2026-12-08T09:00:00.000Z' },
      { ...TICKET.runs[1]!, status: 'succeeded', created: '2026-12-08T09:30:00.000Z' },
    ];

    const OPEN: OpenGate = { id: 'g1', kind: 'ui_check', created: '2026-12-08T10:00:00.000Z' };
    const WAITING: Partial<Ticket> = {
      runs: BUILT,
      gate: OPEN,
      gates: [{ ...OPEN, status: 'open' }],
      artifacts: [screenshot('after', { created: '2026-12-08T09:50:00.000Z' })],
    };

    it('shows the gate, and Decide opens the screenshots with their boxes', async () => {
      const user = userEvent.setup();
      renderTicket(WAITING);
      const pipeline: Within = await pipelineOf();
      expect(pipeline.getByRole('button', { name: /^Check the UI: / })).toBeInTheDocument();
      expect(pipeline.getByText(/^Waiting for UI check, opened/)).toBeInTheDocument();
      expect(screen.getByText('The screenshots are waiting for your check.')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Decide' }));
      const dialog: Within = within(screen.getByRole('dialog', { name: 'Check the UI · GM-007' }));
      expect(dialog.getByRole('textbox', { name: 'Comment on Board, desktop' })).toBeVisible();
    });

    it('offers nothing to decide to someone who cannot', async () => {
      renderTicket(WAITING, { role: 'member' });
      expect(
        await screen.findByText('The screenshots are waiting for an approver’s check.'),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Decide' })).toBeNull();
    });

    it.each<{ status: Gate['status']; station: Station; says: string }>([
      { status: 'approved', station: 'review', says: 'Review was asked to start.' },
      { status: 'changes_requested', station: 'build', says: 'Went back to Build.' },
    ])('says what forge did once $status', async ({ status, station, says }) => {
      const user = userEvent.setup();
      const decided: string = '2026-12-08T10:30:00.000Z';
      const gates: Gate[] = [{ ...OPEN, status, decided, decided_by: 'jonas' }];
      const next: RunSummary = { ...BUILT[1]!, id: 'next', station, created: decided };
      renderTicket({ station, status: 'in_progress', runs: [...BUILT, next], gates });
      const pipeline: Within = await pipelineOf();
      await user.click(pipeline.getByRole('button', { name: /^Check the UI: .* by/ }));
      expect(pipeline.getByRole('region', { name: 'Check the UI' })).toHaveTextContent(says);
    });

    it('is still ahead of the build that follows a code review sent back', async () => {
      const user = userEvent.setup();
      const [approved, reviewed, sentBack, again]: string[] = [
        '2026-12-08T10:30:00.000Z',
        '2026-12-08T10:31:00.000Z',
        '2026-12-08T11:00:00.000Z',
        '2026-12-08T11:30:00.000Z',
      ];

      const gates: Gate[] = [
        { ...OPEN, status: 'approved', decided: approved },
        {
          id: 'g2',
          kind: 'code_review',
          status: 'changes_requested',
          created: sentBack!,
          decided: sentBack,
        },
      ];

      const runs: RunSummary[] = [
        ...BUILT,
        { ...BUILT[1]!, id: 'review', station: 'review', created: reviewed! },
        { ...BUILT[1]!, id: 'again', created: again! },
      ];

      renderTicket({ station: 'build', status: 'in_progress', risk: { level: 'R2' }, runs, gates });
      const pipeline: Within = await pipelineOf();
      await user.click(pipeline.getByRole('button', { name: 'Check the UI: still ahead' }));
      expect(pipeline.getByRole('region', { name: 'Check the UI' })).toHaveTextContent(
        'so a person approves here before forge starts the review, if the build saved new screenshots.',
      );
    });

    it('is no step of a ticket without the gate', async () => {
      renderTicket({ status: 'in_progress', runs: BUILT, gates: [] });
      const pipeline: Within = await pipelineOf();
      expect(pipeline.queryByRole('button', { name: /^Check the UI/ })).toBeNull();
      expect(pipeline.getByRole('button', { name: /^Code review/ })).toBeInTheDocument();
    });
  });

  describe('the way back', () => {
    /** From the top of a stop with all four lines to the end of who paid. */
    const STOP: number = 102;
    const HALF_MARK: number = 15;
    const HALF_DOT: number = 11;
    const PLAN: RunSummary = {
      id: 'p1',
      station: 'plan',
      status: 'failed',
      attempt: 1,
      created: '2026-12-08T09:00:00.000Z',
      paid_by: 'gateway',
      cost_usd: 1.5,
    };
    const TWO_FAILED: Partial<Ticket> = {
      station: 'plan',
      runs: [PLAN, { ...PLAN, id: 'p2', attempt: 2 }],
    };
    const ASKED_ON_PLAN: Partial<Ticket> = {
      station: 'plan',
      runs: [
        { ...PLAN, status: 'succeeded' },
        { ...PLAN, id: 'p2', attempt: 2, created: '2026-12-08T11:00:00.000Z' },
      ],
      gates: [
        {
          id: 'g1',
          kind: 'plan_approval',
          status: 'changes_requested',
          created: '2026-12-08T10:00:00.000Z',
          decided: '2026-12-08T10:30:00.000Z',
          decided_by: 'jonas',
          comment: 'Split it',
        },
      ],
    };
    const REVIEW_TO_BUILD: Partial<Ticket> = {
      station: 'build',
      runs: [
        { ...PLAN, status: 'succeeded' },
        { ...PLAN, id: 'b1', station: 'build', status: 'succeeded' },
        { ...PLAN, id: 'r1', station: 'review' },
        { ...PLAN, id: 'b2', station: 'build', attempt: 2 },
      ],
    };

    const pixels = (size: string): number => {
      expect(size).toMatch(/rem$/);
      const px: number = parseFloat(size) * 16;

      return px;
    };
    const topOf = (at: HTMLElement): number => pixels(at.style.top);
    const stopOf = (button: HTMLElement): number => topOf(button.closest('li')!);

    it('keeps its mark clear of a failed run that says who paid', async () => {
      renderTicket(TWO_FAILED);
      const pipeline: Within = await pipelineOf();
      const first: HTMLElement = pipeline.getByRole('button', { name: /^Plan #1/ });
      expect(first).toHaveTextContent('LiteLLM');
      expect(pipeline.getByRole('button', { name: /^Plan #2/ })).toHaveTextContent('LiteLLM');

      const loop: HTMLElement = pipeline.getByText('↺').closest('li')!;
      const mark: HTMLElement = loop.querySelector<HTMLElement>(':scope > span')!;
      expect(topOf(mark) - HALF_MARK).toBeGreaterThanOrEqual(stopOf(first) + STOP);
    });

    it('leaves room for all four lines under the last stop', async () => {
      renderTicket(TWO_FAILED);
      const pipeline: Within = await pipelineOf();
      const last: HTMLElement = pipeline.getByRole('button', { name: /^Plan #2/ });
      const flow: HTMLElement = pipeline.getByRole('list', { name: 'Runs' }).parentElement!;
      expect(pixels(flow.style.height)).toBeGreaterThanOrEqual(stopOf(last) + STOP);
    });

    it('leaves from the gate where a person asked for changes, which stays on the line and opens', async () => {
      const user = userEvent.setup();
      renderTicket(ASKED_ON_PLAN);
      const pipeline: Within = await pipelineOf();
      const first: HTMLElement = pipeline.getByRole('button', { name: /^Plan #1/ });
      expect(first).toHaveTextContent('LiteLLM');

      const mark: HTMLElement = pipeline.getByRole('button', {
        name: /^Plan approval: changes requested by \u2068jonas\u2069, /,
      });
      const gate: HTMLElement = mark.closest('li')!;
      expect(gate.style.left).toBe('40%');
      expect(topOf(gate)).toBe(stopOf(first) + HALF_DOT);
      expect(pipeline.getAllByText('↺')).toEqual([mark]);
      expect(pipeline.getByText('Changes requested')).toBeInTheDocument();
      expect(document.querySelector('.flow path[d="M228 24H304"]')).toBeInTheDocument();
      await user.click(mark);
      expect(pipeline.getByRole('region', { name: 'Plan approval' })).toHaveTextContent(
        'jonas asked for changes',
      );
    });

    it.each([
      {
        name: 'the same station',
        ticket: TWO_FAILED,
        way: 'M228 24H276A45 45 0 0 1 321 69V99A45 45 0 0 1 276 144H180A45 45 0 0 0 135 189V219A45 45 0 0 0 180 264H228',
      },
      {
        name: 'an earlier station',
        ticket: REVIEW_TO_BUILD,
        way: 'M532 24H580A45 45 0 0 1 625 69V99A45 45 0 0 1 580 144H332A45 45 0 0 0 287 189V219A45 45 0 0 0 332 264H380',
      },
      {
        name: 'the same station from a gate',
        ticket: ASKED_ON_PLAN,
        way: 'M304 24H316A45 45 0 0 1 361 69V99A45 45 0 0 1 316 144H180A45 45 0 0 0 135 189V219A45 45 0 0 0 180 264H228',
      },
    ])('goes from stop to stop with round turns, to $name', async ({ ticket, way }) => {
      renderTicket(ticket);
      await pipelineOf();
      const lines: (string | null)[] = [
        ...document.querySelectorAll('.flow path[stroke-dasharray="4 4"]'),
      ].map((line) => line.getAttribute('d'));
      expect(lines).toEqual([way]);
    });
  });

  it('adds up the cost of each station and of the ticket', async () => {
    // NOTE: not what the stations add up to, so it shows where the total is read from.
    renderTicket({ ...COSTS, cost_usd: 5.5 }, { runs: RUNS });
    const costs = within((await pipelineOf()).getByRole('table', { name: 'cost by station' }));
    expect(costs.getByRole('row', { name: 'Plan 1 $0.62' })).toBeInTheDocument();
    expect(costs.getByRole('row', { name: 'Build 2 $4.64' })).toBeInTheDocument();
    expect(costs.getByRole('row', { name: 'Review – –' })).toBeInTheDocument();
    expect(costs.getByRole('row', { name: 'Total 3 $5.50' })).toBeInTheDocument();
    expect(screen.getByText('Cost so far').nextSibling).toHaveTextContent('$5.50');
    expect(screen.queryByText(/without sending a cost/)).not.toBeInTheDocument();
  });

  it.each<{ given: string; over: Partial<RunSummary>; says: string[] }>([
    {
      given: 'a plan run',
      over: { paid_by: 'plan' },
      says: ['Claude plan', '412K tokens'],
    },
    {
      given: 'a LiteLLM run',
      over: { paid_by: 'gateway', cost_usd: 1.5 },
      says: ['LiteLLM', '$1.50'],
    },
    {
      given: 'a LiteLLM run without a token',
      over: { paid_by: 'gateway', cost_usd: 1.5, fallback_reason: 'no_token' },
      says: ['LiteLLM', '$1.50', 'the ticket’s creator has no Claude token'],
    },
    {
      given: 'a refused token',
      over: { paid_by: 'gateway', cost_usd: 1.5, fallback_reason: 'refused' },
      says: ['LiteLLM', '$1.50', 'Claude refused the creator’s token'],
    },
    {
      given: 'a reached limit',
      over: { paid_by: 'gateway', cost_usd: 1.5, fallback_reason: 'limit' },
      says: ['LiteLLM', '$1.50', 'the creator’s plan reached its limit'],
    },
  ])('says who paid and why for $given that succeeded', async ({ over, says }) => {
    const record: RunSummary = {
      id: 'p',
      station: 'plan',
      status: 'succeeded',
      attempt: 1,
      created: '2026-12-08T10:00:00.000Z',
      ...over,
    };
    const usage = { input_tokens: 412_000 };
    renderTicket(
      { station: 'plan', cost_usd: over.cost_usd ?? 0, runs: [record] },
      { runs: { p: { usage } } },
    );
    const pipeline = await pipelineOf();
    const detail = pipeline.getByRole('region', { name: 'Plan' });
    await waitFor(() => says.forEach((text) => expect(detail).toHaveTextContent(text)));
    const total: string = over.cost_usd ? '$1.50' : 'Claude plan';
    expect(pipeline.getByRole('row', { name: `Total 1 ${total}` })).toBeInTheDocument();
    const stop = pipeline.getByRole('button', { name: /^Plan/ });
    says.slice(0, 2).forEach((text) => expect(stop).toHaveTextContent(text));
    expect(screen.queryByText(/\$0/)).not.toBeInTheDocument();
    expect(screen.queryByText(/without sending a cost/)).not.toBeInTheDocument();
  });

  it('says the plan could not pay for a run that failed for it, and names no LiteLLM', async () => {
    const record: RunSummary = {
      id: 'p',
      station: 'plan',
      status: 'failed',
      attempt: 1,
      created: '2026-12-08T10:00:00.000Z',
      paid_by: 'plan',
      fallback_reason: 'limit',
    };
    renderTicket({ station: 'plan', cost_usd: 0, runs: [record] }, { runs: { p: {} } });
    const pipeline = await pipelineOf();
    const detail = pipeline.getByRole('region', { name: 'Plan' });
    expect(detail).toHaveTextContent('The plan could not pay');
    expect(detail).toHaveTextContent('the creator’s plan reached its limit');
    expect(document.body).not.toHaveTextContent('LiteLLM');
    expect(screen.queryByText(/without sending a cost/)).not.toBeInTheDocument();
  });

  it('says how many runs the total leaves out, and shows no $0 for a cost nobody sent', async () => {
    renderTicket({ cost_usd: 0 });
    const pipeline = await pipelineOf();
    expect(pipeline.getByRole('row', { name: 'Total 3 –' })).toBeInTheDocument();
    expect(pipeline.getByText(/^3 runs ended without sending a cost/)).toBeInTheDocument();
    expect(screen.getByText('Cost so far').nextSibling).toHaveTextContent('–');
  });

  it('follows a run at work, and shows how it ended once the ticket says so', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-08T10:07:00.000Z'), shouldAdvanceTime: true });
    const started = '2026-12-08T10:00:00.000Z';
    const [plan] = TICKET.runs;
    const running = {
      id: 'b',
      station: 'build',
      status: 'running',
      attempt: 1,
      created: '2026-12-08T09:00:00.000Z',
    } as const;
    const runs: Record<string, Partial<Run>> = { b: { started } };
    const qc = renderTicket({ status: 'in_progress', runs: [plan!, running] }, { runs });
    const pipeline = await pipelineOf();
    expect(pipeline.getByText('Build: agent at work')).toBeInTheDocument();
    const stop = pipeline.getByRole('button', { name: /^Build/ });
    await waitFor(() => expect(stop).toHaveTextContent('Working · 7m'));
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(stop).toHaveTextContent('Working · 8m');

    const ended = { status: 'failed', cost_usd: 1.5 } as const;
    runs.b = { ...ended, started, finished: '2026-12-08T10:09:00.000Z', error: 'Out of turns' };
    act(() => {
      qc.setQueryData<Ticket>(
        ['tickets', 't1'],
        (now) =>
          now && {
            ...now,
            status: 'failed',
            runs: [plan!, { ...running, ...ended, started, finished: '2026-12-08T10:09:00.000Z' }],
          },
      );
    });
    expect(await pipeline.findByText('Out of turns')).toBeInTheDocument();
    expect(stop).toHaveTextContent('9m · $1.50');
  });

  it('waits for no agent on a run that a merge by hand overtook', async () => {
    const [plan] = TICKET.runs;
    const requested = { ...TICKET.runs[1]!, id: 'b', status: 'requested' } as const;
    renderTicket({ status: 'done', runs: [plan!, requested] }, { entry: '/tickets/t1?run=b' });
    expect(await screen.findByRole('region', { name: 'Build' })).toHaveTextContent('skipped');
    expect(screen.queryByText('Waiting for an agent to pick it up.')).not.toBeInTheDocument();
  });

  it('says a run is only queued until an agent picks it up', async () => {
    const started = [{ ...TICKET.runs[0]!, status: 'requested' as const }];
    renderTicket({ status: 'in_progress', station: 'plan', runs: started });
    expect((await pipelineOf()).getByText('Plan: waiting for an agent')).toBeInTheDocument();
  });

  it('reads a run again by itself after forge could not answer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const runs: Record<string, Partial<Run> | number> = { 'run-build-2': 503 };
    renderTicket({}, { runs });
    const pipeline = await pipelineOf();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(pipeline.getByText(/Could not read this run/)).toBeInTheDocument();
    runs['run-build-2'] = { summary: 'Back again.' };
    await act(() => vi.advanceTimersByTimeAsync(6_000));
    expect(pipeline.getByText('Back again.')).toBeInTheDocument();
  });

  it.each([
    { reviews: [{ repo: 'a/b', number: 1, verdict: 'approved' }] },
    { reviews: [null, 'x', { verdict: 'approve' }], artifacts: 'none' },
    { pull_requests: { a: 1 }, artifacts: [null, { name: { a: 1 } }] },
    { risk: { level: 'R1', reason: { a: 1 } } },
    { risk: 'R1', reviews: 'none' },
  ])('still opens with a result forge never checked: %j', async (result) => {
    renderTicket(
      {},
      { runs: { 'run-build-2': { summary: 'Done.', result: result as unknown as Run['result'] } } },
    );
    expect(await (await pipelineOf()).findByText('Done.')).toBeInTheDocument();
    expect(screen.queryByText(/undefined/)).not.toBeInTheDocument();
  });

  it('claims no approval for a gate that an older forge does not tell of', async () => {
    renderTicket();
    expect(
      (await pipelineOf()).getByRole('button', { name: /^Plan approval: passed or not needed/ }),
    ).toBeInTheDocument();
  });

  it('says so, and invents no cost, when forge serves neither runs nor costs', async () => {
    renderTicket();
    const pipeline = await pipelineOf();
    expect(await pipeline.findByText(/Forge has no details for this run/)).toBeInTheDocument();
    expect(pipeline.getByText(/does not serve costs yet/)).toBeInTheDocument();
    expect(pipeline.queryByText(/\$/)).not.toBeInTheDocument();
  });

  it.each([
    ['?station=plan', 'Plan'],
    ['?station=build', 'Build #2'],
    ['?run=run-build-1', 'Build #1'],
    ['?run=gone', 'Build #2'],
  ])('opens at what a link names: %s', async (query, name) => {
    renderTicket({}, { entry: `/tickets/t1${query}` });
    expect((await pipelineOf()).getByRole('region', { name })).toBeInTheDocument();
  });
});

it.each([
  { role: 'viewer', items: [] },
  { role: 'member', items: ['Edit', 'Cancel ticket'] },
  { role: 'approver', items: ['Edit', 'Move to Done', 'Cancel ticket'] },
  { role: 'admin', items: ['Edit', 'Move to Done', 'Cancel ticket', 'Delete ticket'] },
] as const)('offers a $role only what their role can do', async ({ role, items }) => {
  const gate = { id: 'g1', kind: 'code_review', created: TICKET.created } as const;
  renderTicket({ station: 'review', gate }, { role });
  await screen.findByRole('heading', { level: 1 });
  const menu = screen.queryByLabelText('Ticket actions')?.closest('details');
  const offered = menu ? within(menu).getAllByRole('button', { hidden: true }) : [];
  expect(offered.map((b) => b.textContent)).toEqual(items);

  const decides = role === 'approver' || role === 'admin';
  expect(screen.queryAllByRole('button', { name: /^Decide/ }).length > 0).toBe(decides);
  expect(screen.getByText(/The code is waiting for/)).toHaveTextContent(
    decides ? 'your review' : 'an approver’s review',
  );
});

it.each([
  { role: 'member', locked: true },
  { role: 'approver', locked: false },
] as const)('keeps why a ticket needs no approval from a $role: $locked', async (scenario) => {
  const { role, locked } = scenario;
  const user = userEvent.setup();
  renderTicket({ risk: { level: 'R0', reason: 'docs' } }, { role });
  await user.click(await screen.findByLabelText('Ticket actions'));
  await user.click(screen.getByRole('button', { name: 'Edit' }));
  const dialog = within(screen.getByRole('dialog'));
  const reason = dialog.getByRole('textbox', { name: /^Why this risk level/ });
  expect(reason.matches(':disabled')).toBe(locked);
  expect(dialog.queryByText('Why this risk level (approvers only)') !== null).toBe(locked);

  // NOTE: with a risk that has gates, the reason is anyone's to give.
  await user.selectOptions(dialog.getByRole('combobox', { name: 'Risk' }), 'R1');
  expect(reason).toBeEnabled();
});

it('decides the open gate: changes need a comment, which goes to forge', async () => {
  const user = userEvent.setup();
  renderTicket({
    station: 'review',
    gate: { id: 'g1', kind: 'code_review', created: '2026-12-08T10:15:00.000Z' },
  });
  await user.click(await screen.findByRole('button', { name: 'Decide' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Code review · GM-007' }));
  await user.click(dialog.getByRole('radio', { name: /Request changes/ }));
  await user.click(dialog.getByRole('button', { name: 'Request changes' }));
  expect(dialog.getByRole('textbox', { name: 'What to change' })).toHaveAccessibleDescription(
    'Say what to change.',
  );
  expect(writes()).toEqual([]);

  await user.type(dialog.getByRole('textbox', { name: 'What to change' }), 'Add a test');
  await user.click(dialog.getByRole('button', { name: 'Request changes' }));
  await waitFor(() =>
    expect(writes()).toEqual([
      {
        url: '/api/v1/gates/g1',
        method: 'PATCH',
        body: { status: 'changes_requested', comment: 'Add a test' },
      },
    ]),
  );
});

it('shows who decided a gate, when, why and what came of it, on a click', async () => {
  const user = userEvent.setup();
  renderTicket({
    station: 'build',
    status: 'in_progress',
    runs: [
      {
        id: 'p',
        station: 'plan',
        status: 'succeeded',
        attempt: 1,
        created: '2026-12-08T09:00:00.000Z',
      },
      {
        id: 'b',
        station: 'build',
        status: 'succeeded',
        attempt: 1,
        created: '2026-12-08T09:00:00.000Z',
      },
      {
        id: 'r',
        station: 'review',
        status: 'succeeded',
        attempt: 1,
        created: '2026-12-08T09:00:00.000Z',
      },
      {
        id: 'b2',
        station: 'build',
        status: 'running',
        attempt: 2,
        created: '2026-12-08T09:00:00.000Z',
      },
    ],
    gates: [
      {
        id: 'g1',
        kind: 'plan_approval',
        status: 'approved',
        created: '2026-12-08T10:15:00.000Z',
        decided: '2026-12-08T10:50:00.000Z',
        decided_by: 'dana',
      },
      {
        id: 'g2',
        kind: 'code_review',
        status: 'changes_requested',
        created: '2026-12-08T12:00:00.000Z',
        decided: '2026-12-08T13:10:00.000Z',
        decided_by: 'jonas',
        comment: 'Add a **test**',
      },
    ],
  });
  await user.click(
    await screen.findByRole('button', { name: /^Plan approval: approved by \u2068dana\u2069, / }),
  );
  const plan = screen.getByRole('region', { name: 'Plan approval' });
  expect(plan).toHaveTextContent('dana approved');
  expect(plan).toHaveTextContent('Waited 35m for a decision.');

  await user.click(
    screen.getByRole('button', { name: /^Code review: changes requested by \u2068jonas\u2069, / }),
  );
  const review = screen.getByRole('region', { name: 'Code review' });
  expect(review).toHaveTextContent('jonas asked for changes');
  expect(within(review).getByText('test').tagName).toBe('STRONG');
  expect(review).toHaveTextContent('Went back to Build.');
});

describe('approving only some pull requests', () => {
  const gate = { id: 'g1', kind: 'code_review', created: TICKET.created } as const;
  const web: PullRequest = {
    repository: 'example/web',
    number: 9,
    url: 'https://github.com/example/web/pull/9',
  };
  const merged = '2026-12-08T10:20:00.000Z';

  async function openDialog(
    pull_requests: PullRequest[],
    answers: Parameters<typeof renderTicket>[1] = {},
  ) {
    const user = userEvent.setup();
    renderTicket({ station: 'review', gate, pull_requests }, answers);
    await user.click(await screen.findByRole('button', { name: 'Decide' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Code review · GM-007' }));

    return { user, dialog };
  }

  it('offers all of them at first, and then names none to forge', async () => {
    const { user, dialog } = await openDialog([PULL, web]);
    expect(dialog.getByRole('checkbox', { name: 'Merge example/api#7' })).toBeChecked();
    expect(dialog.getByRole('checkbox', { name: 'Merge example/web#9' })).toBeChecked();
    expect(dialog.getByRole('link', { name: 'example/web#9' })).toHaveAttribute('href', web.url);
    expect(dialog.getByRole('status')).toHaveTextContent('Forge merges all 2 open pull requests.');

    await user.click(dialog.getByRole('button', { name: 'Approve and merge all 2' }));
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: '/api/v1/gates/g1', method: 'PATCH', body: { status: 'approved' } },
      ]),
    );
  });

  it('sends only the chosen one, by keyboard alone, and says the ticket waits for the rest', async () => {
    const { user, dialog } = await openDialog([PULL, web], {
      after: { gate: { ...gate, id: 'g2' }, pull_requests: [{ ...PULL, merged }, web] },
    });
    const box = dialog.getByRole('checkbox', { name: 'Merge example/web#9' });
    for (let i = 0; i < 20 && document.activeElement !== box; i += 1) await user.tab();
    expect(box).toHaveFocus();
    await user.keyboard(' ');
    expect(box).not.toBeChecked();
    expect(dialog.getByRole('status')).toHaveTextContent(
      'Forge merges 1 of 2 open pull requests. The ticket keeps waiting for a decision on the rest.',
    );

    const approve = dialog.getByRole('button', { name: 'Approve and merge 1 of 2' });
    for (let i = 0; i < 20 && document.activeElement !== approve; i += 1) await user.tab();
    expect(approve).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          url: '/api/v1/gates/g1',
          method: 'PATCH',
          body: {
            status: 'approved',
            pull_requests: [{ repository: 'example/api', number: 7 }],
          },
        },
      ]),
    );
    await waitFor(() =>
      expect(toastText()).toBe('GM-007: 1 of 2 merged. It waits for a decision on the rest.'),
    );
  });

  it('says that forge merges what was chosen when the ticket cannot be read after', async () => {
    const { user, dialog } = await openDialog([PULL, web], { after: 500 });
    await user.click(dialog.getByRole('checkbox', { name: 'Merge example/web#9' }));
    await user.click(dialog.getByRole('button', { name: 'Approve and merge 1 of 2' }));
    await waitFor(() =>
      expect(toastText()).toBe('GM-007: approved, forge is merging what you chose.'),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes()).toHaveLength(1);
  });

  it.each([
    {
      name: 'says nothing of an old merge error once what was chosen merged',
      pulls: [
        { ...PULL, merged },
        { ...web, merge_error: 'old' },
      ],
      said: 'The code is waiting for your review.',
    },
    {
      name: 'says why the merge of what was chosen failed, not the old error of the other',
      pulls: [
        { ...web, merge_error: 'old' },
        { ...PULL, merge_error: 'CI failed' },
      ],
      said: 'The merge failed: CI failed. Fix it on GitHub, then approve again.',
    },
  ])('$name', async ({ pulls, said }) => {
    renderTicket({
      station: 'review',
      status: 'waiting',
      gate: { ...gate, id: 'g2', created: merged },
      gates: [
        {
          ...gate,
          status: 'approved',
          decided: '2026-12-08T10:19:00.000Z',
          pull_requests: [{ repository: 'example/api', number: 7 }],
        },
        { ...gate, id: 'g2', status: 'open', created: merged },
      ],
      pull_requests: pulls,
    });

    expect(await screen.findByText(said)).toBeInTheDocument();
    expect(screen.getByText(/\bold\b/)).toBeInTheDocument();
  });

  it('sends nothing while none is chosen, not on Enter either', async () => {
    const { user, dialog } = await openDialog([PULL, web]);
    const box = dialog.getByRole('checkbox', { name: 'Merge example/api#7' });
    await user.click(dialog.getByRole('checkbox', { name: 'Merge example/web#9' }));
    await user.click(box);
    expect(dialog.getByRole('button', { name: 'Approve and merge 0 of 2' })).toBeDisabled();
    expect(dialog.getByRole('status')).toHaveTextContent(
      'Choose at least one pull request to merge.',
    );

    await user.type(box, '{Enter}', { skipClick: true });
    fireEvent.submit(box.closest('form')!);
    expect(writes()).toEqual([]);
  });

  it.each([
    { name: 'one', pulls: [PULL] },
    { name: 'one left and one merged', pulls: [{ ...PULL, merged }, web] },
  ])('has no checkbox with $name', async ({ pulls }) => {
    const { user, dialog } = await openDialog(pulls);
    expect(dialog.queryAllByRole('checkbox')).toEqual([]);
    expect(dialog.queryByRole('status')).toBeNull();
    expect(dialog.queryAllByText('merged')).toHaveLength(pulls.length - 1);
    await user.click(dialog.getByRole('button', { name: 'Approve and merge' }));
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: '/api/v1/gates/g1', method: 'PATCH', body: { status: 'approved' } },
      ]),
    );
  });

  it('has a checkbox only for those that are not merged', async () => {
    const docs: PullRequest = { repository: 'example/docs', number: 2, url: '', merged };
    const { dialog } = await openDialog([docs, PULL, web]);
    expect(dialog.getAllByRole('checkbox')).toHaveLength(2);
    expect(dialog.getByRole('button', { name: 'Approve and merge all 2' })).toBeEnabled();
  });

  it.each([
    { choice: 'Request changes', status: 'changes_requested' },
    { choice: 'Reject', status: 'rejected' },
  ])('is no part of "$choice", and is kept for an approval', async ({ choice, status }) => {
    const { user, dialog } = await openDialog([PULL, web]);
    await user.click(dialog.getByRole('checkbox', { name: 'Merge example/web#9' }));
    await user.click(dialog.getByRole('radio', { name: new RegExp(`^${choice}`) }));
    expect(dialog.queryAllByRole('checkbox')).toEqual([]);

    await user.click(dialog.getByRole('radio', { name: /^Approve and merge/ }));
    expect(dialog.getByRole('checkbox', { name: 'Merge example/web#9' })).not.toBeChecked();

    await user.click(dialog.getByRole('radio', { name: new RegExp(`^${choice}`) }));
    await user.type(dialog.getByRole('textbox'), 'Why');
    await user.click(dialog.getByRole('button', { name: choice }));
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: '/api/v1/gates/g1', method: 'PATCH', body: { status, comment: 'Why' } },
      ]),
    );
  });

  it.each([
    {
      name: 'an older forge',
      refusal: {
        status: 400,
        description: `["body should NOT have additional properties 'pull_requests'"]`,
      },
      says: 'This forge cannot approve only some pull requests yet, so nothing was merged. Update forge, or approve all of them.',
    },
    {
      name: 'a gate decided meanwhile',
      refusal: { status: 409, description: "Gate 'g1' was already decided" },
      says: "Gate 'g1' was already decided",
    },
  ])('stays open with why forge refused, and asks once: $name', async ({ refusal, says }) => {
    const { user, dialog } = await openDialog([PULL, web], { refusal });
    await user.click(dialog.getByRole('checkbox', { name: 'Merge example/web#9' }));
    await user.click(dialog.getByRole('button', { name: 'Approve and merge 1 of 2' }));
    expect(await dialog.findByText(says)).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
    expect(dialog.getByRole('checkbox', { name: 'Merge example/web#9' })).not.toBeChecked();
  });

  describe('in the history of the gate', () => {
    const key = ({ repository, number }: PullRequest) => ({ repository, number });
    const partial: Gate = {
      ...gate,
      status: 'approved',
      decided: '2026-12-08T10:19:00.000Z',
      decided_by: 'dana',
      pull_requests: [key(PULL)],
    };
    const next: Gate = {
      ...gate,
      id: 'g2',
      created: '2026-12-08T10:21:00.000Z',
      status: 'open',
    };

    it.each<{ name: string; first: Gate; pulls: PullRequest[]; says: string; names: boolean }>([
      {
        name: 'what it merged, and that the ticket waited for the rest',
        first: partial,
        pulls: [{ ...PULL, merged }, web],
        says: 'Forge merged them, and the ticket waited for a decision on the rest.',
        names: true,
      },
      {
        name: 'that the merge failed when one was not merged',
        first: { ...partial, pull_requests: [key(PULL), key(web)] },
        pulls: [{ ...PULL, merged }, web],
        says: 'The merge failed, so the gate opened again.',
        names: true,
      },
      {
        name: 'that the merge failed when it was merged only after the next gate',
        first: partial,
        pulls: [{ ...PULL, merged: '2026-12-08T11:00:00.000Z' }, web],
        says: 'The merge failed, so the gate opened again.',
        names: true,
      },
      {
        name: 'what it said before, of a gate that names none',
        first: { ...partial, pull_requests: undefined },
        pulls: [{ ...PULL, merged }, web],
        says: 'The merge failed, so the gate opened again.',
        names: false,
      },
    ])('says $name', async ({ first, pulls, says, names }) => {
      const user = userEvent.setup();
      const run = { status: 'succeeded', attempt: 1, created: '2026-12-08T09:00:00.000Z' } as const;
      renderTicket({
        station: 'review',
        gate: { id: 'g2', kind: 'code_review', created: next.created },
        gates: [first, next],
        pull_requests: pulls,
        runs: [
          { id: 'p', station: 'plan', ...run },
          { id: 'b', station: 'build', ...run },
          { id: 'r', station: 'review', ...run },
        ],
      });
      await user.click(await screen.findByRole('button', { name: /^Code review: / }));
      const review = within(screen.getByRole('region', { name: 'Code review' }));

      expect(review.getByText(says)).toBeInTheDocument();
      expect(review.queryAllByRole('link', { name: 'example/api#7' })).toHaveLength(names ? 1 : 0);
    });
  });
});

it('decides a budget gate: what was spent, and only approve or reject', async () => {
  const user = userEvent.setup();
  const gate = { id: 'g1', kind: 'budget', created: TICKET.created } as const;
  renderTicket({
    gate,
    gates: [{ ...gate, status: 'open' }],
    runs: TICKET.runs.slice(0, 1),
    cost_usd: 12.5,
  });
  expect(await screen.findByText(/^Waiting for budget/)).toBeInTheDocument();
  expect(screen.getByText(/reached its spending cap/)).toHaveTextContent(
    'Build is waiting for your approval to spend more.',
  );
  expect(screen.getByText(/Its agent starts once/)).toBeInTheDocument();
  expect(screen.queryByText(/Shipped/)).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Needs a person: decide the budget' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Budget · GM-007' }));
  expect(dialog.getByText(/^\$12\.50, which reached/)).toBeInTheDocument();
  expect(dialog.getAllByRole('radio')).toHaveLength(2);
  expect(dialog.queryByRole('radio', { name: /changes/ })).toBeNull();
  await user.click(dialog.getByRole('button', { name: 'Approve more budget' }));
  await waitFor(() =>
    expect(writes()).toEqual([
      { url: '/api/v1/gates/g1', method: 'PATCH', body: { status: 'approved' } },
    ]),
  );
  await waitFor(() => expect(toastText()).toBe('GM-007: more budget approved.'));
});

it('keeps the decision open with why forge refused it, when someone else was first', async () => {
  const user = userEvent.setup();
  const gate = { id: 'g1', kind: 'plan_approval', created: TICKET.created } as const;
  const qc = renderTicket(
    { station: 'plan', gate },
    { refusal: { status: 409, description: "Gate 'g1' is already approved" } },
  );
  await user.click(await screen.findByRole('button', { name: 'Decide' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByRole('textbox'), 'Looks right');
  // The poll shows the ticket past its gate while the dialog is still open.
  act(() => {
    qc.setQueryData<Ticket>(['tickets', 't1'], (now) => now && { ...now, gate: undefined });
  });
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Approve plan' })).toBeEnabled());
  await user.click(dialog.getByRole('button', { name: 'Approve plan' }));
  await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent('already approved'));
  expect(dialog.getByRole('textbox')).toHaveValue('Looks right');
});

const forgeIsDown = (): Response =>
  new Response(JSON.stringify({ description: 'Forge is down' }), { status: 400 });

describe('the decision on a plan with comments', () => {
  const PLAN_GATE: OpenGate = { id: 'g1', kind: 'plan_approval', created: TICKET.created };
  const openDialog = async (comments: PlanComment[], refuse: ForgeComments['refuse'] = {}) => {
    const user = userEvent.setup();
    renderTicket({ station: 'plan', gate: PLAN_GATE }, { comments, refuse });
    await user.click(await screen.findByRole('button', { name: 'Decide' }));
    const dialog = within(screen.getByRole('dialog'));
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Approve plan' })).toBeEnabled());

    return { user, dialog };
  };

  it('approves only on a second press while one is unsent', async () => {
    const { user, dialog } = await openDialog([planComment({ user_id: 'jonas@example.com' })]);
    expect(dialog.getByRole('alert')).toHaveTextContent('1 comment on this plan isn’t sent.');
    await user.click(dialog.getByRole('button', { name: 'Approve plan' }));
    expect(writes()).toEqual([]);
    await user.click(dialog.getByRole('button', { name: 'Yes, approve' }));
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: '/api/v1/gates/g1', method: 'PATCH', body: { status: 'approved' } },
      ]),
    );
  });

  it('approves nothing on the first press when they cannot be read, and says so', async () => {
    const { user, dialog } = await openDialog([], { GET: forgeIsDown });
    await user.click(dialog.getByRole('button', { name: 'Approve plan' }));
    expect(dialog.getByRole('alert')).toHaveTextContent(UNSENT_UNREAD);
    expect(dialog.getByRole('button', { name: 'Yes, approve' })).toBeEnabled();
    expect(writes()).toEqual([]);
  });

  it('asks for changes with only the comments on its lines', async () => {
    const { user, dialog } = await openDialog([planComment()]);
    await user.click(dialog.getByRole('radio', { name: /changes/ }));
    expect(dialog.getByRole('textbox', { name: 'Comment (optional)' })).not.toBeRequired();
    await user.click(dialog.getByRole('button', { name: /changes/ }));
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: '/api/v1/gates/g1', method: 'PATCH', body: { status: 'changes_requested' } },
      ]),
    );
  });

  it('still asks what to change once all are sent', async () => {
    const { user, dialog } = await openDialog([planComment({ sent: TICKET.created })]);
    expect(dialog.getByRole('alert')).toBeEmptyDOMElement();
    await user.click(dialog.getByRole('radio', { name: /changes/ }));
    expect(dialog.getByRole('textbox', { name: 'What to change' })).toBeRequired();
  });
});

describe('the approved gate of a plan', () => {
  const WROTE_TASKS: Partial<Run> = { result: { parts: proposedTasks() } };
  const ASKED: string = 'The build agent was asked to start.';
  const PLAN_RUN: RunSummary = TICKET.runs[0]!;
  const BUILD: RunSummary = { ...TICKET.runs[1]!, created: '2026-12-08T11:00:00.000Z' };
  const APPROVED: Gate = {
    id: 'g1',
    kind: 'plan_approval',
    status: 'approved',
    created: '2026-12-08T10:15:00.000Z',
    decided: '2026-12-08T10:50:00.000Z',
    decided_by: 'dana',
  };

  const PART: TicketPart = {
    ...proposedTasks()[0]!,
    id: 't2',
    key: 'GM-008',
    status: 'ready',
    station: 'intake',
    needs_person: false,
  };

  it.each<{ name: string; over: Partial<Ticket>; planRun: Partial<Run> | number; says: string }>([
    {
      name: 'it was split',
      over: { runs: [PLAN_RUN], parts: [PART] },
      planRun: WROTE_TASKS,
      says: 'The ticket was split into tasks.',
    },
    {
      name: 'it was sent to build as one',
      over: { runs: [PLAN_RUN, BUILD] },
      planRun: WROTE_TASKS,
      says: 'It was sent to build as one.',
    },
    {
      name: 'only the approval when its tasks are gone',
      over: { runs: [PLAN_RUN] },
      planRun: WROTE_TASKS,
      says: 'The plan was approved.',
    },
    {
      name: 'as before without tasks',
      over: { runs: [PLAN_RUN, BUILD] },
      planRun: {},
      says: ASKED,
    },
    {
      name: 'as before when the run cannot be read',
      over: { runs: [PLAN_RUN, BUILD] },
      planRun: 404,
      says: ASKED,
    },
  ])('says $name', async ({ over, planRun, says }) => {
    const user = userEvent.setup();
    const running: Partial<Ticket> = { status: 'in_progress', gates: [APPROVED] };
    const client: QueryClient = renderTicket(
      { ...running, ...over },
      { runs: { [PLAN_RUN.id]: planRun } },
    );

    await user.click(await screen.findByRole('button', { name: /^Plan approval: approved by/ }));
    const region: HTMLElement = screen.getByRole('region', { name: 'Plan approval' });
    // NOTE: the words of an unread run are also some of the expected ones, so wait for the read.
    await waitFor(() => expect(client.isFetching({ queryKey: ['run'] })).toBe(0));
    await waitFor(() => expect(region).toHaveTextContent(says));
  });
});

describe('the decision on a plan with tasks', () => {
  const GATE: OpenGate = { id: 'g1', kind: 'plan_approval', created: TICKET.created };
  const URL: string = '/api/v1/gates/g1';
  const SPLIT: string = 'Approve and split';
  const AS_ONE: string = 'Build as one';
  const LATE: string =
    'Forge did not answer in 120 seconds. It may have gone through. Check before you try again.';

  interface Opened {
    user: ReturnType<typeof userEvent.setup>;
    dialog: Within;
  }

  const openDialog = async (
    over: Partial<Ticket> = { proposed_parts: proposedTasks() },
    options: Parameters<typeof renderTicket>[1] = {},
  ): Promise<Opened> => {
    const user = userEvent.setup();
    renderTicket({ station: 'plan', gate: GATE, ...over }, options);
    await user.click(await screen.findByRole('button', { name: 'Decide' }));
    const dialog: Within = within(screen.getByRole('dialog'));
    const approve: RegExp = /^Approve (plan|and split)$/;
    await waitFor(() => expect(dialog.getByRole('button', { name: approve })).toBeEnabled());

    return { user, dialog };
  };

  const optionsIn = (dialog: Within): (string | null | undefined)[] =>
    dialog.getAllByRole('radio').map(({ firstChild }) => firstChild?.textContent);

  it('lists the tasks in order, and offers to split first', async () => {
    const { dialog }: Opened = await openDialog();
    const list: Within = within(dialog.getByRole('list', { name: 'Tasks' }));
    expect(list.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual([
      '1apiStore the retriesstarts now',
      '2webShow the retrieswaits for 1',
      '3api, webTurn it on for everyonestart by hand',
    ]);

    expect(optionsIn(dialog)).toEqual([SPLIT, AS_ONE, 'Request changes', 'Reject']);
    expect(dialog.getByRole('radio', { name: /^Approve and split/ })).toBeChecked();
  });

  it.each([
    { label: SPLIT, split: true, said: 'plan approved and split into tasks' },
    { label: AS_ONE, split: false, said: 'plan approved, to build as one' },
  ])('sends $label, by keyboard alone', async ({ label, split, said }) => {
    const { user, dialog }: Opened = await openDialog();
    act(() => dialog.getByRole('radio', { name: new RegExp(`^${label}`) }).focus());
    await user.keyboard(' ');
    act(() => dialog.getByRole('button', { name: label }).focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(toastText()).toBe(`GM-007: ${said}.`));
    expect(writes()).toEqual([{ url: URL, method: 'PATCH', body: { status: 'approved', split } }]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    { pick: 'Request changes', body: { status: 'changes_requested', comment: 'Shorter' } },
    { pick: 'Reject', body: { status: 'rejected', comment: 'Shorter' } },
  ])('sends no split with $pick', async ({ pick, body }) => {
    const { user, dialog }: Opened = await openDialog();
    await user.click(dialog.getByRole('radio', { name: new RegExp(`^${pick}`) }));
    await user.type(dialog.getByRole('textbox'), 'Shorter');
    await user.click(dialog.getByRole('button', { name: pick }));
    await waitFor(() => expect(writes()).toEqual([{ url: URL, method: 'PATCH', body }]));
  });

  it('asks twice with comments unsent, and one approval never confirms the other', async () => {
    const { user, dialog }: Opened = await openDialog(undefined, { comments: [planComment()] });
    await user.click(dialog.getByRole('button', { name: SPLIT }));
    expect(dialog.getByRole('button', { name: 'Yes, split' })).toBeEnabled();
    await user.click(dialog.getByRole('radio', { name: /^Build as one/ }));
    await user.click(dialog.getByRole('button', { name: AS_ONE }));
    expect(writes()).toEqual([]);
    fireEvent.click(dialog.getByRole('button', { name: 'Yes, build as one' }), { detail: 2 });
    expect(writes()).toEqual([]);
    await user.click(dialog.getByRole('button', { name: 'Yes, build as one' }));
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: URL, method: 'PATCH', body: { status: 'approved', split: false } },
      ]),
    );
  });

  it.each([
    { status: 400, description: 'split is required' },
    { status: 409, description: 'Gate g1 was already decided' },
  ])('stays open with the reason of a $status, to be sent again', async (refusal) => {
    const { user, dialog }: Opened = await openDialog(undefined, { refusal });
    await user.click(dialog.getByRole('button', { name: SPLIT }));
    await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent(refusal.description));
    expect(toastText()).toBe('');
    expect(dialog.getByRole('button', { name: SPLIT })).toBeEnabled();
  });

  it('does not say it was split when forge gives no answer', async () => {
    const { user, dialog }: Opened = await openDialog();
    const rest: typeof fetch = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((url, init) =>
      init?.method ? Promise.reject(new DOMException('Too late', 'TimeoutError')) : rest(url, init),
    );

    await user.click(dialog.getByRole('button', { name: SPLIT }));
    await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent(LATE));
    expect(toastText()).toBe('');
  });

  it.each<{ name: string; over: Partial<Ticket> }>([
    { name: 'from an older forge', over: {} },
    { name: 'with an empty list', over: { proposed_parts: [] } },
  ])('is as before on a plan without tasks, $name', async ({ over }) => {
    const { user, dialog }: Opened = await openDialog(over);
    expect(optionsIn(dialog)).toEqual(['Approve plan', 'Request changes', 'Reject']);
    expect(dialog.queryByRole('list', { name: 'Tasks' })).toBeNull();
    await user.click(dialog.getByRole('button', { name: 'Approve plan' }));
    await waitFor(() => expect(toastText()).toBe('GM-007: plan approved.'));
    expect(writes()).toEqual([{ url: URL, method: 'PATCH', body: { status: 'approved' } }]);
  });
});

it('lists what the runs of the ticket made, and shows one when clicked', async () => {
  const user = userEvent.setup();
  const at = TICKET.created;
  const plan = {
    id: 'a1',
    type: 'plan' as const,
    name: 'The plan',
    user_id: '*',
    created: at,
    modified: at,
  };
  renderTicket({ artifacts: [plan] });
  const made = within(await screen.findByRole('region', { name: 'Artifacts' }));
  await user.click(made.getByRole('button', { name: 'The plan' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'The plan' }));
  expect(await dialog.findByText('limit')).toBeInTheDocument();
  expect(dialog.getByRole('link', { name: 'Open in Artifacts' })).toHaveAttribute(
    'href',
    '/artifacts?id=a1',
  );
  await user.click(dialog.getByRole('button', { name: 'Close' }));
  await user.click(screen.getByRole('button', { name: 'Open plan' }));
  expect(await screen.findByRole('dialog', { name: 'The plan' })).toBeInTheDocument();
});

describe('the plans of a ticket', () => {
  const day = (d: number): string => `2026-12-0${d}T10:15:00.000Z`;
  const plan = (d: number, over: Partial<ArtifactSummary> = {}): ArtifactSummary => ({
    id: `plan-${d}`,
    type: 'plan',
    name: `Limit the API, written on day ${d}`,
    user_id: '*',
    created: day(d),
    modified: day(d),
    ...over,
  });

  const gate = (d: number, status: Gate['status']): Gate => ({
    id: `gate-${d}`,
    kind: 'plan_approval',
    status,
    created: day(d),
  });

  const PLANS: ArtifactSummary[] = [plan(1), plan(2), plan(3)];
  const GATES: Gate[] = [gate(1, 'changes_requested'), gate(2, 'rejected'), gate(3, 'approved')];
  const made = async () => within(await screen.findByRole('region', { name: 'Artifacts' }));
  const shownIn = (place: Within): (string | null)[] =>
    place
      .getAllByRole('listitem')
      .filter((row) => !row.closest('details:not([open])'))
      .map(({ textContent }) => textContent);

  it('show the newest with its decision, and the older ones on a click', async () => {
    const user = userEvent.setup();
    renderTicket({ artifacts: PLANS, gates: GATES });
    const list = await made();
    expect(list.getByRole('heading')).toHaveTextContent('artifacts · 3');
    expect(list.getByText('Plan v3')).toBeVisible();
    expect(list.getByText('approved')).toBeVisible();
    expect(list.getByText('Plan v1')).not.toBeVisible();
    const fold = list.getByText('2 older plans');
    // NOTE: jsdom opens no disclosure by key; a browser does for a summary in a details.
    expect(fold.matches('details > summary')).toBe(true);
    await user.click(fold);
    expect(list.getByText('Plan v1')).toBeVisible();
    expect(shownIn(list)).toEqual([
      'Plan v3approved',
      'Plan v2rejected',
      'Plan v1changes requested',
    ]);
  });

  it('open under their full name, each with its own content', async () => {
    const user = userEvent.setup();
    renderTicket({ artifacts: PLANS, gates: GATES });
    const list = await made();
    await user.click(list.getByText('2 older plans'));
    const second = list.getByRole('button', { name: 'Plan v2' });
    expect(second).toHaveAttribute('title', PLANS[1]!.name);
    await user.click(second);
    expect(await screen.findByRole('dialog', { name: PLANS[1]!.name })).toBeInTheDocument();
    const read = vi.mocked(fetch).mock.calls.map(([url]) => url);
    expect(read).toContain('/api/v1/artifacts/plan-2');
    expect(read).not.toContain('/api/v1/artifacts/plan-3');
  });

  it('fold again when a newer one arrives', async () => {
    const user = userEvent.setup();
    const client = renderTicket({ artifacts: PLANS, gates: GATES });
    const list = await made();
    await user.click(list.getByText('2 older plans'));
    act(() => {
      client.setQueryData<Ticket>(
        ['tickets', 't1'],
        (now) => now && { ...now, artifacts: [...PLANS, plan(4)] },
      );
    });

    expect(await list.findByText('3 older plans')).toBeInTheDocument();
    expect(shownIn(list)).toEqual(['Plan v4']);
  });

  it('close an open one when a newer one arrives, and never show that in its place', async () => {
    const user = userEvent.setup();
    const client = renderTicket({ artifacts: PLANS, gates: GATES });
    const list = await made();
    await user.click(list.getByRole('button', { name: 'Plan v3' }));
    expect(await screen.findByRole('dialog', { name: PLANS[2]!.name })).toBeInTheDocument();
    act(() => {
      client.setQueryData<Ticket>(
        ['tickets', 't1'],
        (now) => now && { ...now, artifacts: [...PLANS, plan(4)] },
      );
    });

    expect(await list.findByText('Plan v4')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    const read = vi.mocked(fetch).mock.calls.map(([url]) => url);
    expect(read).not.toContain('/api/v1/artifacts/plan-4');
  });

  it('keep the name of a single one, and fold nothing', async () => {
    renderTicket({ artifacts: [plan(1)], gates: [] });
    const list = await made();
    expect(shownIn(list)).toEqual([plan(1).name]);
    expect(list.queryByText(/older plan/)).toBeNull();
  });

  it('leave what a person attached and other artifacts by name, outside the fold', async () => {
    const byPerson = plan(3, { name: 'My own plan', user_id: 'maya' });
    const design = plan(4, { name: 'The design', type: 'design' });
    renderTicket({ artifacts: [plan(1), byPerson, design, plan(2)], gates: [] });
    const list = await made();
    expect(list.getByText('1 older plan')).toBeVisible();
    expect(shownIn(list)).toEqual(['Plan v2', 'My own plan', 'The design']);
  });

  describe('at a gate', () => {
    const decideOn = async (kind: GateKind, artifacts: ArtifactSummary[]) => {
      const user = userEvent.setup();
      const open: Gate = { ...gate(3, 'open'), kind };
      renderTicket({ artifacts, gate: open, gates: [...GATES.slice(0, 2), open] });
      await user.click(await screen.findByRole('button', { name: 'Decide' }));

      const dialog: HTMLElement = screen.getByRole('dialog');
      const scope: Within = within(dialog);

      return scope;
    };

    it('say that the decision is about the newest', async () => {
      const dialog = await decideOn('plan_approval', PLANS);
      expect(dialog.getByText('Your decision is about Plan v3, the newest.')).toBeVisible();
      expect(shownIn(dialog)).toEqual(['Plan v3needs a person']);
      expect(dialog.getByText('2 older plans')).toBeVisible();
      expect(dialog.getByText('Plan v1')).not.toBeVisible();
    });

    it.each([
      {
        name: 'one a person attached after several',
        artifacts: [...PLANS, plan(4, { name: 'My own plan', user_id: 'maya' })],
        says: 'Your decision is about My own plan, the plan attached last.',
      },
      {
        name: 'one a person attached after a single one',
        artifacts: [plan(3), plan(4, { name: 'My own plan', user_id: 'maya' })],
        says: 'Your decision is about My own plan, the plan attached last.',
      },
      {
        name: 'an older one that was attached again',
        artifacts: [plan(2), plan(3), plan(1)],
        says: 'Your decision is about Plan v1, the plan attached last.',
      },
      {
        name: 'the newest when a person attached one before it',
        artifacts: [plan(1), plan(2, { name: 'My own plan', user_id: 'maya' }), plan(3)],
        says: 'Your decision is about Plan v2, the newest.',
      },
      {
        name: 'the newest when a design was attached after it',
        artifacts: [...PLANS, plan(4, { name: 'The design', type: 'design' })],
        says: 'Your decision is about Plan v3, the newest.',
      },
    ])('name the plan forge builds: $name', async ({ artifacts, says }) => {
      const dialog = await decideOn('plan_approval', artifacts);
      const sentence: HTMLElement = dialog.getByText(/Your decision is about/);
      expect(sentence).toHaveTextContent(says);
      expect(sentence).toBeVisible();
    });

    it('list what a person attached after them, and no design', async () => {
      const byPerson = plan(3, { id: 'own', name: 'My own plan', user_id: 'maya' });
      const design = plan(3, { id: 'design', name: 'The design', type: 'design' });
      const dialog = await decideOn('plan_approval', [byPerson, design, plan(3)]);
      expect(shownIn(dialog)).toEqual([`${plan(3).name}needs a person`, 'My own plan']);
      expect(dialog.queryByText(/Your decision is about/)).toBeNull();
      expect(dialog.queryByText(/older plan/)).toBeNull();
    });

    it('are only linked to when the ticket has none', async () => {
      const dialog = await decideOn('plan_approval', []);
      expect(dialog.getByRole('link', { name: 'Read the plan on the ticket' })).toBeVisible();
    });

    it.each([{ kind: 'budget' as const }, { kind: 'code_review' as const }])(
      'are not in a $kind decision',
      async ({ kind }) => {
        const dialog = await decideOn(kind, PLANS);
        expect(dialog.queryByText(/Plan v/)).toBeNull();
        expect(dialog.queryByText(/older plan/)).toBeNull();
      },
    );
  });
});

describe('screenshots', () => {
  const at = TICKET.created;
  const plan = {
    id: 'a1',
    type: 'plan' as const,
    name: 'The plan',
    user_id: '*',
    created: at,
    modified: at,
  };
  const pair = [screenshot('before', { id: 'i1' }), screenshot('after', { id: 'i2' })];
  const gate = (kind: GateKind) => ({ id: 'g1', kind, created: at });

  it('are apart from the other artifacts, in pairs', async () => {
    renderTicket({ artifacts: [plan, ...pair] });
    const shots = within(await screen.findByRole('region', { name: 'Screenshots' }));
    expect(shots.getByRole('figure')).toHaveTextContent('Board, desktop');
    expect(await shots.findByRole('img', { name: 'Board, desktop, before' })).toBeInTheDocument();
    expect(await shots.findByRole('img', { name: 'Board, desktop, after' })).toBeInTheDocument();
    const made = within(screen.getByRole('region', { name: 'Artifacts' }));
    expect(made.getByRole('heading')).toHaveTextContent('artifacts · 1');
    expect(made.getAllByRole('listitem')).toHaveLength(1);
  });

  it('are apart by build, on the page and in the code review', async () => {
    const user = userEvent.setup();
    const [planRun, first, second] = TICKET.runs as [RunSummary, RunSummary, RunSummary];
    renderTicket({
      station: 'review',
      gate: gate('code_review'),
      runs: [planRun, first, { ...second, created: '2026-12-08T10:00:00.000Z' }],
      artifacts: [
        screenshot('after', { id: 'i1', created: '2026-12-08T09:30:00.000Z' }),
        screenshot('after', { id: 'i2', created: '2026-12-08T10:15:00.000Z' }),
      ],
    });
    const isByBuild = (place: Within) => {
      const shots = within(place.getByRole('region', { name: 'Screenshots' }));
      expect(shots.getByRole('region', { name: 'Build #2' })).toBeInTheDocument();
      expect(shots.getByText('Earlier builds')).toBeInTheDocument();
      expect(shots.queryByRole('region', { name: 'Build #1' })).toBeNull();
    };
    await screen.findByRole('region', { name: 'Screenshots' });
    isByBuild(screen);
    await user.click(screen.getByRole('button', { name: 'Decide' }));
    isByBuild(within(screen.getByRole('dialog', { name: 'Code review · GM-007' })));
  });

  it('leave no Artifacts panel when there is nothing else in it', async () => {
    renderTicket({ artifacts: pair });
    await screen.findByRole('region', { name: 'Screenshots' });
    expect(screen.queryByRole('region', { name: 'Artifacts' })).toBeNull();
  });

  it('have no place on a ticket without images, nor in its review', async () => {
    const user = userEvent.setup();
    renderTicket({ station: 'review', artifacts: [plan], gate: gate('code_review') });
    await screen.findByRole('region', { name: 'Artifacts' });
    await user.click(screen.getByRole('button', { name: 'Decide' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Screenshots' })).toBeNull();
  });

  it.each([{ kind: 'plan_approval' as const }, { kind: 'budget' as const }])(
    'are not in a $kind decision',
    async ({ kind }) => {
      const user = userEvent.setup();
      renderTicket({ artifacts: pair, gate: gate(kind) });
      await user.click(await screen.findByRole('button', { name: 'Decide' }));
      const dialog = within(screen.getByRole('dialog'));
      expect(dialog.queryByRole('region', { name: 'Screenshots' })).toBeNull();
    },
  );

  it('enlarge from the code review, which stays open with its comment when one closes', async () => {
    const user = userEvent.setup();
    renderTicket({ station: 'review', artifacts: pair, gate: gate('code_review') });
    await user.click(await screen.findByRole('button', { name: 'Decide' }));
    const name = 'Code review · GM-007';
    const review = within(screen.getByRole('dialog', { name }));
    await user.type(review.getByRole('textbox'), 'Looks right');
    await user.click(await review.findByRole('button', { name: 'Board, desktop, after' }));
    const image = screen.getByRole('dialog', { name: 'Board, desktop, after' });

    // As the browser closes it on Escape.
    act(() => (image as HTMLDialogElement).close());
    expect(screen.queryByRole('dialog', { name: 'Board, desktop, after' })).toBeNull();
    expect(screen.getByRole('dialog', { name })).toBeInTheDocument();
    expect(review.getByRole('textbox')).toHaveValue('Looks right');
    expect(writes()).toEqual([]);
  });
});

it('links only the web pages of the pull requests under review', async () => {
  const user = userEvent.setup();
  renderTicket({
    station: 'review',
    gate: { id: 'g1', kind: 'code_review', created: '2026-12-08T10:15:00.000Z' },
    pull_requests: [
      { repository: 'example/api', number: 7, url: 'https://github.com/example/api/pull/7' },
      { repository: 'example/web', number: 9, url: 'ftp://example.com/9' },
    ],
  });

  await user.click(await screen.findByRole('button', { name: 'Decide' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText('example/web#9')).toBeInTheDocument();
  expect(dialog.getAllByRole('link')).toEqual([
    dialog.getByRole('link', { name: 'example/api#7' }),
  ]);
});

it('says so when an approved review could not be merged', async () => {
  const user = userEvent.setup();
  const gate = { id: 'g1', kind: 'code_review', created: '2026-12-08T10:15:00.000Z' } as const;
  renderTicket(
    { station: 'review', gate },
    {
      after: {
        gate: { ...gate, id: 'g2' },
        pull_requests: [
          { repository: 'example/api', number: 4, url: '', merge_error: 'ci is failing' },
        ],
      },
    },
  );
  await user.click(await screen.findByRole('button', { name: 'Decide' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.click(dialog.getByRole('radio', { name: /Approve/ }));
  await user.click(dialog.getByRole('button', { name: /Approve/ }));
  await waitFor(() =>
    expect(toastText()).toBe('GM-007 was approved, but its merge failed: ci is failing'),
  );
});

it('folds a long description and the tail of a long list', async () => {
  const user = userEvent.setup();
  renderTicket();
  const more = await screen.findByRole('button', { name: 'Show more' });
  expect(more).toHaveAttribute('aria-expanded', 'false');
  await user.click(more);
  expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );

  const dod = within(screen.getByRole('region', { name: 'Done when' }));
  expect(dod.getByText('2 more')).toBeInTheDocument();
  expect(dod.getByText('six').closest('details')).not.toHaveAttribute('open');
});

it.each([
  { station: 'plan', status: 'in_progress', text: 'The plan picks them.' },
  { station: 'plan', status: 'cancelled', text: 'None.' },
  { station: 'plan', status: 'failed', text: 'None.' },
  { station: 'build', status: 'in_progress', text: 'None.' },
] as const)(
  'says "$text" for no repositories at $station, $status',
  async ({ station, status, text }) => {
    renderTicket({ station, status, repositories: [] });
    const panel = within(await screen.findByRole('region', { name: 'Repositories' }));

    expect(panel.getByText(text)).toBeInTheDocument();
  },
);

it.each([
  {
    level: 'R0',
    name: 'Plan approval: not needed',
    says: /risk is R0, so it needs no plan approval\. Forge starts the build by itself/,
  },
  {
    level: 'R1',
    name: 'Plan approval: not needed',
    says: /risk is R1, so it needs no plan approval/,
  },
  {
    level: 'R0',
    name: 'Code review: still ahead',
    says: /needs no code review\. Forge merges by itself once Review approves/,
  },
  {
    level: 'R2',
    name: 'Code review: still ahead',
    says: /risk is R2, so a person approves here before forge merges/,
  },
] as const)('opens a gate nobody decided and says why: $name, $level', async (scenario) => {
  const { level, name, says } = scenario;
  const user = userEvent.setup();
  renderTicket({ risk: { level }, status: 'in_progress', gates: [] });
  const gate = await screen.findByRole('button', { name });
  await user.click(gate);
  expect(gate).toHaveAttribute('aria-pressed', 'true');
  const detail = screen.getByRole('region', { name: name.split(':')[0] });
  expect(detail).toHaveTextContent(says);
});

it('goes from a gate that is still ahead back to the run before it, not to the start', async () => {
  const user = userEvent.setup();
  renderTicket({ risk: { level: 'R2' }, status: 'in_progress', gates: [] });
  await user.click(await screen.findByRole('button', { name: 'Code review: still ahead' }));
  await user.keyboard('{ArrowRight}');
  expect(screen.getByRole('region', { name: 'Code review' })).toBeInTheDocument();
  await user.keyboard('{ArrowLeft}');
  expect(screen.getByRole('region', { name: /^Build/ })).toBeInTheDocument();
});

it('asks twice before deleting', async () => {
  const user = userEvent.setup();
  renderTicket();
  await user.click(await screen.findByLabelText('Ticket actions'));
  await user.click(screen.getByRole('button', { name: 'Delete ticket' }));
  expect(screen.getByRole('button', { name: 'Click again to delete' })).toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ method: 'DELETE' }),
  );
});

describe('the links of a ticket', () => {
  it('shows both lists with links and statuses, done ones too', async () => {
    const done: LinkedTicket = linkedTicket({ status: 'done' });
    const cancelled: LinkedTicket = linkedTicket({ key: 'GM-8', status: 'cancelled' });
    const waiter: LinkedTicket = linkedTicket({ key: 'GM-11', title: 'Billing', status: 'ready' });
    renderTicket({ waits_for: [done, cancelled], waited_for_by: [waiter] });
    const waits: Within = within(await screen.findByRole('region', { name: 'Waits for' }));
    expect(waits.getByRole('heading')).toHaveTextContent('waits for · 2');
    expect(waits.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'GM-6 Audit logDone',
      'GM-8 Audit logCancelled',
    ]);

    expect(waits.getByRole('link', { name: 'GM-6 Audit log' })).toHaveAttribute(
      'href',
      `/tickets/${done.id}`,
    );

    const waited: Within = within(screen.getByRole('region', { name: 'Waited for by' }));
    expect(waited.getByRole('listitem')).toHaveTextContent('GM-11 BillingReady');
  });

  it.each([
    { name: 'a ticket without links', over: { waits_for: [], waited_for_by: [] } },
    { name: 'an older forge', over: {} },
  ])('shows no lists for $name', async ({ over }) => {
    renderTicket({ station: 'intake', status: 'ready', ...over });
    expect(await screen.findByRole('region', { name: 'Repositories' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /^Wait/ })).toBeNull();
    expect(screen.queryByText('Ready to start')).toBeNull();
    expect(screen.getByText('Ready')).toBeInTheDocument();
  });

  it('says a ticket is ready to start once all it waits for is done, and starts nothing', async () => {
    const waits_for: LinkedTicket[] = [linkedTicket({ status: 'done' })];
    renderTicket({ station: 'intake', status: 'ready', waits_for });
    expect(await screen.findByText('Ready to start')).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });
});

describe('an epic', () => {
  const TASK_ID: string = crypto.randomUUID();
  const PLAN: ArtifactSummary = {
    id: crypto.randomUUID(),
    type: 'plan',
    name: 'Plan for GM-6',
    user_id: '*',
    created: TICKET.created,
    modified: TICKET.modified,
  };
  const waiting: Partial<TicketPart> = { station: 'intake', status: 'ready' };
  const PARTS: TicketPart[] = [
    ticketPart({ number: 4, key: 'GM-64', title: 'Tell people', ...waiting, waits_for: [1, 2, 3] }),
    ticketPart({ id: TASK_ID, title: 'Read the export', station: 'deploy', status: 'done' }),
    ticketPart({ number: 2, key: 'GM-62', title: 'Map the fields' }),
    ticketPart({
      number: 3,
      key: 'GM-63',
      title: 'Show it',
      needs_person: true,
      status: 'waiting',
    }),
    ticketPart({ number: 5, key: 'GM-65', title: 'Turn it on', ...waiting, start_by_hand: true }),
    ticketPart({ number: 6, key: 'GM-66', title: 'Clean up', ...waiting, waits_for: [1] }),
    ticketPart({ number: 7, key: 'GM-67', title: 'Old way', status: 'cancelled' }),
    ticketPart({ number: 8, key: 'GM-68', title: 'New way', ...waiting, waits_for: [1, 7] }),
  ];
  const EPIC: Partial<Ticket> = {
    ...epicTicket({}, { needs_person: 2, running: 2 }),
    id: 't1',
    dod: ['The import runs'],
    runs: [TICKET.runs[0]!],
    parts: PARTS,
    artifacts: [PLAN],
  };
  const region = async (name: string): Promise<Within> =>
    within(await screen.findByRole('region', { name }));

  it('lists its tasks in order, and no run flow', async () => {
    renderTicket(EPIC);
    const tasks: Within = await region('Tasks');
    const rows: (string | null)[][] = tasks
      .getAllByRole('listitem')
      .map((row) => [...row.children].map(({ textContent }) => textContent));
    expect(rows).toEqual([
      ['1', 'api', 'GM-61 Read the export', 'Done'],
      ['2', 'api', 'GM-62 Map the fields', 'Building…'],
      ['3', 'api', 'GM-63 Show it', 'Needs a person'],
      ['4', 'api', 'GM-64 Tell people', 'Not started, waits for 2 and 3'],
      ['5', 'api', 'GM-65 Turn it on', 'Not started, start by hand'],
      ['6', 'api', 'GM-66 Clean up', 'Not started'],
      ['7', 'api', 'GM-67 Old way', 'Cancelled'],
      // NOTE: forge starts a task only when those it waits for are done, and a cancelled one never is.
      ['8', 'api', 'GM-68 New way', 'Not started, waits for 7'],
    ]);
    expect(tasks.getByRole('link', { name: 'GM-61 Read the export' })).toHaveAttribute(
      'href',
      `/tickets/${TASK_ID}`,
    );
    expect(screen.queryByRole('region', { name: 'Pipeline' })).not.toBeInTheDocument();
    expect(screen.queryByText('Planning…')).not.toBeInTheDocument();
  });

  it('says how far it is, what it cost, and opens its plan', async () => {
    const user: UserEvent = userEvent.setup();
    renderTicket({ ...EPIC, parts_paused: true });
    expect(await screen.findByText('1 of 4 tasks done')).toBeInTheDocument();
    expect(screen.getByText('2 need a person')).toBeInTheDocument();
    expect(screen.getByText('Paused')).toBeInTheDocument();
    expect(screen.getByText('with its plan').parentElement).toHaveTextContent(
      '$12.50 with its plan',
    );
    await user.click(screen.getByRole('button', { name: 'Open plan' }));
    expect(screen.getByRole('dialog', { name: PLAN.name })).toBeInTheDocument();
  });

  it('has Done when from its plan', async () => {
    renderTicket(EPIC, { content: '# Import\n\n## Done when\n\n- Links are kept\n\n## Steps' });
    const done: Within = await region('Done when');
    expect(done.getByText('Reading the plan…')).toBeInTheDocument();
    expect(await done.findByText('Links are kept')).toBeInTheDocument();
    expect(done.queryByText('The import runs')).not.toBeInTheDocument();
  });

  it.each<{ what: string; over: Partial<Ticket> }>([
    { what: 'its plan has none', over: {} },
    { what: 'it has no plan', over: { artifacts: [] } },
  ])('has Done when from the ticket when $what', async ({ over }) => {
    renderTicket({ ...EPIC, ...over });
    const done: Within = await region('Done when');
    expect(await done.findByText('The import runs')).toBeInTheDocument();
    expect(done.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('has Done when from the ticket when its plan cannot be read, and says why', async () => {
    const user: UserEvent = userEvent.setup();
    renderTicket(EPIC, { content: 404 });
    const done: Within = await region('Done when');
    expect(await done.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent(
      'Forge is down',
    );
    expect(done.getByText('The import runs')).toBeInTheDocument();
    const reads = (): number =>
      vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith(`/artifacts/${PLAN.id}`))
        .length;

    const before: number = reads();
    const answer: typeof fetch = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((url, init) =>
      String(url).endsWith(`/artifacts/${PLAN.id}`)
        ? new Promise(() => undefined)
        : answer(url, init),
    );

    await user.click(done.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
    expect(done.getByRole('alert')).toHaveTextContent('Forge is down');
    expect(done.getByText('The import runs')).toBeInTheDocument();
  });

  describe('paused and resumed', () => {
    const press = async (name: string): Promise<HTMLElement> => {
      const button: HTMLElement = await screen.findByRole('button', { name });
      await userEvent.setup().click(button);

      return button;
    };

    it.each<{ name: string; running: number; paused: boolean; next: string; says: string }>([
      {
        name: 'Pause',
        running: 2,
        paused: false,
        next: 'Resume',
        says: 'GM-6 paused. Its 2 running tasks go on.',
      },
      {
        name: 'Pause',
        running: 1,
        paused: false,
        next: 'Resume',
        says: 'GM-6 paused. Its 1 running task goes on.',
      },
      { name: 'Pause', running: 0, paused: false, next: 'Resume', says: 'GM-6 paused.' },
      { name: 'Resume', running: 2, paused: true, next: 'Pause', says: 'GM-6 resumed.' },
    ])('says "$says"', async ({ name, running, paused, next, says }) => {
      const { parts_progress } = epicTicket({}, { running });
      renderTicket(
        { ...EPIC, parts_progress, parts_paused: paused },
        { after: { parts_paused: !paused } },
      );
      await press(name);
      expect(await screen.findByRole('button', { name: next })).toBeEnabled();
      expect(toastText()).toBe(says);
      expect(writes()).toEqual([
        { url: '/api/v1/tickets/t1', method: 'PATCH', body: { parts_paused: !paused } },
      ]);
    });

    it('sends a second press nowhere while the first is on its way', async () => {
      renderTicket(EPIC);
      const answer: typeof fetch = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation((url, init) =>
        init?.method ? new Promise<Response>(() => undefined) : answer(url, init),
      );

      const button: HTMLElement = await press('Pause');
      expect(button).toBeDisabled();
      fireEvent.click(button);
      expect(writes()).toHaveLength(1);
    });

    it('shows it in the list at once, whatever a poll says, until forge refuses', async () => {
      const qc: QueryClient = renderTicket(EPIC);
      const button: HTMLElement = await screen.findByRole('button', { name: 'Pause' });
      const listed: TicketSummary = { ...TICKET, ...EPIC, parts_paused: false };
      const isPaused = (): boolean | undefined =>
        qc.getQueryData<TicketSummary[]>(['tickets'])?.[0]?.parts_paused;

      qc.setQueryData(['tickets'], [listed]);
      let land: (list: TicketSummary[]) => void = () => undefined;
      const polled: Promise<unknown> = qc
        .fetchQuery({
          queryKey: ['tickets'],
          queryFn: () => new Promise<TicketSummary[]>((resolve) => (land = resolve)),
          staleTime: 0,
        })
        .catch(() => undefined);

      let reply: (response: Response) => void = () => undefined;
      const sent: Promise<Response> = new Promise((resolve) => (reply = resolve));
      const answer: typeof fetch = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation((url, init) => (init?.method ? sent : answer(url, init)));

      fireEvent.click(button);
      await waitFor(() => expect(isPaused()).toBe(true));
      land([listed]);
      await act(() => polled);
      expect(isPaused()).toBe(true);
      const body: string = JSON.stringify({ description: 'Forge is busy' });
      reply(new Response(body, { status: 409 }));
      await waitFor(() => expect(isPaused()).toBe(false));
      expect(toastText()).toBe('Forge is busy');
    });

    it("says forge's reason when it refuses", async () => {
      const description: string = "Ticket 't1' has no parts; only an epic can be paused";
      renderTicket(EPIC, { refusal: { status: 409, description } });
      const button: HTMLElement = await press('Pause');
      await waitFor(() =>
        expect(toastText()).toBe('GM-6 has no tasks; only an epic can be paused'),
      );
      await waitFor(() => expect(button).toBeEnabled());
      expect(button).toHaveTextContent('Pause');
    });

    it.each<{ what: string; over: Partial<Ticket>; role: Role }>([
      { what: 'to a viewer', over: {}, role: 'viewer' },
      { what: 'on a done epic', over: { status: 'done' }, role: 'admin' },
      { what: 'on a cancelled epic', over: { status: 'cancelled' }, role: 'admin' },
    ])('is not offered $what', async ({ over, role }) => {
      renderTicket({ ...EPIC, ...over }, { role });
      await region('Tasks');
      expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
    });
  });

  describe('cancelled', () => {
    const ask = async (
      running: number,
      parts_paused: boolean = false,
      options: Parameters<typeof renderTicket>[1] = {},
    ): Promise<{ user: UserEvent; dialog: Within }> => {
      const user: UserEvent = userEvent.setup();
      const { parts_progress } = epicTicket({}, { running });
      renderTicket({ ...EPIC, parts_progress, parts_paused }, options);
      await user.click(await screen.findByLabelText('Ticket actions'));
      await user.click(screen.getByRole('button', { name: 'Cancel ticket' }));
      const dialog: Within = within(screen.getByRole('dialog', { name: 'Cancel GM-6?' }));

      return { user, dialog };
    };

    it('says how many tasks go on, and can be paused instead', async () => {
      const { user, dialog } = await ask(2);
      expect(dialog.getByText(/^2 of its tasks are running\./)).toHaveTextContent(
        '2 of its tasks are running. They go on and cost money until you cancel each of them.',
      );
      expect(
        dialog.getByText('No other task starts, and a cancelled epic cannot be started again.'),
      ).toBeInTheDocument();
      await user.click(dialog.getByRole('button', { name: 'Pause instead' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(writes().map(({ body }) => body)).toEqual([{ parts_paused: true }]);
      expect(toastText()).toBe('GM-6 paused. Its 2 running tasks go on.');
    });

    it("closes with forge's reason when the pause is refused", async () => {
      const refusal: Refusal = { status: 409, description: 'Forge is busy' };
      const { user, dialog } = await ask(2, false, { refusal });
      await user.click(dialog.getByRole('button', { name: 'Pause instead' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(writes().map(({ body }) => body)).toEqual([{ parts_paused: true }]);
      expect(toastText()).toBe('Forge is busy');
    });

    it.each<{ what: string; running: number; paused: boolean; texts: string[] }>([
      { what: 'none runs', running: 0, paused: false, texts: [] },
      {
        what: 'it is paused already',
        running: 1,
        paused: true,
        texts: [
          '1 of its tasks is running. It goes on and costs money until you cancel it.',
          'It is paused already.',
        ],
      },
    ])('offers no pause when $what, and sends the cancel', async ({ running, paused, texts }) => {
      const { user, dialog } = await ask(running, paused);
      for (const text of texts) expect(dialog.getByText(text)).toBeInTheDocument();
      expect(dialog.queryAllByText(/running|paused/)).toHaveLength(texts.length);
      expect(dialog.queryByRole('button', { name: 'Pause instead' })).not.toBeInTheDocument();
      expect(dialog.getByRole('button', { name: 'Keep epic' })).toBeInTheDocument();
      await user.click(dialog.getByRole('button', { name: 'Cancel epic' }));
      await waitFor(() => expect(toastText()).toBe('GM-6 cancelled.'));
      expect(writes().map(({ body }) => body)).toEqual([{ status: 'cancelled' }]);
    });
  });

  it('is named on the page of its task, with the way there', async () => {
    const epic: TicketSummary = epicTicket();
    const task: Partial<Ticket> = { ...taskOf(epic, 3), id: 't1' };
    renderTicket({ ...task, station: 'intake', status: 'ready', repositories: [], runs: [] });
    const link: HTMLElement = await screen.findByRole('link', { name: 'GM-6: Import from Jira' });
    expect(link).toHaveAttribute('href', `/tickets/${epic.id}`);
    expect(link.parentElement).toHaveTextContent('Task 3 of 4 of GM-6: Import from Jira');
    expect((await region('Repositories')).getByText('None.')).toBeInTheDocument();
  });
});

describe('the ••• menu', () => {
  const openMenu = async (user: ReturnType<typeof userEvent.setup>) =>
    user.click(await screen.findByLabelText('Ticket actions'));
  const GATE = { id: 'g1', kind: 'plan_approval' as const, created: TICKET.created };

  it('says what a cancel does, and sends it only after the confirm', async () => {
    const user = userEvent.setup();
    renderTicket();
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Cancel ticket' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Cancel GM-007?' }));
    expect(dialog.getByText('ends the open run as failed,')).toBeInTheDocument();
    expect(dialog.getByText('rejects the open gate in your name,')).toBeInTheDocument();
    expect(dialog.getByText('closes the pull requests that are not merged.')).toBeInTheDocument();
    expect(writes()).toEqual([]);

    await user.click(dialog.getByRole('button', { name: 'Cancel ticket' }));
    expect(writes()).toEqual([
      { url: '/api/v1/tickets/t1', method: 'PATCH', body: { status: 'cancelled' } },
    ]);
  });

  it('keeps the ticket when the confirm is declined', async () => {
    const user = userEvent.setup();
    renderTicket();
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Cancel ticket' }));
    await user.click(screen.getByRole('button', { name: 'Keep ticket' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it.each([{ status: 'done' }, { status: 'cancelled' }] as const)(
    'offers no edit and no cancel on a $status ticket',
    async ({ status }) => {
      const user = userEvent.setup();
      renderTicket({ status });
      await openMenu(user);
      expect(screen.getByRole('button', { name: 'Delete ticket' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Cancel ticket' })).not.toBeInTheDocument();
    },
  );

  it('moves a ticket by its real action, and says it moved once it got there', async () => {
    const user = userEvent.setup();
    renderTicket(
      { station: 'plan', gate: GATE },
      { after: { station: 'build', status: 'in_progress', gate: undefined } },
    );
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Move to Build' }));
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: '/api/v1/gates/g1', method: 'PATCH', body: { status: 'approved' } },
      ]),
    );
    await waitFor(() => expect(toastText()).toBe('GM-007 moved to Build.'));
  });

  it('asks in the menu before Move to Build leaves comments unsent, and approves nothing on Not yet', async () => {
    const user = userEvent.setup();
    renderTicket({ station: 'plan', gate: GATE }, { comments: [planComment(), planComment()] });
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Move to Build' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /^2 comments on this plan aren’t sent/,
    );

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move to Build' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Not yet' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Not yet' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(writes()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Move to Build' }));
    const approve: HTMLElement = await screen.findByRole('button', { name: 'Yes, approve' });
    fireEvent.click(approve, { detail: 2 });
    expect(writes()).toEqual([]);
    await user.click(approve);
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: '/api/v1/gates/g1', method: 'PATCH', body: { status: 'approved' } },
      ]),
    );

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Edit')).not.toBeVisible();
  });

  it('drops the question when the menu closes', async () => {
    const user = userEvent.setup();
    renderTicket({ station: 'plan', gate: GATE }, { comments: [planComment()] });
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Move to Build' }));
    await screen.findByRole('alert');
    await openMenu(user);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    await openMenu(user);
    expect(screen.getByRole('button', { name: 'Move to Build' })).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it('drops the question when the page goes to another ticket', async () => {
    const user = userEvent.setup();
    const next: LinkedTicket = linkedTicket({ title: 'Audit log' });
    const waiting: Partial<Ticket> = { station: 'plan', gate: GATE, waits_for: [next] };
    renderTicket(waiting, { comments: [planComment()] });
    const rest: typeof fetch | undefined = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      String(url).endsWith(`/tickets/${next.id}`)
        ? Response.json({ ...TICKET, ...waiting, id: next.id, title: next.title, waits_for: [] })
        : rest!(url, init),
    );
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Move to Build' }));
    await screen.findByRole('alert');
    await user.click(screen.getByRole('link', { name: /Audit log/ }));
    expect(await screen.findByRole('heading', { name: /Audit log/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yes, approve' })).toBeNull();
    expect(writes()).toEqual([]);
  });

  it('still asks when the menu was closed while the comments were read', async () => {
    const user = userEvent.setup();
    let answer: (response: Response) => void = () => undefined;
    const GET = () => new Promise<Response>((resolve) => (answer = resolve));
    renderTicket({ station: 'plan', gate: GATE }, { refuse: { GET } });
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Move to Build' }));
    await openMenu(user);
    act(() => answer(Response.json({ metadata: { total: 1 }, data: [planComment()] })));
    expect(await screen.findByRole('button', { name: 'Yes, approve' })).toBeVisible();
    expect(writes()).toEqual([]);
  });

  it('asks before Move to Build when the comments cannot be read, and approves nothing', async () => {
    const user = userEvent.setup();
    renderTicket({ station: 'plan', gate: GATE }, { refuse: { GET: forgeIsDown } });
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Move to Build' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(UNSENT_UNREAD);
    expect(writes()).toEqual([]);
  });

  it('starts a backlog ticket with Move to Plan', async () => {
    const user = userEvent.setup();
    renderTicket(
      { station: 'intake', status: 'ready' },
      { after: { station: 'plan', status: 'in_progress' } },
    );
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Move to Plan' }));
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: '/api/v1/tickets/t1', method: 'PATCH', body: { status: 'in_progress' } },
      ]),
    );
    await waitFor(() => expect(toastText()).toBe('GM-007 moved to Plan.'));
  });

  it('asks before Move to Plan starts a ticket too early', async () => {
    const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
    renderTicket(
      { station: 'intake', status: 'ready' },
      { after: { station: 'plan', status: 'in_progress' } },
    );

    refuseEarlyStarts([linkedTicket()]);
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Move to Plan' }));
    await screen.findByRole('dialog', { name: 'GM-6 is not done yet. Start anyway?' });
    expect(toastText()).toBe('');

    await user.click(screen.getByRole('button', { name: 'Start anyway' }));
    await waitFor(() => expect(toastText()).toBe('GM-007 moved to Plan.'));
    expect(writes().map(({ body }) => body)).toEqual([
      { status: 'in_progress' },
      { status: 'in_progress', start_anyway: true },
    ]);
  });

  it('asks before Move to Done, which merges, and does not say moved while forge merges', async () => {
    const user = userEvent.setup();
    renderTicket(
      { station: 'review', gate: { ...GATE, kind: 'code_review' } },
      { after: { status: 'in_progress', gate: undefined } },
    );
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Move to Done' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Approve and merge GM-007?' }));
    expect(dialog.getByText(/Forge then merges its pull requests/)).toBeInTheDocument();
    expect(writes()).toEqual([]);

    await user.click(dialog.getByRole('button', { name: 'Approve and merge' }));
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: '/api/v1/gates/g1', method: 'PATCH', body: { status: 'approved' } },
      ]),
    );
    await waitFor(() => expect(toastText()).toBe('GM-007 is approved. Forge is still merging it.'));
  });

  it("says forge's reason when it refuses a cancel", async () => {
    const user = userEvent.setup();
    renderTicket(
      {},
      { refusal: { status: 409, description: "Ticket 't1' is merging; it cannot take cancelled" } },
    );
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Cancel ticket' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel ticket' }),
    );
    await waitFor(() => expect(toastText()).toBe('GM-007 is merging; it cannot be cancelled'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers no move where forge has no action', async () => {
    const user = userEvent.setup();
    renderTicket();
    await openMenu(user);
    expect(screen.queryByRole('button', { name: /Move to/ })).not.toBeInTheDocument();
  });

  it('offers no Move to Build for a plan with tasks', async () => {
    const user = userEvent.setup();
    renderTicket({ station: 'plan', gate: GATE, proposed_parts: proposedTasks() });
    await openMenu(user);
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Move to/ })).not.toBeInTheDocument();
  });

  it('asks for a reason before lowering the risk, and sends only what changed', async () => {
    const user = userEvent.setup();
    renderTicket({ risk: { level: 'R2', reason: 'touches billing' } });
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Edit GM-007' }));
    expect(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('Rate limit the API');

    await user.selectOptions(dialog.getByRole('combobox', { name: 'Risk' }), 'R1');
    await user.click(dialog.getByRole('button', { name: 'Save changes' }));
    expect(
      dialog.getByRole('textbox', { name: /Why this risk level/ }),
    ).toHaveAccessibleDescription('Lowering the risk from R2 to R1 needs a reason.');
    expect(writes()).toEqual([]);

    await user.type(dialog.getByRole('textbox', { name: /Why this risk level/ }), 'only docs');
    await user.click(dialog.getByRole('button', { name: 'Save changes' }));
    expect(writes()).toEqual([
      {
        url: '/api/v1/tickets/t1',
        method: 'PATCH',
        body: { risk: { level: 'R1', reason: 'only docs' } },
      },
    ]);
    await waitFor(() => expect(toastText()).toBe('GM-007 saved.'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('diffs an edit against the ticket as it was when the dialog opened, not as polled since', async () => {
    const user = userEvent.setup();
    const qc = renderTicket({ risk: { level: 'R1' } });
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Edit GM-007' }));
    // Forge changes the ticket while the dialog is open: a new title, and an agent raises the risk.
    act(() => {
      qc.setQueryData<Ticket>(['tickets', 't1'], (now) =>
        now ? { ...now, title: 'Renamed by someone else', risk: { level: 'R3' } } : now,
      );
    });
    expect(await screen.findByText('Renamed by someone else')).toBeInTheDocument();
    expect(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('Rate limit the API');

    await user.selectOptions(dialog.getByRole('combobox', { name: 'Priority' }), 'low');
    await user.click(dialog.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: '/api/v1/tickets/t1', method: 'PATCH', body: { priority: 'low' } },
      ]),
    );
  });

  it('lists the pull requests, with how the merge of each went', async () => {
    renderTicket({
      pull_requests: [
        {
          repository: 'example/api',
          number: 7,
          url: 'https://github.com/example/api/pull/7',
          merged: '2026-12-08T10:15:00.000Z',
        },
        {
          repository: 'example/web',
          number: 9,
          url: 'javascript:alert(1)',
          merge_error: 'Pull Request is not mergeable',
        },
      ],
    });
    const pulls = within(await screen.findByRole('region', { name: 'Pull requests' }));
    expect(pulls.getByRole('link', { name: 'example/api#7' })).toHaveAttribute(
      'href',
      'https://github.com/example/api/pull/7',
    );
    expect(pulls.getByText('merged')).toBeInTheDocument();
    // The second url is not http(s), so it is text, not a link.
    expect(pulls.getByText('example/web#9')).toBeInTheDocument();
    expect(pulls.queryByRole('link', { name: 'example/web#9' })).not.toBeInTheDocument();
    expect(pulls.getByText('merge failed: Pull Request is not mergeable')).toBeInTheDocument();
  });

  it.each<[ChecksStatus, string]>([
    ['pending', 'Checks running'],
    ['passed', 'Checks passed'],
    ['failed', 'Checks failed'],
    ['none', 'No checks'],
  ])('says in words that the checks of a pull request are %s', async (status, says) => {
    renderTicket({ pull_requests: [{ ...PULL, checks: { status, failed: [] } }] });
    const pulls = within(await screen.findByRole('region', { name: 'Pull requests' }));
    expect(pulls.getByText(says)).toBeInTheDocument();
  });

  it('says nothing of checks forge never read, or of a merged pull request', async () => {
    renderTicket({
      pull_requests: [
        PULL,
        { ...PULL, number: 8, merged: TICKET.created, checks: { status: 'passed', failed: [] } },
      ],
    });
    const pulls = within(await screen.findByRole('region', { name: 'Pull requests' }));
    expect(pulls.queryByText(/checks/i)).not.toBeInTheDocument();
  });

  it('links the failed checks in a new tab, on the page and in the review dialog', async () => {
    const user = userEvent.setup();
    renderTicket({
      station: 'review',
      gate: { id: 'g1', kind: 'code_review', created: TICKET.created },
      pull_requests: [
        {
          ...PULL,
          checks: {
            status: 'failed',
            failed: [
              { name: 'unit tests', url: 'https://github.com/example/api/runs/1' },
              { name: 'lint', url: 'javascript:alert(1)' },
              { name: 'build' },
            ],
          },
        },
      ],
    });
    const expectFailed = (scope: ReturnType<typeof within>) => {
      const failed = within(scope.getByRole('list', { name: 'Failed checks' }));
      const link = failed.getByRole('link');
      expect(link).toHaveAccessibleName('unit tests');
      expect(link).toHaveAttribute('href', 'https://github.com/example/api/runs/1');
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      expect(failed.getByText('lint')).toBeInTheDocument();
      expect(failed.getByText('build')).toBeInTheDocument();
    };
    expectFailed(within(await screen.findByRole('region', { name: 'Pull requests' })));
    await user.click(screen.getByRole('button', { name: 'Decide' }));
    expectFailed(within(screen.getByRole('dialog', { name: 'Code review · GM-007' })));
  });

  it('says it waits for checks once the build is done, and takes no checks from an agent', async () => {
    renderTicket(
      {
        status: 'in_progress',
        runs: [
          {
            id: 'run-build-1',
            station: 'build',
            status: 'succeeded',
            attempt: 1,
            created: '2026-12-08T10:00:00.000Z',
          },
        ],
        pull_requests: [{ ...PULL, checks: { status: 'pending', failed: [] } }],
      },
      {
        runs: {
          'run-build-1': {
            summary: 'Built it.',
            result: { pull_requests: [{ ...PULL, number: 99, checks: 'green' } as never] },
          },
        },
      },
    );
    const pipeline = within(await screen.findByRole('region', { name: 'Pipeline' }));
    expect(pipeline.getByText('Waiting for checks')).toBeInTheDocument();
    // The pipeline's headline, and the status under the title.
    expect(screen.getAllByText('Waiting for checks')).toHaveLength(2);
    expect(await pipeline.findByRole('link', { name: 'example/api#99' })).toBeInTheDocument();
  });

  it('waits for checks, not merging, after a build that reported no pull request', async () => {
    renderTicket({
      status: 'in_progress',
      runs: [
        {
          id: 'run-build-1',
          station: 'build',
          status: 'succeeded',
          attempt: 1,
          created: '2026-12-08T10:00:00.000Z',
        },
      ],
      pull_requests: [],
    });
    const pipeline = within(await screen.findByRole('region', { name: 'Pipeline' }));
    expect(pipeline.getByText('Waiting for checks')).toBeInTheDocument();
  });

  it('says at the review gate that no review ran, when forge opened it for the checks', async () => {
    renderTicket({
      station: 'review',
      status: 'waiting',
      runs: [
        {
          id: 'run-build-1',
          station: 'build',
          status: 'succeeded',
          attempt: 1,
          created: '2026-12-08T10:00:00.000Z',
        },
      ],
      gate: { id: 'g1', kind: 'code_review', created: '2026-12-08T10:15:00.000Z' },
      gates: [
        { id: 'g1', kind: 'code_review', status: 'open', created: '2026-12-08T10:15:00.000Z' },
      ],
    });
    expect(await screen.findByText(/^No review ran:/)).toBeInTheDocument();
  });

  it('says at the gate why the merge failed, and what to do', async () => {
    renderTicket({
      station: 'review',
      status: 'waiting',
      gate: { id: 'g1', kind: 'code_review', created: '2026-12-08T10:15:00.000Z' },
      pull_requests: [
        {
          repository: 'a/b',
          number: 9,
          url: 'https://github.com/a/b/pull/9',
          merge_error: 'CI failed',
        },
      ],
    });
    expect(
      await screen.findByText('The merge failed: CI failed. Fix it on GitHub, then approve again.'),
    ).toBeInTheDocument();
  });

  it("shows forge's refusal in the edit dialog and keeps it open", async () => {
    const user = userEvent.setup();
    renderTicket(
      {},
      { refusal: { status: 409, description: "Ticket 't1' is done; only its rank can change" } },
    );
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Edit GM-007' }));
    await user.type(dialog.getByRole('textbox', { name: 'Title' }), ' v2');
    await user.click(dialog.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(dialog.getByRole('alert')).toHaveTextContent(
        'GM-007 is done; only its rank can change',
      ),
    );
  });
});

describe('editing what a ticket waits for', () => {
  let user: ReturnType<typeof userEvent.setup>;
  let listed: LinkedTicket[];
  const PICKER: { name: RegExp } = { name: /^Waits for/ };
  const BACKLOG: Partial<Ticket> = { station: 'intake', status: 'ready' };

  /** Opens the edit dialog of a ticket on a board with `listed`. */
  const openEdit = async (
    over: Partial<Ticket>,
    refusal?: { status: number; description: string },
  ): Promise<Within> => {
    renderTicket(over, { refusal });
    const answer: typeof fetch = vi.mocked(fetch).getMockImplementation()!;
    const list: Page<LinkedTicket> = {
      metadata: { limit: 50, page: 1, total: listed.length },
      data: listed,
    };

    vi.mocked(fetch).mockImplementation((url, init) =>
      String(url).includes('/v1/tickets?')
        ? Promise.resolve(new Response(JSON.stringify(list)))
        : answer(url, init),
    );

    await user.click(await screen.findByLabelText('Ticket actions'));
    await user.click(screen.getByRole('button', { name: 'Edit' }));

    const dialog: Within = within(screen.getByRole('dialog', { name: 'Edit GM-007' }));

    return dialog;
  };

  beforeEach(() => {
    user = userEvent.setup();
    listed = [
      linkedTicket(),
      linkedTicket({ key: 'GM-8', title: 'Audit export' }),
      { ...linkedTicket({ key: 'GM-007', title: 'Audit itself' }), id: TICKET.id },
    ];
  });

  it('sends the whole new list, and never offers the ticket itself', async () => {
    const dialog: Within = await openEdit({ ...BACKLOG, waits_for: [listed[0]!] });
    await user.type(dialog.getByRole('combobox', PICKER), 'audit');
    expect(await dialog.findAllByRole('option', { name: /^GM/ })).toHaveLength(1);
    await user.keyboard('{Enter}');
    expect(writes()).toEqual([]);
    await user.click(dialog.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toastText()).toBe('GM-007 saved.'));
    expect(writes().map(({ body }) => body)).toEqual([{ waits_for: ['GM-6', 'GM-8'] }]);
  });

  it('sends an empty list once all are removed', async () => {
    const dialog: Within = await openEdit({ ...BACKLOG, waits_for: [listed[0]!] });
    await user.click(dialog.getByRole('button', { name: 'Stop waiting for GM-6' }));
    await user.click(dialog.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({ waits_for: [] });
  });

  it.each([
    {
      status: 400,
      description: "Ticket 'GM-8' does not exist",
      said: "Ticket 'GM-8' does not exist",
    },
    {
      status: 409,
      description: "Ticket 't1' is in_progress; what it waits for can change only in the backlog",
      said: 'GM-007 is in progress; what it waits for can change only in the backlog',
    },
  ])('shows a $status in the form, which keeps its picks', async ({ said, ...refusal }) => {
    const dialog: Within = await openEdit({ ...BACKLOG, waits_for: [] }, refusal);
    await user.type(dialog.getByRole('combobox', PICKER), 'gm-8');
    await dialog.findByRole('option', { name: /GM-8/ });
    await user.keyboard('{Enter}');
    await user.click(dialog.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent(said));
    expect(dialog.getByRole('button', { name: 'Stop waiting for GM-8' })).toBeInTheDocument();
  });

  it.each([
    { name: 'a ticket out of the backlog', over: { waits_for: [] } },
    { name: 'an older forge', over: BACKLOG },
  ])('has no picker for $name', async ({ over }) => {
    const dialog: Within = await openEdit(over);
    expect(dialog.queryByRole('combobox', PICKER)).toBeNull();
  });
});

describe('toUpdateTicket', () => {
  const FORM = {
    title: TICKET.title,
    description: TICKET.description,
    tags: 'api',
    dod: TICKET.dod.join('\n'),
    type: 'feature',
    priority: 'high',
    risk: '',
    reason: '',
  };

  it('sends only the fields that changed', () => {
    expect(toUpdateTicket(TICKET, FORM)).toEqual({ problems: { form: 'Nothing changed.' } });
    expect(toUpdateTicket(TICKET, { ...FORM, title: 'New title' })).toEqual({ title: 'New title' });
    expect(
      toUpdateTicket(TICKET, {
        ...FORM,
        description: 'D',
        tags: '',
        dod: 'one',
        type: 'bug',
        priority: 'low',
      }),
    ).toEqual({
      description: 'D',
      tags: [],
      dod: ['one'],
      type: 'bug',
      priority: 'low',
    });
  });

  it('sends what the ticket waits for only when the set of tickets changed', () => {
    const first: LinkedTicket = linkedTicket();
    const second: LinkedTicket = linkedTicket({ key: 'GM-8' });
    const waiting: Ticket = { ...TICKET, waits_for: [first, second] };
    const nothing: ReturnType<typeof toUpdateTicket> = { problems: { form: 'Nothing changed.' } };
    expect(toUpdateTicket(waiting, FORM)).toEqual(nothing);
    expect(toUpdateTicket(waiting, FORM, [second, first])).toEqual(nothing);
    expect(toUpdateTicket(waiting, FORM, [second])).toEqual({ waits_for: ['GM-8'] });
    expect(toUpdateTicket(waiting, FORM, [])).toEqual({ waits_for: [] });
  });

  it.each([
    // An unset risk counts as R3, so any first level below it is a lowering.
    {
      from: undefined,
      to: 'R2',
      reason: '',
      result: { problems: { reason: 'Lowering the risk from R3 to R2 needs a reason.' } },
    },
    { from: undefined, to: 'R3', reason: '', result: { risk: { level: 'R3' } } },
    {
      from: 'R1',
      to: 'R0',
      reason: '',
      result: { problems: { reason: 'Lowering the risk from R1 to R0 needs a reason.' } },
    },
    { from: 'R1', to: 'R0', reason: 'docs', result: { risk: { level: 'R0', reason: 'docs' } } },
    // Forge takes no reason of only spaces, so it counts as none.
    {
      from: 'R1',
      to: 'R0',
      reason: '   ',
      result: { problems: { reason: 'Lowering the risk from R1 to R0 needs a reason.' } },
    },
    { from: 'R1', to: 'R3', reason: '   ', result: { risk: { level: 'R3' } } },
    {
      from: 'R1',
      to: 'R0',
      reason: 'x'.repeat(500),
      result: { risk: { level: 'R0', reason: 'x'.repeat(500) } },
    },
    {
      from: 'R1',
      to: 'R0',
      reason: 'x'.repeat(501),
      result: { problems: { reason: 'The risk reason can be at most 500 characters.' } },
    },
    { from: 'R1', to: 'R3', reason: '', result: { risk: { level: 'R3' } } },
    { from: 'R1', to: 'R1', reason: '', result: { problems: { form: 'Nothing changed.' } } },
    { from: 'R1', to: 'R1', reason: 'why', result: { risk: { level: 'R1', reason: 'why' } } },
  ] as const)('risk $from to $to with reason "$reason"', ({ from, to, reason, result }) => {
    const ticket: Ticket = { ...TICKET, ...(from && { risk: { level: from } }) };
    expect(toUpdateTicket(ticket, { ...FORM, risk: to, reason })).toEqual(result);
  });
});
