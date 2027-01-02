import { ToastProbe, meAs, screenshot, signedIn, toastText, writes } from '../test/helpers';
import type { DecideGate, OpenGate, PullRequest, RunSummary } from '../api/types';
import type { CreateTicket, LinkedTicket, Page, PlanComment } from '../api/types';
import { planComment, stubPlanComments } from '../test/helpers';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { ArtifactSummary, Gate, Role, Ticket, TicketSummary } from '../api/types';
import { linkedTicket, refuseEarlyStarts, type Within } from '../test/helpers';
import { StartAnywayDialog } from '../components/StartAnywayDialog';
import { toCreateTicket } from '../components/NewTicketDialog';
import { Component as BoardPage } from './BoardPage';
import { epicTicket, proposedTasks, taskOf } from '../test/helpers';

const ticket = (over: Partial<TicketSummary>): TicketSummary => ({
  id: over.key ?? 't',
  key: 'GM-001',
  title: 'A ticket',
  description: 'What to build',
  type: 'triage',
  status: 'ready',
  origin: 'import',
  repositories: ['example/api'],
  tags: ['api'],
  dod: ['Done'],
  pipeline: { id: 'p1', config: '9f2c1e7ab04d5c63', version: 1 },
  user_id: 'maya',
  station: 'intake',
  rank: 0,
  auto_approve: false,
  created: '2026-12-08T10:15:00.000Z',
  modified: '2026-12-08T10:15:00.000Z',
  ...over,
});
const TICKETS = [
  ticket({
    key: 'GM-001',
    title: 'Dark theme',
    description: 'Only **colours**\n\n- No new [pages](https://example.com)',
  }),
  ticket({
    key: 'GM-002',
    title: 'Retry webhooks',
    station: 'plan',
    status: 'waiting',
    user_id: 'jonas',
  }),
  ticket({ key: 'GM-003', title: 'Warm workers', station: 'build', status: 'in_progress' }),
  ticket({
    key: 'GM-004',
    title: 'Rate limit the API',
    station: 'review',
    status: 'waiting',
    gate: { id: 'g4', kind: 'code_review', created: '2026-12-08T10:15:00.000Z' },
  }),
  ticket({ key: 'GM-005', title: 'API keys', station: 'review', status: 'done' }),
  ticket({ key: 'GM-006', title: 'Old idea', station: 'plan', status: 'cancelled' }),
  ticket({ key: 'GM-007', title: 'Audit log', rank: 10 }),
  ticket({ key: 'GM-008', title: 'Export to CSV', rank: 20 }),
];
const LIST = { metadata: { limit: 50, page: 1, total: TICKETS.length }, data: TICKETS };
/** What forge answers to anything but the list: the ticket a write or a single read returns. */
let reply: TicketSummary & Partial<Ticket>;

const PLAN: ArtifactSummary = {
  id: 'plan-1',
  type: 'plan',
  name: 'The plan',
  user_id: 'maya',
  created: '2026-12-08T10:15:00.000Z',
  modified: '2026-12-08T10:15:00.000Z',
};
const PLAN_TEXT = '# Goal\n\nRetry what failed.\n\n# Tests\n\nOne per wait.';
const isList = (url: unknown): boolean => String(url).includes('/v1/tickets?');

// NOTE: jsdom has no layout for picked words.
const rectOfRange = Range.prototype.getBoundingClientRect;

beforeEach(() => {
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  reply = TICKETS[0]!;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: unknown) =>
      Promise.resolve(
        new Response(
          JSON.stringify(
            isList(url)
              ? LIST
              : String(url).includes('/v1/artifacts/')
                ? { ...PLAN, content: PLAN_TEXT }
                : reply,
          ),
        ),
      ),
    ),
  );
  stubPlanComments();
});

afterEach(() => {
  vi.unstubAllGlobals();
  Range.prototype.getBoundingClientRect = rectOfRange;
});

const Address = () => <output data-testid="address">{useLocation().search}</output>;
const address = (): string => screen.getByTestId('address').textContent ?? '';
const Steps = () => {
  const navigate = useNavigate();

  return (
    <>
      <button onClick={() => void navigate(-1)}>Back in the browser</button>
      <button onClick={() => void navigate(1)}>Forward in the browser</button>
    </>
  );
};

const openTicket = async () =>
  within(await screen.findByRole('complementary', { name: 'Open ticket' }));

type User = ReturnType<typeof userEvent.setup>;

/** A merge takes two presses, on two buttons. */
async function merge(user: User, panel: Awaited<ReturnType<typeof openTicket>>): Promise<void> {
  await user.click(panel.getByRole('button', { name: 'Approve and merge' }));
  await user.click(panel.getByRole('button', { name: 'Yes, merge' }));
}

function renderBoard(url = '/', role?: Role) {
  const client = signedIn(role);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/tickets/GM-009', url]}>
        <ToastProbe />
        <StartAnywayDialog />
        <Address />
        <Steps />
        <Suspense fallback="loading">
          <Routes>
            <Route path="/" element={<BoardPage />} />
            <Route path="/tickets/:id" element={<p>the ticket page</p>} />
          </Routes>
        </Suspense>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return client;
}
const column = async (name: string) => within(await screen.findByRole('region', { name }));

it("puts each ticket in the column of forge's station and status", async () => {
  renderBoard();
  expect((await column('Backlog')).getByText('Dark theme')).toBeInTheDocument();
  expect((await column('Plan')).getByText('Retry webhooks')).toBeInTheDocument();
  expect((await column('Plan')).getByTitle('1 needs a person')).toBeInTheDocument();
  expect((await column('Build')).getByText('Warm workers')).toBeInTheDocument();
  expect((await column('Review')).getByText('Rate limit the API')).toBeInTheDocument();
  // Done wherever forge left the station.
  expect((await column('Done')).getByText('API keys')).toBeInTheDocument();
});

it.each(['/', '/?view=pipeline'])('says at %s that a ticket waits for checks', async (url) => {
  const waiting = ticket({
    key: 'GM-003',
    station: 'build',
    status: 'in_progress',
    pull_requests: [
      {
        repository: 'example/api',
        number: 7,
        url: 'https://github.com/example/api/pull/7',
        checks: { status: 'pending', failed: [] },
      },
    ],
  });
  const list = { metadata: { limit: 50, page: 1, total: 1 }, data: [waiting] };
  vi.mocked(fetch).mockImplementation((asked) =>
    Promise.resolve(new Response(JSON.stringify(isList(asked) ? list : reply))),
  );
  renderBoard(url);
  expect(await screen.findByText('Waiting for checks')).toBeInTheDocument();
});

it("shows a card's description as text, not as Markdown source", async () => {
  renderBoard();
  const card = (await column('Backlog')).getByText('colours').closest('p')!;
  expect(card.textContent!.replace(/\s+/g, ' ').trim()).toBe('Only colours No new pages');
  expect(card.querySelector('a, ul, p')).toBeNull();
});

it('opens a ticket beside the board, by click or Enter, and Escape goes back to its card', async () => {
  const user = userEvent.setup();
  reply = TICKETS[3]!;
  renderBoard();
  const card = (await column('Review')).getByRole('button', { name: /Rate limit the API/ });
  await user.click(card);
  const panel = await openTicket();
  expect(panel.getByRole('heading', { name: 'Rate limit the API' })).toBeInTheDocument();
  for (const name of ['Rate limit the API', 'Open full ticket'])
    expect(panel.getByRole('link', { name })).toHaveAttribute('href', '/tickets/GM-004');
  expect(address()).toBe('?ticket=GM-004');
  await user.keyboard('{Escape}');
  expect(address()).toBe('');
  expect(card).toHaveFocus();
  await user.keyboard('{Enter}');
  await user.click((await openTicket()).getByRole('button', { name: 'Close' }));
  expect(card).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(address()).toBe('?ticket=GM-004');
});

it('links a card’s key to the ticket’s page', async () => {
  renderBoard();
  expect(
    (await column('Review')).getByRole('link', { name: 'Open the page of GM-004' }),
  ).toHaveAttribute('href', '/tickets/GM-004');
});

it('leaves the keys pressed on a card’s link to the link and the board', async () => {
  const user = userEvent.setup();
  reply = TICKETS[3]!;
  renderBoard('/?ticket=GM-004');
  await openTicket();
  const card = (await column('Review')).getByRole('button', { name: /Rate limit the API/ });
  const link = within(card).getByRole('link');
  link.focus();
  // Were it the card's, dnd-kit would take the key to pick the card up.
  for (const code of ['Space', 'Enter'])
    expect(fireEvent.keyDown(link, { code, key: code === 'Space' ? ' ' : code })).toBe(true);
  await user.keyboard('{Escape}');
  expect(address()).toBe('');
  link.focus();
  await user.keyboard('/');
  expect(screen.getByRole('searchbox')).toHaveFocus();
});

it('goes back from the open ticket to the board, not off it', async () => {
  const user = userEvent.setup();
  reply = { ...TICKETS[1]!, runs: [] };
  renderBoard('/?user=jonas');
  await user.click((await column('Plan')).getByRole('button', { name: /Retry webhooks/ }));
  expect(address()).toBe('?user=jonas&ticket=GM-002');
  await user.click(screen.getByRole('button', { name: 'Back in the browser' }));
  expect(address()).toBe('?user=jonas');
  expect(await column('Plan')).toBeTruthy();
});

it('measures a lane again only when its cards change', async () => {
  const made = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor() {
        made();
      }

      observe() {}
      disconnect() {}
    },
  );

  const user = userEvent.setup();
  renderBoard();
  await column('Backlog');
  made.mockClear();
  await user.click(screen.getByRole('button', { name: 'New ticket' }));
  await user.type(await screen.findByRole('textbox', { name: /^Title/ }), 'T');
  expect(made).not.toHaveBeenCalled();
  await user.type(screen.getByRole('searchbox', { name: 'Search tickets' }), 'dark');
  await waitFor(() => expect(made).toHaveBeenCalled());
});

it('approves, and rejects only when asked twice', async () => {
  const user = userEvent.setup();
  reply = TICKETS[3]!;
  renderBoard('/?ticket=GM-004');
  const panel = await openTicket();
  await user.click(panel.getByRole('button', { name: 'Reject' }));
  expect(writes()).toEqual([]);
  await user.click(panel.getByRole('button', { name: 'Keep it' }));
  await user.click(panel.getByRole('button', { name: 'Reject' }));
  await user.click(panel.getByRole('button', { name: 'Yes, reject' }));
  await waitFor(() =>
    expect(writes()).toEqual([
      { url: '/api/v1/gates/g4', method: 'PATCH', body: { status: 'rejected' } },
    ]),
  );
  await waitFor(() => expect(address()).toBe(''));
});

it('merges only when asked twice, the second time on another button', async () => {
  const user = userEvent.setup();
  reply = TICKETS[3]!;
  renderBoard('/?ticket=GM-004');
  const panel = await openTicket();
  const first = panel.getByRole('button', { name: 'Approve and merge' });
  await user.click(first);
  expect(first).toHaveTextContent('Not yet');
  // NOTE: as Enter held down on it would.
  fireEvent.click(first);
  fireEvent.click(first);
  expect(writes()).toEqual([]);
  await user.click(panel.getByRole('button', { name: 'Yes, merge' }));
  await waitFor(() => expect(writes()).toMatchObject([{ body: { status: 'approved' } }]));
});

describe('a ticket at Check the UI', () => {
  const gate: OpenGate = { id: 'g3', kind: 'ui_check', created: '2026-12-08T10:15:00.000Z' };
  const waiting: TicketSummary = { ...TICKETS[2]!, status: 'waiting', gate };
  const list = { metadata: { ...LIST.metadata, total: 1 }, data: [waiting] };

  const serve = (tickets: typeof list): void => {
    vi.mocked(fetch).mockImplementation((url) =>
      Promise.resolve(new Response(JSON.stringify(isList(url) ? tickets : reply))),
    );
  };

  const show = (role?: Role): ReturnType<typeof renderBoard> => {
    serve(list);
    const client: ReturnType<typeof renderBoard> = renderBoard('/?ticket=GM-003', role);

    return client;
  };

  it('opens its screenshots from the footer, and approves only there', async () => {
    const user: User = userEvent.setup();
    reply = { ...waiting, runs: [], artifacts: [screenshot('after')] };
    show();
    const panel: Within = await openTicket();
    expect(panel.queryByRole('button', { name: 'Approve' })).toBeNull();
    const check: HTMLElement = panel.getByRole('button', { name: 'Check the UI' });
    await waitFor(() => expect(check).toBeEnabled());
    await user.click(check);
    const dialog: Within = within(screen.getByRole('dialog', { name: 'Check the UI · GM-003' }));
    expect(dialog.getByRole('textbox', { name: 'Comment on Board, desktop' })).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: '/api/v1/gates/g3', method: 'PATCH', body: { status: 'approved' } },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps what is typed on screen when someone else decides meanwhile', async () => {
    const user: User = userEvent.setup();
    reply = { ...waiting, runs: [], artifacts: [screenshot('after')] };
    const client: ReturnType<typeof renderBoard> = show();
    const panel: Within = await openTicket();
    const check: HTMLElement = panel.getByRole('button', { name: 'Check the UI' });
    await waitFor(() => expect(check).toBeEnabled());
    await user.click(check);
    const name: string = 'Comment on Board, desktop';
    await user.type(screen.getByRole('textbox', { name }), 'Too wide');

    const moved: TicketSummary = {
      ...waiting,
      station: 'review',
      status: 'in_progress',
      gate: undefined,
    };

    reply = { ...moved, runs: [], artifacts: [] };
    serve({ ...list, data: [moved] });
    await act(() =>
      client.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'me' }),
    );
    await waitFor(() => expect(check).not.toBeInTheDocument());
    expect(screen.getByRole('textbox', { name })).toHaveValue('Too wide');
  });

  it('opens its screenshots straight from the card, and Back returns to the board', async () => {
    const user: User = userEvent.setup();
    reply = { ...waiting, runs: [], artifacts: [screenshot('after')] };
    serve(list);
    renderBoard();
    await user.click(await screen.findByRole('button', { name: 'Check the UI of GM-003' }));
    await screen.findByRole('dialog', { name: 'Check the UI · GM-003' });
    expect(address()).toBe('?ticket=GM-003&gate=g3');
    await user.click(screen.getByRole('button', { name: 'Back in the browser', hidden: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(address()).toBe('');
  });

  it('stays on the board when forge answers after Back', async () => {
    const user: User = userEvent.setup();
    reply = { ...waiting, runs: [], artifacts: [screenshot('after')] };
    let answer: (response: Response) => void = () => undefined;
    const held = new Promise<Response>((resolve) => (answer = resolve));
    vi.mocked(fetch).mockImplementation((url, init) =>
      init?.method === 'PATCH'
        ? held
        : Promise.resolve(new Response(JSON.stringify(isList(url) ? list : reply))),
    );
    renderBoard();
    await user.click(await screen.findByRole('button', { name: 'Check the UI of GM-003' }));
    const dialog: Within = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Approve' }));
    await user.click(screen.getByRole('button', { name: 'Back in the browser', hidden: true }));
    await waitFor(() => expect(address()).toBe(''));
    answer(new Response(JSON.stringify({ ...gate, status: 'approved' })));
    // NOTE: the toast comes with the answer, so by then it could have opened the ticket again.
    expect(await screen.findByText(/^GM-003: /)).toBeInTheDocument();
    expect(address()).toBe('');
  });

  it('opens the ticket, and no decision, from the rest of the card', async () => {
    const user: User = userEvent.setup();
    reply = { ...waiting, runs: [], artifacts: [screenshot('after')] };
    serve(list);
    renderBoard();
    await user.click(await screen.findByRole('button', { name: /Warm workers/ }));
    const panel: Within = await openTicket();
    await waitFor(() => expect(panel.getByRole('button', { name: 'Check the UI' })).toBeEnabled());
    expect(address()).toBe('?ticket=GM-003');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    { what: 'a gate decided since', url: '/?ticket=GM-003&gate=g2', role: undefined },
    { what: 'someone who cannot decide', url: '/?ticket=GM-003&gate=g3', role: 'member' as const },
  ])('opens no decision by a link for $what', async ({ url, role }) => {
    reply = { ...waiting, runs: [], artifacts: [screenshot('after')] };
    serve(list);
    renderBoard(url, role);
    const panel: Within = await openTicket();
    // NOTE: the ticket itself is read by then, so a decision would have opened.
    await panel.findByRole('region', { name: 'Artifacts' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('waits for the ticket of the open gate', async () => {
    reply = { ...waiting, runs: [], gate: { ...gate, id: 'g2' } };
    show();
    const panel: Within = await openTicket();
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(1));
    expect(panel.getByRole('button', { name: 'Check the UI' })).toBeDisabled();
  });

  it('has no button for someone who cannot decide', async () => {
    reply = { ...waiting, runs: [] };
    show('member');
    const panel: Within = await openTicket();
    expect(panel.queryByRole('button', { name: 'Check the UI' })).toBeNull();
  });
});

it('decides nothing by the second press of a double-click', async () => {
  const gate = { id: 'g3', kind: 'budget', created: TICKETS[2]!.created } as const;
  const stopped: TicketSummary = { ...TICKETS[2]!, status: 'waiting', gate };
  const list = { metadata: { ...LIST.metadata, total: 1 }, data: [stopped] };
  reply = stopped;
  vi.mocked(fetch).mockImplementation((url) =>
    Promise.resolve(new Response(JSON.stringify(isList(url) ? list : reply))),
  );

  renderBoard('/?ticket=GM-003');
  const approve = (await openTicket()).getByRole('button', { name: 'Approve more budget' });
  fireEvent.click(approve, { detail: 2 });
  expect(writes()).toEqual([]);
  fireEvent.click(approve, { detail: 1 });
  await waitFor(() => expect(writes()).toMatchObject([{ body: { status: 'approved' } }]));
});

it('opens a ticket once while Enter is held down on its card', async () => {
  renderBoard();
  const card = (await column('Review')).getByRole('button', { name: /Rate limit the API/ });
  fireEvent.keyDown(card, { key: 'Enter' });
  fireEvent.keyDown(card, { key: 'Enter', repeat: true });
  expect(address()).toBe('?ticket=GM-004');
});

it('links a pull request only to a web page', async () => {
  const pull = {
    repository: 'example/api',
    number: 7,
    url: 'https://github.com/example/api/pull/7',
  };

  const odd = { repository: 'example/web', number: 9, url: 'ftp://example.com/9' };
  vi.mocked(fetch).mockImplementation((url) => {
    const waiting = { ...TICKETS[3]!, pull_requests: [pull, odd] };

    return Promise.resolve(
      new Response(JSON.stringify(isList(url) ? { ...LIST, data: [waiting] } : waiting)),
    );
  });

  renderBoard('/?ticket=GM-004');
  const pulls = within((await openTicket()).getByRole('region', { name: 'Pull requests' }));
  expect(pulls.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([pull.url]);
  expect(pulls.getByText(/web/)).toBeInTheDocument();
});

it('says on the open ticket how the checks went, and links each failed one', async () => {
  const url = 'https://github.com/example/api/runs/1';
  const red: TicketSummary = {
    ...TICKETS[3]!,
    pull_requests: [
      {
        repository: 'example/api',
        number: 7,
        url: 'https://github.com/example/api/pull/7',
        checks: { status: 'failed', failed: [{ name: 'CI / lint', url }] },
      },
    ],
  };
  vi.mocked(fetch).mockImplementation((asked) =>
    Promise.resolve(new Response(JSON.stringify(isList(asked) ? { ...LIST, data: [red] } : red))),
  );
  renderBoard('/?ticket=GM-004');
  const pulls = within((await openTicket()).getByRole('region', { name: 'Pull requests' }));
  expect(pulls.getByText('Checks failed')).toBeInTheDocument();
  expect(pulls.getByRole('link', { name: 'CI / lint' })).toHaveAttribute('href', url);
});

it('keeps the changes asked for on the code when its ticket is closed and opened again', async () => {
  const user = userEvent.setup();
  reply = TICKETS[3]!;
  renderBoard('/?ticket=GM-004');
  await user.click((await openTicket()).getByRole('button', { name: 'Request changes' }));
  await user.type(screen.getByRole('textbox', { name: 'What to change' }), 'Add a test');
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: /Dark theme/ }));
  await user.click(screen.getByRole('button', { name: /Rate limit the API/ }));
  expect(await screen.findByRole('textbox', { name: 'What to change' })).toHaveValue('Add a test');
});

it('switches to the pipeline view, which lists the same tickets by station', async () => {
  const user = userEvent.setup();
  renderBoard();
  await column('Build');
  await user.click(screen.getByRole('button', { name: 'Pipeline' }));
  const table = within(screen.getByRole('region', { name: 'All tickets by station' }));
  expect(table.getByText('Warm workers')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Build' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Board' }));
  expect(await column('Build')).toBeTruthy();
});

it('hides closed tickets until asked', async () => {
  const user = userEvent.setup();
  renderBoard();
  await column('Plan');
  expect(screen.queryByText('Old idea')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /Filter/ }));
  await user.click(screen.getByRole('switch', { name: 'Show closed' }));
  expect((await column('Plan')).getByText('Old idea')).toBeInTheDocument();
});

it('shows only active tickets, and filters by creator from the filter menu', async () => {
  const user = userEvent.setup();
  renderBoard();
  await column('Backlog');
  await user.click(screen.getByRole('button', { name: 'Active' }));
  expect((await column('Backlog')).queryByText('Dark theme')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'All' }));
  expect((await column('Backlog')).getByText('Dark theme')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /Filter/ }));
  const creator = within(screen.getByRole('group', { name: 'creator' }));
  await user.click(creator.getByRole('button', { name: /jonas/ }));
  expect(screen.getByText('Retry webhooks')).toBeInTheDocument();
  expect(screen.queryByText('Warm workers')).not.toBeInTheDocument();
  // A second creator adds to the first.
  await user.click(creator.getByRole('button', { name: /maya/ }));
  expect(screen.getByText('Warm workers')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Remove the creator filter maya' }));
  await user.click(screen.getByRole('button', { name: 'Remove the creator filter jonas' }));
  expect(
    screen.queryByRole('button', { name: /Remove the creator filter/ }),
  ).not.toBeInTheDocument();
});

it('keeps both of two filters picked before the first one shows', async () => {
  renderBoard();
  await column('Plan');
  fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
  const creator = within(screen.getByRole('group', { name: 'creator' }));
  const jonas = creator.getByRole('button', { name: /jonas/ });
  const maya = creator.getByRole('button', { name: /maya/ });
  act(() => {
    jonas.click();
    maya.click();
  });
  expect(await screen.findByRole('button', { name: /creator filter jonas/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /creator filter maya/ })).toBeInTheDocument();
});

it('keeps the filter when V switches the view', async () => {
  const user = userEvent.setup();
  renderBoard('/?user=jonas');
  expect((await column('Plan')).getByText('Retry webhooks')).toBeInTheDocument();
  await user.keyboard('v');
  const rows = within(await screen.findByRole('region', { name: 'All tickets by station' }));
  expect(rows.getByText('Retry webhooks')).toBeInTheDocument();
  expect(rows.queryByText('Dark theme')).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Remove the creator filter jonas' }),
  ).toBeInTheDocument();
});

it('keeps its columns when nothing matches', async () => {
  renderBoard('/?q=nothing-like-it');
  expect((await column('Backlog')).getByText(/^0\/\d+$/)).toBeInTheDocument();
  expect((await column('Review')).getByText(/^0\/\d+$/)).toBeInTheDocument();
});

it('offers a way out of the pipeline view when nothing matches', async () => {
  const user = userEvent.setup();
  renderBoard('/?view=pipeline&q=nothing-like-it&user=jonas');
  await user.click(await screen.findByRole('button', { name: 'Show all tickets' }));
  expect(await screen.findByText('Dark theme')).toBeInTheDocument();
  expect(screen.getByRole('searchbox', { name: 'Search tickets' })).toHaveValue('');
});

it('filters by search text', async () => {
  const user = userEvent.setup();
  renderBoard();
  await user.type(await screen.findByRole('searchbox', { name: 'Search tickets' }), 'webhook');
  expect(screen.getByText('Retry webhooks')).toBeInTheDocument();
  expect(screen.queryByText('Dark theme')).not.toBeInTheDocument();
  expect((await column('Review')).getByText(/^0\/\d+$/)).toBeInTheDocument();
});

it('checks a new ticket against the contract before it is sent', () => {
  const form = {
    title: 'T',
    description: 'D',
    dod: '- one\n- two',
  };
  expect(toCreateTicket(form)).toEqual({
    title: 'T',
    description: 'D',
    origin: 'ui',
    dod: ['one', 'two'],
  });
  expect(
    toCreateTicket({ ...form, tags: 'a, b', priority: 'high', risk: 'R1', reason: 'small' }),
  ).toMatchObject({
    tags: ['a', 'b'],
    priority: 'high',
    risk: { level: 'R1', reason: 'small' },
  });
  expect(toCreateTicket({ ...form, status: 'ready' })).toMatchObject({ status: 'ready' });
  const longest = 'a'.repeat(100);
  expect(toCreateTicket({ ...form, tags: longest })).toMatchObject({ tags: [longest] });
  expect(toCreateTicket({ ...form, tags: `${longest}a` })).toEqual({
    problems: { tags: 'A tag can be at most 100 characters.' },
  });

  expect(toCreateTicket({ ...form, title: ' ' })).toEqual({
    problems: { title: 'Give the ticket a title.' },
  });
  expect(toCreateTicket({ ...form, title: '', dod: '' })).toEqual({
    problems: { title: 'Give the ticket a title.', dod: 'Add at least one done criterion.' },
  });
});

const write = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByRole('textbox', { name: /^Title/ }), 'T');
  await user.type(screen.getByRole('textbox', { name: /^Description/ }), 'D');
  await user.type(screen.getByRole('textbox', { name: /^Definition of done/ }), 'one');
};

it('sends nothing until the ticket has all it needs, and says what is next', async () => {
  const user = userEvent.setup();
  renderBoard();
  await user.click(await screen.findByRole('button', { name: 'New ticket' }));
  const panel = await openTicket();
  expect(panel.getByRole('textbox', { name: /^Title/ })).toHaveFocus();
  expect(panel.getByText('What should the factory build?')).toBeInTheDocument();
  expect(panel.getByRole('button', { name: /Start now/ })).toBeDisabled();
  await user.keyboard('{Control>}{Enter}{/Control}');
  expect(writes()).toEqual([]);
  await write(user);
  expect(panel.getByRole('button', { name: /Start now/ })).toBeEnabled();
  expect(panel.getByText(/^Ready\. A person approves/)).toBeInTheDocument();
});

it.each([
  {
    button: 'Save to backlog',
    status: 'ready',
    answer: {},
    said: 'GM-001 saved to the backlog.',
  },
  {
    button: 'Start now',
    status: 'in_progress',
    answer: { station: 'plan', status: 'in_progress' } as const,
    said: 'GM-001 started. It is at plan.',
  },
])('"$button" submits the ticket with status $status', async ({ button, status, answer, said }) => {
  const user = userEvent.setup();
  reply = { ...TICKETS[0]!, ...answer };
  renderBoard();
  await user.click(await screen.findByRole('button', { name: 'New ticket' }));
  await write(user);
  await user.click(screen.getByRole('button', { name: button }));
  const post = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'POST');
  expect(String(post?.[0])).toBe('/api/v1/tickets');
  expect(JSON.parse(post?.[1]?.body as string)).toEqual({
    title: 'T',
    description: 'D',
    origin: 'ui',
    dod: ['one'],
    status,
  });
  await waitFor(() => expect(toastText()).toBe(said));
});

const ORGANIZATIONS = [
  { login: 'acme', name: 'Acme', default: true },
  { login: 'acme-labs', name: 'acme-labs', default: false },
];
const isOrganizations = (url: unknown): boolean => String(url).endsWith('/v1/organizations');

/** A forge that works with `organizations`, whose tickets are `tickets`. */
function forgeWith(organizations: unknown, tickets: TicketSummary[] = TICKETS) {
  const list = { metadata: { limit: 50, page: 1, total: tickets.length }, data: tickets };
  vi.mocked(fetch).mockImplementation((url: unknown) => {
    if (isOrganizations(url)) return Promise.resolve(new Response(JSON.stringify(organizations)));
    return Promise.resolve(new Response(JSON.stringify(isList(url) ? list : reply)));
  });
}

async function fillTicket(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'New ticket' }));
  await write(user);
}

const postedTicket = (): unknown => {
  const post = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'POST');
  return post ? JSON.parse(post[1]?.body as string) : undefined;
};

describe('with several organizations', () => {
  beforeEach(() => forgeWith({ data: ORGANIZATIONS }));

  it("starts at forge's default organization", async () => {
    const user = userEvent.setup();
    renderBoard();
    await fillTicket(user);
    const picker = await screen.findByRole('combobox', { name: /GitHub organization/ });
    expect(picker).toHaveValue('acme');
    expect(
      within(picker)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Acme (default)', 'acme-labs']);

    expect(picker).toHaveAccessibleName(/cannot be changed later/);
    expect(screen.getByText(/^Ready\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save to backlog' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    expect(postedTicket()).toEqual({
      title: 'T',
      description: 'D',
      origin: 'ui',
      dod: ['one'],
      status: 'ready',
      organization: 'acme',
    });
  });

  it('sends the organization picked instead of the default', async () => {
    const user = userEvent.setup();
    renderBoard();
    await fillTicket(user);
    await user.selectOptions(
      await screen.findByRole('combobox', { name: /GitHub organization/ }),
      'acme-labs',
    );

    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    expect(postedTicket()).toEqual({
      title: 'T',
      description: 'D',
      origin: 'ui',
      dod: ['one'],
      status: 'ready',
      organization: 'acme-labs',
    });
  });

  it('starts the next new ticket at the default again, and keeps nothing in the browser', async () => {
    const user = userEvent.setup();
    renderBoard();
    await fillTicket(user);
    await user.selectOptions(
      await screen.findByRole('combobox', { name: /GitHub organization/ }),
      'acme-labs',
    );
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    await waitFor(() => expect(toastText()).toBe('GM-001 saved to the backlog.'));
    expect(localStorage.getItem('forge-ui:organization')).toBeNull();
    // NOTE: the theme is another preference: creating a ticket leaves it alone.
    expect(document.documentElement).not.toHaveClass('dark');
    await user.click(screen.getByRole('button', { name: 'New ticket' }));
    expect(await screen.findByRole('combobox', { name: /GitHub organization/ })).toHaveValue(
      'acme',
    );
  });

  it('ignores an organization an earlier version of the UI remembered', async () => {
    const user = userEvent.setup();
    localStorage.setItem('forge-ui:organization', 'acme-labs');
    renderBoard();
    await user.click(await screen.findByRole('button', { name: 'New ticket' }));
    expect(await screen.findByRole('combobox', { name: /GitHub organization/ })).toHaveValue(
      'acme',
    );
  });

  it('asks for an organization when forge names no default', async () => {
    const user = userEvent.setup();
    const undefaulted: typeof ORGANIZATIONS = ORGANIZATIONS.map((o) => ({ ...o, default: false }));
    forgeWith({ data: undefaulted });
    renderBoard();
    await fillTicket(user);
    const picker = await screen.findByRole('combobox', { name: /GitHub organization/ });
    expect(picker).toHaveValue('');
    expect(
      within(picker)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Choose…', 'Acme', 'acme-labs']);

    expect(screen.getByText('Which GitHub organization is it for?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save to backlog' })).toBeDisabled();
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(postedTicket()).toBeUndefined();
  });

  it("shows each card's organization, and filters the board by it", async () => {
    const user = userEvent.setup();
    forgeWith({ data: ORGANIZATIONS }, [
      ticket({ key: 'GM-001', title: 'Dark theme', organization: 'acme' }),
      ticket({ key: 'GM-002', title: 'Retry webhooks', organization: 'acme-labs' }),
    ]);
    renderBoard();
    const backlog = await column('Backlog');
    expect(await backlog.findByText('acme-labs')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Filter/ }));
    const organization = within(screen.getByRole('group', { name: 'organization' }));
    await user.click(organization.getByRole('button', { name: /acme-labs/ }));
    expect(screen.getByText('Retry webhooks')).toBeInTheDocument();
    expect(screen.queryByText('Dark theme')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Remove the organization filter acme-labs' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('Dark theme')).toBeInTheDocument();
  });
});

it.each([
  { name: 'one organization', organizations: { data: [ORGANIZATIONS[0]] } },
  { name: 'none to name, as a forge from before it had them', organizations: {} },
])('asks for no organization when forge has $name', async ({ organizations }) => {
  const user = userEvent.setup();
  forgeWith(organizations, [ticket({ key: 'GM-001', title: 'Dark theme', organization: 'acme' })]);
  renderBoard();
  await fillTicket(user);
  expect(screen.queryByRole('combobox', { name: /GitHub organization/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
  expect(postedTicket()).toEqual({
    title: 'T',
    description: 'D',
    origin: 'ui',
    dod: ['one'],
    status: 'ready',
  });
  // One organization says nothing on a card, and narrows nothing in the filter.
  expect(screen.queryByText('acme')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /Filter/ }));
  expect(screen.queryByRole('group', { name: 'organization' })).not.toBeInTheDocument();
});

it('sends no ticket while forge cannot say which organizations it works with', async () => {
  const user = userEvent.setup();
  vi.mocked(fetch).mockImplementation((url: unknown) =>
    Promise.resolve(
      isOrganizations(url)
        ? new Response(JSON.stringify({ description: 'Internal Server Error' }), { status: 500 })
        : new Response(JSON.stringify(isList(url) ? LIST : reply)),
    ),
  );
  renderBoard();
  await fillTicket(user);
  const panel = within(screen.getByRole('form', { name: 'New ticket' }));
  await waitFor(async () => {
    await user.click(panel.getByRole('button', { name: 'Save to backlog' }));
    expect(panel.getByRole('alert')).toHaveTextContent(
      'Forge did not say which organizations it works with: Internal Server Error',
    );
  });
  expect(postedTicket()).toBeUndefined();
});

it('asks for the organizations again when a ticket is sent after reading them failed', async () => {
  const user = userEvent.setup();
  let isDown = true;
  vi.mocked(fetch).mockImplementation((url: unknown) => {
    if (!isOrganizations(url))
      return Promise.resolve(new Response(JSON.stringify(isList(url) ? LIST : reply)));
    return Promise.resolve(
      isDown
        ? new Response(JSON.stringify({ description: 'Internal Server Error' }), { status: 500 })
        : new Response(JSON.stringify({ data: ORGANIZATIONS })),
    );
  });
  const client = renderBoard();
  await fillTicket(user);
  await waitFor(() => expect(client.getQueryState(['organizations'])?.status).toBe('error'), {
    timeout: 3000,
  });
  isDown = false;
  await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
  // The first click already gives the reason, not that forge has yet to answer.
  expect(screen.getByRole('alert')).toHaveTextContent('Internal Server Error');
  const picker = await screen.findByRole('combobox', { name: /GitHub organization/ });
  expect(screen.getByRole('textbox', { name: /^Title/ })).toHaveValue('T');
  expect(picker).toHaveValue('acme');
  await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
  expect(postedTicket()).toMatchObject({ title: 'T', organization: 'acme' });
});

describe('in a tab left open', () => {
  const KEY = ['organizations'];
  /** Makes what the tab knows of the organizations old enough to be read again. */
  const age = (client: ReturnType<typeof renderBoard>) =>
    act(() => {
      client.setQueryData(KEY, (known: unknown) => known, { updatedAt: Date.now() - 61_000 });
    });

  it('offers a second organization that forge got since', async () => {
    const user = userEvent.setup();
    forgeWith({ data: [ORGANIZATIONS[0]] });
    const client = renderBoard();
    await waitFor(() => expect(client.getQueryData(KEY)).toHaveLength(1));
    forgeWith({ data: ORGANIZATIONS });
    age(client);
    await user.click(await screen.findByRole('button', { name: 'New ticket' }));
    expect(await screen.findByRole('combobox', { name: /GitHub organization/ })).toHaveValue(
      'acme',
    );
  });

  it('still sends a ticket with its organization picked when reading them again fails', async () => {
    const user = userEvent.setup();
    forgeWith({ data: ORGANIZATIONS });
    const client = renderBoard();
    await waitFor(() => expect(client.getQueryData(KEY)).toHaveLength(2));
    vi.mocked(fetch).mockImplementation((url: unknown) =>
      Promise.resolve(
        isOrganizations(url)
          ? new Response('{}', { status: 500 })
          : new Response(JSON.stringify(isList(url) ? LIST : reply)),
      ),
    );
    age(client);
    await fillTicket(user);
    await waitFor(() => expect(client.getQueryState(KEY)?.status).toBe('error'), { timeout: 3000 });
    await user.selectOptions(
      screen.getByRole('combobox', { name: /GitHub organization/ }),
      'acme-labs',
    );
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    expect(postedTicket()).toMatchObject({ organization: 'acme-labs' });
  });
});

it("shows forge's refusal, and keeps what was typed when the panel closes", async () => {
  const user = userEvent.setup();
  renderBoard();
  await user.click(await screen.findByRole('button', { name: 'New ticket' }));
  await write(user);
  const answer = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation((url, init) =>
    init?.method === 'POST'
      ? Promise.resolve(new Response(JSON.stringify({ description: 'Not now' }), { status: 400 }))
      : answer(url, init),
  );
  await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Not now');
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
  await user.keyboard('n');
  expect(await screen.findByRole('textbox', { name: /^Title/ })).toHaveValue('T');
});

describe('while forge has yet to answer', () => {
  const GATE = { id: 'g2', kind: 'plan_approval', created: '2026-12-08T10:15:00.000Z' } as const;
  const PLANNED: TicketSummary = { ...TICKETS[1]!, gate: GATE };
  const READ_PLANNED: Ticket = { ...PLANNED, artifacts: [PLAN], gates: [], runs: [] };
  const LONG_ENOUGH_TO_RETRY = { timeout: 4_000 };
  const json = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), { status });

  const listOf = (...changed: TicketSummary[]): Response => {
    const data = TICKETS.map((t) => changed.find(({ id }) => id === t.id) ?? t);
    return json({ ...LIST, data });
  };

  type Answer = Response | Promise<Response> | undefined;

  /** Answers some requests in its own way, and leaves the rest as they were. */
  function answering(route: (url: string, method?: string) => Answer): void {
    const rest = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(
      async (url, init) => (await route(String(url), init?.method)) ?? rest(url, init),
    );
  }

  /** An answer that comes when the test says so. */
  function held() {
    let answer!: (response: Response) => void;
    const response = new Promise<Response>((resolve) => (answer = resolve));

    return { response, answer: (r: Response) => act(async () => answer(r)) };
  }

  const isTicket = (url: string, id: string): boolean => url.endsWith(`/v1/tickets/${id}`);
  const posts = () => writes().filter(({ method }) => method === 'POST');

  it('says a decision was sent when the list loses the gate before the ticket is read', async () => {
    const user = userEvent.setup();
    const read = held();
    let isDecided = false;
    answering((url, method) => {
      if (method === 'PATCH') {
        isDecided = true;
        return json({});
      }

      if (isList(url))
        return isDecided
          ? listOf({ ...PLANNED, gate: undefined, status: 'in_progress' })
          : listOf(PLANNED);

      if (isTicket(url, 'GM-002')) return isDecided ? read.response : json(READ_PLANNED);

      return undefined;
    });

    renderBoard('/?ticket=GM-002&plan=1');
    const reader = within(await screen.findByRole('region', { name: 'Plan for GM-002' }));
    await user.type(
      await reader.findByRole('textbox', { name: 'Comment on the whole plan' }),
      'Shorter',
    );

    await user.click(reader.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(toastText()).toBe('GM-002: changes requested on the plan.'));
    await waitFor(() => expect(address()).toBe(''));
    expect(await screen.findByText('Planning…')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Retry webhooks/ }));
    const panel = await openTicket();
    expect(panel.getByText('The plan')).toBeInTheDocument();
    expect(panel.queryByText(/not sent/)).toBeNull();
  });

  it.each([
    {
      how: 'success',
      answer: () => json({}),
      said: 'GM-004 moved to Done.',
    },
    {
      how: 'refusal',
      answer: () => json({ description: 'The gate is already decided' }, 409),
      said: 'GM-004: The gate is already decided',
    },
  ])(
    'says the $how of a merge whose panel was closed, and leaves the next ticket open',
    async ({ answer, said }) => {
      const user = userEvent.setup();
      const patch = held();
      reply = TICKETS[3]!;
      answering((_, method) => (method === 'PATCH' ? patch.response : undefined));
      renderBoard('/?ticket=GM-004');
      await merge(user, await openTicket());
      await user.keyboard('{Escape}');
      await user.click(screen.getByRole('button', { name: /Dark theme/ }));
      reply = { ...TICKETS[3]!, station: 'deploy', status: 'done' };
      await patch.answer(answer());
      await waitFor(() => expect(toastText()).toBe(said));
      expect(address()).toBe('?ticket=GM-001');
    },
  );

  it('says how a merge went on another page too, and stays there', async () => {
    const user = userEvent.setup();
    const patch = held();
    reply = TICKETS[3]!;
    answering((_, method) => (method === 'PATCH' ? patch.response : undefined));
    renderBoard('/?ticket=GM-004');
    const panel = await openTicket();
    await merge(user, panel);
    await user.click(panel.getByRole('link', { name: 'Open full ticket' }));
    reply = { ...TICKETS[3]!, station: 'deploy', status: 'done' };
    await patch.answer(json({}));
    await waitFor(() => expect(toastText()).toBe('GM-004 moved to Done.'));
    expect(screen.getByText('the ticket page')).toBeInTheDocument();
  });

  it('does not take a decision twice when its ticket is opened again', async () => {
    const user = userEvent.setup();
    const patch = held();
    reply = TICKETS[3]!;
    answering((_, method) => (method === 'PATCH' ? patch.response : undefined));
    renderBoard('/?ticket=GM-004');
    await merge(user, await openTicket());
    await user.click(screen.getByRole('button', { name: /Dark theme/ }));
    await user.click(screen.getByRole('button', { name: /Rate limit the API/ }));
    const panel = await openTicket();
    expect(panel.getByRole('button', { name: 'Approve and merge' })).toBeDisabled();
    await patch.answer(json({ description: 'Not now' }, 409));
    expect(await panel.findByRole('alert')).toHaveTextContent('Not now');
    expect(toastText()).toBe('GM-004: Not now');
  });

  it('creates a ticket once, also when its panel is closed and opened meanwhile', async () => {
    const user = userEvent.setup();
    const post = held();
    answering((_, method) => (method === 'POST' ? post.response : undefined));
    renderBoard();
    await user.click(await screen.findByRole('button', { name: 'New ticket' }));
    await write(user);
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'New ticket' }));
    expect(await screen.findByRole('button', { name: 'Save to backlog' })).toBeDisabled();
    await user.keyboard('{Control>}{Enter}{/Control}');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
    await post.answer(json(TICKETS[0]));
    await waitFor(() => expect(toastText()).toBe('GM-001 saved to the backlog.'));
    expect(posts()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'New ticket' }));
    expect(await screen.findByRole('textbox', { name: /^Title/ })).toHaveValue('');
  });

  it('keeps unsent words while the person is on another page', async () => {
    const user = userEvent.setup();
    answering((url) => {
      if (isList(url)) return listOf(PLANNED);

      return isTicket(url, 'GM-002') ? json(READ_PLANNED) : undefined;
    });

    renderBoard('/?ticket=GM-002&plan=1');
    const note = { name: 'Comment on the whole plan' };
    await user.type(await screen.findByRole('textbox', note), 'Shorter');
    await user.keyboard('{Escape}');
    await user.click((await openTicket()).getByRole('link', { name: 'Open full ticket' }));
    expect(await screen.findByText('the ticket page')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back in the browser' }));
    await user.click(await (await openTicket()).findByRole('button', { name: /1 not sent/ }));
    expect(await screen.findByRole('textbox', note)).toHaveValue('Shorter');
  });

  it('clears a new ticket when it is created after the person left the board, and sends it once', async () => {
    const user = userEvent.setup();
    const post = held();
    answering((_, method) => (method === 'POST' ? post.response : undefined));
    renderBoard('/?new=1');
    await screen.findByRole('form');
    await write(user);
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    const goTo = (name: string) => user.click(screen.getByRole('button', { name }));
    await goTo('Back in the browser');
    expect(await screen.findByText('the ticket page')).toBeInTheDocument();
    await goTo('Forward in the browser');
    expect(await screen.findByRole('textbox', { name: /^Title/ })).toHaveValue('T');
    expect(screen.getByRole('button', { name: 'Save to backlog' })).toBeDisabled();
    await post.answer(json(TICKETS[0]));
    await waitFor(() => expect(screen.getByRole('textbox', { name: /^Title/ })).toHaveValue(''));
    expect(posts()).toHaveLength(1);
  });

  it('says why a ticket was refused after its panel was closed, and keeps what was typed', async () => {
    const user = userEvent.setup();
    const post = held();
    answering((_, method) => (method === 'POST' ? post.response : undefined));
    renderBoard();
    await user.click(await screen.findByRole('button', { name: 'New ticket' }));
    await write(user);
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await post.answer(json({ description: 'Not now' }, 400));
    await waitFor(() => expect(toastText()).toBe('New ticket: Not now'));
    await user.click(screen.getByRole('button', { name: 'New ticket' }));
    expect(await screen.findByRole('textbox', { name: /^Title/ })).toHaveValue('T');
  });

  it.each([
    { how: 'closed', next: '', card: undefined },
    { how: 'left for another', next: '?ticket=GM-002', card: /Retry webhooks/ },
  ])('says a ticket started after its panel was $how', async ({ next, card }) => {
    const user = userEvent.setup();
    const patch = held();
    answering((_, method) => (method && method !== 'GET' ? patch.response : undefined));
    renderBoard('/?ticket=GM-001');
    await user.click((await openTicket()).getByRole('button', { name: 'Start ticket' }));
    await user.keyboard('{Escape}');
    reply = { ...TICKETS[1]!, runs: [] };
    if (card) await user.click(screen.getByRole('button', { name: card }));
    await patch.answer(json({ ...TICKETS[0]!, station: 'plan', status: 'in_progress' }));
    await waitFor(() => expect(toastText()).toMatch(/^GM-001/));
    expect(address()).toBe(next);
  });

  it("keeps one gate's decision and its refusal off another ticket", async () => {
    const user = userEvent.setup();
    const other: TicketSummary = {
      ...TICKETS[4]!,
      status: 'waiting',
      gate: { ...TICKETS[3]!.gate!, id: 'g5' },
    };

    const patch = held();
    reply = TICKETS[3]!;
    answering((url, method) => {
      if (method === 'PATCH') return patch.response;

      return isList(url) ? listOf(other) : undefined;
    });

    renderBoard('/?ticket=GM-004');
    await merge(user, await openTicket());
    await user.click(screen.getByRole('button', { name: /API keys/ }));
    const panel = await openTicket();
    expect(panel.getByRole('heading', { name: 'API keys' })).toBeInTheDocument();
    expect(panel.getByRole('button', { name: 'Approve and merge' })).toBeEnabled();
    await patch.answer(json({ description: 'Not now' }, 409));
    await waitFor(() => expect(toastText()).toBe('GM-004: Not now'));
    expect(panel.queryByText('Not now')).toBeNull();
  });

  it('keeps the ticket open when forge takes the approve and the merge then fails', async () => {
    const user = userEvent.setup();
    reply = TICKETS[3]!;
    answering((_, method) => (method === 'PATCH' ? json({}) : undefined));
    renderBoard('/?ticket=GM-004');
    const panel = await openTicket();
    const failed = {
      repository: 'example/api',
      number: 7,
      url: '',
      merge_error: 'It has conflicts',
    };

    reply = { ...TICKETS[3]!, pull_requests: [failed] };
    await merge(user, panel);
    await waitFor(() => expect(toastText()).toMatch(/It has conflicts$/));
    expect(address()).toBe('?ticket=GM-004');
  });

  /** GM-004 as the list has it: example/web kept an old merge error. */
  const toListed = (pull: Partial<PullRequest>): TicketSummary => ({
    ...TICKETS[3]!,
    pull_requests: [
      {
        repository: 'example/web',
        number: 9,
        url: 'https://github.com/example/web/pull/9',
        merge_error: 'old',
      },
      {
        repository: 'example/api',
        number: 7,
        url: 'https://github.com/example/api/pull/7',
        ...pull,
      },
    ],
  });

  /** The same one read on its own: its last approval was for example/api alone. */
  const toRead = (listed: TicketSummary, runs: RunSummary[]): typeof reply => ({
    ...listed,
    runs,
    gates: [
      {
        id: 'g3',
        kind: 'code_review',
        status: 'approved',
        created: '2026-12-08T10:00:00.000Z',
        decided: '2026-12-08T10:13:00.000Z',
        pull_requests: [{ repository: 'example/api', number: 7 }],
      },
      { ...listed.gate!, status: 'open' },
    ],
  });

  const MERGED: Partial<PullRequest> = { merged: '2026-12-08T10:14:00.000Z' };
  const LATER: RunSummary = {
    id: 'r2',
    station: 'review',
    status: 'succeeded',
    attempt: 1,
    created: '2026-12-08T10:14:00.000Z',
  };

  it.each<{ name: string; pull: Partial<PullRequest>; runs: RunSummary[]; said: string }>([
    {
      name: 'warns of no failed merge once what was approved merged',
      pull: MERGED,
      runs: [],
      said: 'A merge can’t be undone.',
    },
    {
      name: 'says why the merge of what was approved failed',
      pull: { merge_error: 'CI failed' },
      runs: [],
      said: 'The merge failed: CI failed. Fix it on GitHub, then approve again.',
    },
    {
      name: 'counts every error again after a newer run',
      pull: MERGED,
      runs: [LATER],
      said: 'The merge failed: old. Fix it on GitHub, then approve again.',
    },
  ])('$name, with an old error on another', async ({ pull, runs, said }) => {
    const listed: TicketSummary = toListed(pull);
    reply = toRead(listed, runs);
    answering((url) => (isList(url) ? listOf(listed) : undefined));
    renderBoard('/?ticket=GM-004');
    const panel = await openTicket();
    expect(await panel.findByText(said)).toBeInTheDocument();
  });

  it('locks a new ticket while it is sent, and gives it back when refused', async () => {
    const user = userEvent.setup();
    const post = held();
    answering((_, method) => (method === 'POST' ? post.response : undefined));
    renderBoard();
    await user.click(await screen.findByRole('button', { name: 'New ticket' }));
    await write(user);
    const title = screen.getByRole('textbox', { name: /^Title/ });
    const description = screen.getByRole('textbox', { name: /^Description/ });
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    expect(title).toHaveAttribute('readonly');
    expect(description.closest('[inert]')).not.toBeNull();
    await post.answer(json({ description: 'Not now' }, 400));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not now');
    expect(title).not.toHaveAttribute('readonly');
    expect(description.closest('[inert]')).toBeNull();
  });

  it('locks the changes asked for on the code while they are sent', async () => {
    const user = userEvent.setup();
    const patch = held();
    reply = TICKETS[3]!;
    answering((_, method) => (method === 'PATCH' ? patch.response : undefined));
    renderBoard('/?ticket=GM-004');
    const panel = await openTicket();
    await user.click(panel.getByRole('button', { name: 'Request changes' }));
    const changes = panel.getByRole('textbox', { name: 'What to change' });
    await user.type(changes, 'Add a test');
    await user.click(panel.getByRole('button', { name: 'Send' }));
    await user.type(changes, ' and more');
    expect(changes).toHaveValue('Add a test');
    await patch.answer(json({ description: 'Not now' }, 409));
    await user.type(changes, ' and more');
    expect(changes).toHaveValue('Add a test and more');
  });

  it('locks the comments on a plan while they are sent', async () => {
    const user = userEvent.setup();
    const patch = held();
    answering((url, method) => {
      if (method === 'PATCH') return patch.response;
      if (isList(url)) return listOf(PLANNED);

      return isTicket(url, 'GM-002') ? json(READ_PLANNED) : undefined;
    });

    renderBoard('/?ticket=GM-002&plan=1');
    const reader = within(await screen.findByRole('region', { name: 'Plan for GM-002' }));
    fireEvent.pointerOver(await reader.findByText('One per wait.'));
    await user.click(reader.getByRole('button', { name: 'Comment on this part' }));
    const comment = reader.getByRole('textbox', { name: 'Your comment on line 7' });
    const note = reader.getByRole('textbox', { name: 'Comment on the whole plan' });
    await user.type(comment, 'Two');
    await user.click(reader.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    await user.type(note, 'Shorter');
    expect(note).toHaveValue('');
    const saved = reader.getByText('Two');
    expect(saved.closest('[inert]')).not.toBeNull();
    expect(reader.queryByRole('button', { name: 'Comment on this part' })).toBeNull();
    await patch.answer(json({ description: 'Not now' }, 409));
    await user.type(note, 'Shorter');
    expect(note).toHaveValue('Shorter');
    expect(saved.closest('[inert]')).toBeNull();
  });

  it('says what a rejection does, not why the decision before it was refused', async () => {
    const user = userEvent.setup();
    reply = TICKETS[3]!;
    answering((_, method) =>
      method === 'PATCH' ? json({ description: 'Not now' }, 409) : undefined,
    );

    renderBoard('/?ticket=GM-004');
    const panel = await openTicket();
    await merge(user, panel);
    expect(await panel.findByRole('alert')).toHaveTextContent('Not now');
    await user.click(panel.getByRole('button', { name: 'Reject' }));
    expect(panel.getByText('This cancels the ticket.')).toBeInTheDocument();
    expect(panel.queryByText('Not now')).toBeNull();
    await user.click(panel.getByRole('button', { name: 'Yes, reject' }));
    expect(await panel.findByRole('alert')).toHaveTextContent('Not now');
  });

  it('keeps saying why a ticket cannot be read while it asks again', async () => {
    const user = userEvent.setup();
    const again = held();
    let isAsked = false;
    answering((url) => {
      if (!isTicket(url, 'GM-001')) return undefined;

      return isAsked ? again.response : json({ description: 'Forge is down' }, 500);
    });

    renderBoard('/?ticket=GM-001');
    const panel = await openTicket();
    const problem = await panel.findByText('Forge is down', {}, LONG_ENOUGH_TO_RETRY);
    isAsked = true;
    await user.click(panel.getByRole('button', { name: 'Try again' }));
    expect(panel.getByRole('button', { name: 'Trying…' })).toBeDisabled();
    // NOTE: the same element with the button outside it, so a screen reader says it once.
    expect(panel.getByRole('alert')).toBe(problem);
    await again.answer(json({ ...TICKETS[0]!, runs: [] }));
    await waitFor(() => expect(panel.queryByRole('alert')).toBeNull());
  });

  it('says in the plan that its ticket cannot be read again, with a retry', async () => {
    const user = userEvent.setup();
    let isDown = false;
    answering((url) => {
      if (isList(url)) return listOf(PLANNED);
      if (!isTicket(url, 'GM-002')) return undefined;

      return isDown ? json({ description: 'Forge is down' }, 500) : json(READ_PLANNED);
    });

    const client = renderBoard('/?ticket=GM-002&plan=1');
    const reader = within(await screen.findByRole('region', { name: 'Plan for GM-002' }));
    await user.type(
      await reader.findByRole('textbox', { name: 'Comment on the whole plan' }),
      'Shorter',
    );

    isDown = true;
    await act(() => client.invalidateQueries({ queryKey: ['tickets', 'GM-002'] }));
    expect(await reader.findByRole('alert')).toHaveTextContent('Forge is down');
    const note = reader.getByRole('textbox', { name: 'Comment on the whole plan' });
    expect(reader.getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(reader.getByText(/has to be read before a decision/)).toBeInTheDocument();
    await user.type(note, ', please');
    isDown = false;
    await user.click(reader.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(reader.queryByRole('alert')).toBeNull());
    expect(note).toBeInTheDocument();
    expect(note).toHaveValue('Shorter, please');
    expect(reader.getByRole('button', { name: 'Send' })).toBeEnabled();
  });

  it('keeps the changes asked for on screen when a ticket without a plan cannot be read again', async () => {
    const user = userEvent.setup();
    let isDown = false;
    answering((url) => {
      if (isList(url)) return listOf(PLANNED);
      if (!isTicket(url, 'GM-002')) return undefined;

      return isDown ? json({}, 500) : json({ ...READ_PLANNED, artifacts: [] });
    });

    const client = renderBoard('/?ticket=GM-002');
    const panel = await openTicket();
    await user.click(await panel.findByRole('button', { name: 'Request changes' }));
    const field = panel.getByRole('textbox', { name: 'What to change' });
    await user.type(field, 'Write a plan');
    isDown = true;
    await act(() => client.invalidateQueries({ queryKey: ['tickets', 'GM-002'] }));
    expect(await panel.findByText(/has to be read before a decision/)).toBeInTheDocument();
    expect(field).toHaveValue('Write a plan');
    expect(field).toHaveFocus();
    expect(panel.getByRole('button', { name: 'Send' })).toBeDisabled();
  });

  it('offers no decision on a plan read before its ticket was opened again', async () => {
    const user = userEvent.setup();
    const again = held();
    let isAgain = false;
    answering((url) => {
      if (isList(url)) return listOf(PLANNED);
      if (!isTicket(url, 'GM-002')) return undefined;

      return isAgain ? again.response : json(READ_PLANNED);
    });

    renderBoard('/?ticket=GM-002');
    await (await openTicket()).findByRole('button', { name: 'Approve' });
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('complementary', { name: 'Open ticket' })).toBeNull(),
    );

    isAgain = true;
    await user.click(screen.getByRole('button', { name: /Retry webhooks/ }));
    const panel = await openTicket();
    expect(panel.getByRole('button', { name: 'The plan' })).toBeInTheDocument();
    expect(panel.queryByRole('button', { name: 'Approve' })).toBeNull();
    await again.answer(json(READ_PLANNED));
    expect(await panel.findByRole('button', { name: 'Approve' })).toBeEnabled();
  });

  it('keeps the decision on a plan while its ticket is read in the background', async () => {
    const again = held();
    let isAgain = false;
    answering((url) => {
      if (isList(url)) return listOf(PLANNED);
      if (!isTicket(url, 'GM-002')) return undefined;

      return isAgain ? again.response : json(READ_PLANNED);
    });

    const client = renderBoard('/?ticket=GM-002');
    const approve = await (await openTicket()).findByRole('button', { name: 'Approve' });
    isAgain = true;
    act(() => void client.invalidateQueries({ queryKey: ['tickets', 'GM-002'] }));
    await waitFor(() => expect(client.isFetching({ queryKey: ['tickets', 'GM-002'] })).toBe(1));
    expect(approve).toBeInTheDocument();
    await again.answer(json(READ_PLANNED));
    expect(approve).toBeEnabled();
  });

  it('says a ticket at the plan gate has no plan, and still takes the decision', async () => {
    answering((url) => {
      if (isList(url)) return listOf(PLANNED);

      return isTicket(url, 'GM-002') ? json({ ...READ_PLANNED, artifacts: [] }) : undefined;
    });

    renderBoard('/?ticket=GM-002');
    const panel = await openTicket();
    await waitFor(() => expect(panel.getByRole('button', { name: 'Approve' })).toBeEnabled());
    expect(panel.getByText(/There is no plan/)).toBeInTheDocument();
    expect(panel.queryByText('The build starts right away.')).toBeNull();
  });

  it('drops the refusal of an approve once changes are asked for instead', async () => {
    const user = userEvent.setup();
    reply = TICKETS[3]!;
    answering((_, method) =>
      method === 'PATCH' ? json({ description: 'Not now' }, 409) : undefined,
    );

    renderBoard('/?ticket=GM-004');
    const panel = await openTicket();
    await merge(user, panel);
    expect(await panel.findByRole('alert')).toHaveTextContent('Not now');
    await user.click(panel.getByRole('button', { name: 'Request changes' }));
    expect(panel.queryByText('Not now')).toBeNull();
    await user.type(panel.getByRole('textbox', { name: 'What to change' }), 'Add a test');
    await user.click(panel.getByRole('button', { name: 'Send' }));
    expect(await panel.findByRole('alert')).toHaveTextContent('Not now');
  });

  it('reads a plan again when it was edited in place', async () => {
    let plan = { ...PLAN, content: PLAN_TEXT };
    answering((url) => {
      if (isList(url)) return listOf(PLANNED);
      if (url.includes('/v1/artifacts/')) return json(plan);

      return isTicket(url, 'GM-002') ? json({ ...READ_PLANNED, artifacts: [plan] }) : undefined;
    });

    const client = renderBoard('/?ticket=GM-002&plan=1');
    const reader = within(await screen.findByRole('region', { name: 'Plan for GM-002' }));
    expect(await reader.findByText('One per wait.')).toBeInTheDocument();
    plan = { ...plan, content: '# Tests\n\nTwo per wait.', modified: '2026-12-09T10:15:00.000Z' };
    await act(() => client.invalidateQueries({ queryKey: ['tickets', 'GM-002'] }));
    expect(await reader.findByText('Two per wait.')).toBeInTheDocument();
    expect(reader.queryByText('One per wait.')).toBeNull();
  });

  it('keeps the comments when a newer plan arrives, apart from it, and says so', async () => {
    const user = userEvent.setup();
    let plan = { ...PLAN, content: PLAN_TEXT };
    let listed: TicketSummary = PLANNED;
    answering((url) => {
      if (isList(url)) return listOf(listed);
      if (url.includes('/v1/artifacts/')) return json(plan);

      return isTicket(url, 'GM-002')
        ? json({ ...READ_PLANNED, ...listed, artifacts: [plan] })
        : undefined;
    });

    const client = renderBoard('/?ticket=GM-002&plan=1');
    const reader = within(await screen.findByRole('region', { name: 'Plan for GM-002' }));
    fireEvent.pointerOver(await reader.findByText('One per wait.'));
    await user.click(reader.getByRole('button', { name: 'Comment on this part' }));
    await user.type(reader.getByRole('textbox', { name: 'Your comment on line 7' }), 'Two');
    const note = reader.getByRole('textbox', { name: 'Comment on the whole plan' });
    await user.type(note, 'Shorter');
    plan = { ...PLAN, id: 'plan-2', content: '# Tests\n\nThree per wait.' };
    listed = { ...PLANNED, gate: { ...GATE, id: 'g3' } };
    await act(() => client.invalidateQueries({ queryKey: ['tickets'] }));
    expect(await reader.findByText('Three per wait.')).toBeInTheDocument();
    const earlier = within(reader.getByRole('region', { name: 'Earlier versions' }));
    expect(earlier.getByRole('textbox', { name: /^Your comment/ })).toHaveValue('Two');
    expect(earlier.getByText('One per wait.')).toBeInTheDocument();
    expect(note).toHaveValue('Shorter');
    expect(note).toHaveFocus();
    expect(reader.getByText(/^The plan changed after some of the comments/)).toBeInTheDocument();
    await user.click(reader.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(writes()).toMatchObject([
        { body: { artifact_id: 'plan-1', start_line: 7, body: 'Two' } },
        {
          url: '/api/v1/gates/g3',
          body: { status: 'changes_requested', comment: 'Shorter' },
        },
      ]),
    );
  });

  it.each([
    {
      what: 'is a link',
      canApprove: true,
      content: () => json({ ...PLAN, content: 'https://example.com/plan' }),
    },
    {
      what: 'could not be read',
      canApprove: false,
      content: () => json({ description: 'Gone' }, 404),
    },
  ])('takes changes to a plan that $what', async ({ canApprove, content }) => {
    const user = userEvent.setup();
    answering((url) => {
      if (isList(url)) return listOf(PLANNED);
      if (url.includes('/v1/artifacts/')) return content();

      return isTicket(url, 'GM-002') ? json(READ_PLANNED) : undefined;
    });

    renderBoard('/?ticket=GM-002');
    await user.click(await (await openTicket()).findByRole('button', { name: 'Request changes' }));
    const reader = within(await screen.findByRole('region', { name: 'Plan for GM-002' }));
    const shown = canApprove ? 'example.com' : 'Gone';
    expect(await reader.findByText(shown, {}, LONG_ENOUGH_TO_RETRY)).toBeInTheDocument();
    expect(reader.getByRole<HTMLButtonElement>('button', { name: 'Approve' }).disabled).toBe(
      !canApprove,
    );
    await user.type(reader.getByRole('textbox', { name: 'Comment on the whole plan' }), 'Shorter');
    await user.click(reader.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(writes()).toMatchObject([
        { body: { status: 'changes_requested', comment: 'Shorter' } },
      ]),
    );
  });

  it.each([
    { from: 'its card', url: '/', name: 'Review plan of GM-002' },
    { from: 'the ticket beside the board', url: '/?ticket=GM-002', name: 'Review plan' },
  ])('opens the plan to comment on from $from', async ({ url, name }) => {
    const user = userEvent.setup();
    answering((asked) => {
      if (isList(asked)) return listOf(PLANNED);

      return isTicket(asked, 'GM-002') ? json(READ_PLANNED) : undefined;
    });

    renderBoard(url);
    await user.click(await screen.findByRole('button', { name }));
    const reader = within(await screen.findByRole('region', { name: 'Plan for GM-002' }));
    expect(
      await reader.findByRole('textbox', { name: 'Comment on the whole plan' }),
    ).toBeInTheDocument();
    expect(address()).toBe('?ticket=GM-002&plan=1');
  });

  it('opens the code review from its card', async () => {
    const user = userEvent.setup();
    reply = { ...TICKETS[3]!, artifacts: [], gates: [], runs: [] };
    renderBoard();
    await user.click(await screen.findByRole('button', { name: 'Review code of GM-004' }));
    expect(await screen.findByRole('dialog', { name: /GM-004/ })).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it('says a ticket cannot be read, with a retry, and offers no decision on its plan', async () => {
    const user = userEvent.setup();
    let isDown = true;
    answering((url) => {
      if (isList(url)) return listOf(PLANNED);
      if (!isTicket(url, 'GM-002')) return undefined;

      return isDown ? json({ description: 'Forge is down' }, 500) : json(READ_PLANNED);
    });

    renderBoard('/?ticket=GM-002');
    const panel = await openTicket();
    expect(await panel.findByText('Forge is down', {}, LONG_ENOUGH_TO_RETRY)).toBeInTheDocument();
    expect(panel.queryByRole('button', { name: /Approve|Reject|Request/ })).toBeNull();
    isDown = false;
    await user.click(panel.getByRole('button', { name: 'Try again' }));
    expect(await panel.findByRole('button', { name: 'Approve' })).toBeEnabled();
    expect(panel.queryByText('Forge is down')).toBeNull();
  });

  it.each([
    { what: 'is on its way', shown: 'Plan', content: () => new Promise<Response>(() => {}) },
    { what: 'could not be read', shown: 'Gone', content: () => json({ description: 'Gone' }, 404) },
    {
      what: 'is a link',
      shown: 'Plan',
      content: () => json({ ...PLAN, content: 'https://example.com/plan' }),
    },
  ])(
    'closes the plan on Escape when it $what, and gives the focus back',
    async ({ shown, content }) => {
      const user = userEvent.setup();
      answering((url) => {
        if (isList(url)) return listOf(PLANNED);
        if (url.includes('/v1/artifacts/')) return content();

        return isTicket(url, 'GM-002') ? json(READ_PLANNED) : undefined;
      });

      renderBoard('/?ticket=GM-002');
      const opener = await (await openTicket()).findByRole('button', { name: 'The plan' });
      await user.click(opener);
      const reader = within(await screen.findByRole('region', { name: 'Plan for GM-002' }));
      expect(await reader.findByText(shown, {}, LONG_ENOUGH_TO_RETRY)).toBeInTheDocument();
      await user.keyboard('{Escape}');
      expect(address()).toBe('?ticket=GM-002');
      await waitFor(() => expect(opener).toHaveFocus());
    },
  );

  it('keeps the board still under an open plan, and the plan open under a dialog', async () => {
    const user = userEvent.setup();
    answering((url) => {
      if (isList(url)) return listOf(PLANNED);

      return isTicket(url, 'GM-002') ? json(READ_PLANNED) : undefined;
    });

    renderBoard('/?ticket=GM-002&plan=1');
    const reader = await screen.findByRole('region', { name: 'Plan for GM-002' });
    expect(screen.getByRole('searchbox', { hidden: true }).closest('[inert]')).not.toBeNull();
    expect(reader.closest('[inert]')).toBeNull();
    await user.keyboard('f');
    expect(screen.queryByRole('dialog', { hidden: true })).toBeNull();
    await user.keyboard('/');
    expect(screen.getByRole('searchbox', { hidden: true })).not.toHaveFocus();
    await user.keyboard('nv');
    expect(address()).toBe('?ticket=GM-002&plan=1');
    const dialog = document.body.appendChild(document.createElement('dialog'));
    dialog.showModal();
    await user.keyboard('{Escape}');
    expect(address()).toBe('?ticket=GM-002&plan=1');
    dialog.remove();
    await user.keyboard('{Escape}');
    expect(address()).toBe('?ticket=GM-002');
  });

  it('opens the plan attached last, which forge builds, also when another was written later', async () => {
    const user = userEvent.setup();
    const older = {
      ...PLAN,
      id: 'plan-0',
      name: 'The older plan',
      created: '2026-12-01T10:15:00.000Z',
    };

    answering((url) => {
      if (isList(url)) return listOf(PLANNED);

      return isTicket(url, 'GM-002')
        ? json({ ...READ_PLANNED, artifacts: [PLAN, older] })
        : undefined;
    });

    renderBoard('/?ticket=GM-002');
    await user.click(await (await openTicket()).findByRole('button', { name: 'The older plan' }));
    expect(await screen.findByRole('region', { name: 'Plan for GM-002' })).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toContain('/api/v1/artifacts/plan-0');
  });

  describe('on a plan with tasks', () => {
    const URL: string = '/api/v1/gates/g2';
    const SPLIT: string = 'Approve and split';
    const AS_ONE: string = 'Build as one';
    const LATE: string =
      'Forge did not answer in 120 seconds. It may have gone through. Check before you try again.';

    const WITH_TASKS: Partial<Ticket> = { proposed_parts: proposedTasks() };

    interface Opened {
      user: ReturnType<typeof userEvent.setup>;
      panel: Within;
    }

    const openPlanned = async (
      over: Partial<Ticket> = WITH_TASKS,
      { comments = [], decided }: { comments?: PlanComment[]; decided?: () => Response } = {},
    ): Promise<Opened> => {
      const user = userEvent.setup();
      answering((url, method) => {
        if (method === 'PATCH') {
          const response: Response | undefined = decided?.();

          return response;
        }

        if (isList(url)) return listOf({ ...PLANNED, ...over });

        return isTicket(url, 'GM-002') ? json({ ...READ_PLANNED, ...over }) : undefined;
      });

      stubPlanComments(...comments);
      renderBoard('/?ticket=GM-002');
      const panel: Within = await openTicket();
      const approve: HTMLElement = await panel.findByRole('button', { name: /^Approve/ });
      await waitFor(() => expect(approve).toBeEnabled());

      return { user, panel };
    };

    const press = ({ user, panel }: Opened, name: string): Promise<void> =>
      user.click(panel.getByRole('button', { name }));

    it('lists the tasks and offers the three choices', async () => {
      const { panel }: Opened = await openPlanned();
      const list: Within = within(panel.getByRole('list', { name: 'Tasks' }));
      expect(list.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual([
        '1apiStore the retriesstarts now',
        '2webShow the retrieswaits for 1',
        '3api, webTurn it on for everyonestart by hand',
      ]);

      expect(panel.getByRole('button', { name: AS_ONE })).toBeEnabled();
      expect(panel.getByRole('button', { name: 'Request changes' })).toBeEnabled();
      expect(panel.getByText('Split it into 3 tasks, or build it as one.')).toBeInTheDocument();
    });

    it.each([
      { label: SPLIT, split: true, said: 'plan approved and split into tasks' },
      { label: AS_ONE, split: false, said: 'plan approved, to build as one' },
    ])('sends $label, by keyboard alone', async ({ label, split, said }) => {
      const { user, panel }: Opened = await openPlanned();
      act(() => panel.getByRole('button', { name: label }).focus());
      await user.keyboard('{Enter}');
      await waitFor(() => expect(toastText()).toBe(`GM-002: ${said}.`));
      expect(writes()).toEqual([
        { url: URL, method: 'PATCH', body: { status: 'approved', split } },
      ]);
    });

    it.each([
      { label: SPLIT, sure: 'Yes, split', split: true },
      { label: AS_ONE, sure: 'Yes, build as one', split: false },
    ])('asks twice for $label with comments unsent', async ({ label, sure, split }) => {
      const opened: Opened = await openPlanned(undefined, { comments: [planComment()] });
      const { panel }: Opened = opened;
      await press(opened, label);
      expect(panel.getByRole('button', { name: 'Not yet' })).toHaveFocus();
      expect(panel.queryByRole('button', { name: AS_ONE })).toBeNull();
      await press(opened, 'Not yet');
      expect(panel.getByRole('button', { name: AS_ONE })).toBeInTheDocument();
      await press(opened, label);
      fireEvent.click(panel.getByRole('button', { name: sure }), { detail: 2 });
      expect(writes()).toEqual([]);
      await press(opened, sure);
      await waitFor(() =>
        expect(writes()).toEqual([
          { url: URL, method: 'PATCH', body: { status: 'approved', split } },
        ]),
      );
    });

    it('sends the changes asked for without a split, on a ticket whose plan cannot be read', async () => {
      const opened: Opened = await openPlanned({ ...WITH_TASKS, artifacts: [] });
      const { user, panel }: Opened = opened;
      await press(opened, 'Request changes');
      expect(panel.queryByRole('button', { name: AS_ONE })).toBeNull();
      await user.type(panel.getByRole('textbox', { name: 'What to change' }), 'Shorter');
      await press(opened, 'Send');
      const body: DecideGate = { status: 'changes_requested', comment: 'Shorter' };
      await waitFor(() => expect(writes()).toEqual([{ url: URL, method: 'PATCH', body }]));
    });

    it.each([
      { status: 400, description: 'split is required' },
      { status: 409, description: 'Gate g2 was already decided' },
    ])('says why forge refused with a $status, to be sent again', async (refusal) => {
      const decided = (): Response => json({ description: refusal.description }, refusal.status);
      const opened: Opened = await openPlanned(undefined, { decided });
      await press(opened, AS_ONE);
      expect(await opened.panel.findByRole('alert')).toHaveTextContent(refusal.description);
      expect(opened.panel.getByRole('button', { name: AS_ONE })).toBeEnabled();
      expect(toastText()).toBe(`GM-002: ${refusal.description}`);
    });

    it('does not say it was split when forge gives no answer', async () => {
      const opened: Opened = await openPlanned();
      const rest: typeof fetch = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation((url, init) =>
        init?.method
          ? Promise.reject(new DOMException('Too late', 'TimeoutError'))
          : rest(url, init),
      );

      await press(opened, SPLIT);
      expect(await opened.panel.findByRole('alert')).toHaveTextContent(LATE);
      expect(toastText()).toBe(`GM-002: ${LATE}`);
    });

    it('offers neither approval until the comments are read', async () => {
      answering((url) => {
        if (isList(url)) return listOf({ ...PLANNED, ...WITH_TASKS });

        return isTicket(url, 'GM-002') ? json({ ...READ_PLANNED, ...WITH_TASKS }) : undefined;
      });

      stubPlanComments().refuse.GET = () => new Promise<Response>(() => undefined);
      renderBoard('/?ticket=GM-002');
      const panel: Within = await openTicket();
      expect(await panel.findByRole('button', { name: SPLIT })).toBeDisabled();
      expect(panel.getByRole('button', { name: AS_ONE })).toBeDisabled();
      expect(panel.getByRole('button', { name: 'Reject' })).toBeEnabled();
    });

    it('shows the tasks to a viewer, with nothing to decide', async () => {
      answering((url) => {
        if (isList(url)) return listOf({ ...PLANNED, ...WITH_TASKS });

        return isTicket(url, 'GM-002') ? json({ ...READ_PLANNED, ...WITH_TASKS }) : undefined;
      });

      renderBoard('/?ticket=GM-002', 'viewer');
      const panel: Within = await openTicket();
      expect(panel.getByRole('list', { name: 'Tasks' })).toBeInTheDocument();
      expect(panel.queryByRole('button', { name: /^(Approve|Build as one)/ })).toBeNull();
    });

    it.each<{ name: string; over: Partial<Ticket> }>([
      { name: 'from an older forge', over: {} },
      { name: 'with an empty list', over: { proposed_parts: [] } },
    ])('is as before on a plan without tasks, $name', async ({ over }) => {
      const opened: Opened = await openPlanned(over);
      const { panel }: Opened = opened;
      expect(panel.queryByRole('list', { name: 'Tasks' })).toBeNull();
      expect(panel.queryByRole('button', { name: AS_ONE })).toBeNull();
      expect(panel.getByText('The build starts right away.')).toBeInTheDocument();
      await press(opened, 'Approve');
      await waitFor(() => expect(toastText()).toBe('GM-002: plan approved.'));
      expect(writes()).toEqual([{ url: URL, method: 'PATCH', body: { status: 'approved' } }]);
    });
  });

  describe('with several plans of an agent', () => {
    const day = (d: number): string => `2026-12-0${d}T10:15:00.000Z`;
    const planOf = (d: number): ArtifactSummary => ({
      ...PLAN,
      id: `agent-${d}`,
      name: `Retry webhooks, written on day ${d}`,
      user_id: '*',
      created: day(d),
    });

    const PLANS: ArtifactSummary[] = [planOf(1), planOf(2), planOf(3)];
    const GATES: Gate[] = [
      { ...GATE, id: 'g0', status: 'changes_requested', created: day(1) },
      { ...GATE, id: 'g1', status: 'rejected', created: day(2) },
      { ...GATE, status: 'open' },
    ];

    const openWith = async (artifacts: ArtifactSummary[]) => {
      answering((url) => {
        if (isList(url)) return listOf(PLANNED);

        return isTicket(url, 'GM-002')
          ? json({ ...READ_PLANNED, artifacts, gates: GATES })
          : undefined;
      });

      renderBoard('/?ticket=GM-002');
      const panel = await openTicket();
      const region: HTMLElement = await panel.findByRole('region', { name: 'Artifacts' });
      const scope: Within = within(region);

      return scope;
    };

    const readIds = (): string[] =>
      vi
        .mocked(fetch)
        .mock.calls.map(([url]) => String(url))
        .filter((url) => url.includes('/v1/artifacts/'));

    it('shows the newest, which opens in the reader, and counts the comments on it', async () => {
      const user = userEvent.setup();
      const made = await openWith(PLANS);
      expect(made.getByText('2 older plans')).toBeVisible();
      expect(made.getByText('Plan v1')).not.toBeVisible();
      const newest = made.getByRole('button', { name: /^Plan v3/ });
      expect(newest).toHaveTextContent('needs a person');
      expect(newest).toHaveAttribute('title', PLANS[2]!.name);
      await user.click(newest);
      const reader = within(await screen.findByRole('region', { name: 'Plan for GM-002' }));
      expect(readIds()).toEqual(['/api/v1/artifacts/agent-3']);
      await user.type(
        await reader.findByRole('textbox', { name: 'Comment on the whole plan' }),
        'Shorter',
      );

      expect(made.getByText('1 not sent').closest('button')).toBe(newest);
    });

    it.each([
      { had: 1, row: PLANS[0]!.name, fold: '1 older plan', rows: ['Plan v2', 'Plan v1'] },
      { had: 2, row: 'Plan v2', fold: '2 older plans', rows: ['Plan v3', 'Plan v2', 'Plan v1'] },
    ])('moves the newest of $had into the fold when a newer one arrives', async (arrival) => {
      const { had, row, fold, rows } = arrival;
      let read: Ticket = { ...READ_PLANNED, artifacts: PLANS.slice(0, had), gates: [] };
      answering((url) => {
        if (isList(url)) return listOf(PLANNED);

        return isTicket(url, 'GM-002') ? json(read) : undefined;
      });

      const client = renderBoard('/?ticket=GM-002');
      const panel = await openTicket();
      const region: HTMLElement = await panel.findByRole('region', { name: 'Artifacts' });
      const made: Within = within(region);
      expect(made.getByRole('button', { name: row })).toBeVisible();
      read = { ...read, artifacts: PLANS.slice(0, had + 1) };
      await act(() => client.invalidateQueries({ queryKey: ['tickets', 'GM-002'] }));
      expect(await made.findByText(fold)).toBeVisible();
      const buttons: HTMLElement[] = made.getAllByRole('button', { hidden: true });
      const labels: (string | null)[] = buttons.map(({ textContent }) => textContent);
      expect(labels).toEqual(rows);
      expect(made.getByText('Plan v1')).not.toBeVisible();
    });

    it('opens an older one from the fold in a dialog, with its own content', async () => {
      const user = userEvent.setup();
      const made = await openWith(PLANS);
      await user.click(made.getByText('2 older plans'));
      expect(made.getByText('changes requested')).toBeVisible();
      expect(made.getByText('rejected')).toBeVisible();
      const labels = made.getAllByRole('button').map(({ textContent }) => textContent);
      expect(labels).toEqual(['Plan v3needs a person', 'Plan v2', 'Plan v1']);
      await user.click(made.getByRole('button', { name: 'Plan v1' }));
      expect(await screen.findByRole('dialog', { name: PLANS[0]!.name })).toBeInTheDocument();
      expect(readIds()).toEqual(['/api/v1/artifacts/agent-1']);
    });

    it('opens an older one in the reader when it was attached last, as forge builds that', async () => {
      const user = userEvent.setup();
      const made = await openWith([planOf(2), planOf(1)]);
      await user.click(made.getByText('1 older plan'));
      await user.click(made.getByRole('button', { name: /^Plan v1/ }));
      expect(await screen.findByRole('region', { name: 'Plan for GM-002' })).toBeInTheDocument();
      expect(readIds()).toEqual(['/api/v1/artifacts/agent-1']);
    });

    it('lists a design after the plans, outside the fold', async () => {
      const design: ArtifactSummary = { ...planOf(1), id: 'd1', type: 'design', name: 'Look' };
      const made = await openWith([design, ...PLANS]);
      expect(made.getByRole('button', { name: 'Look' })).toBeVisible();
      const labels = made
        .getAllByRole('button', { hidden: true })
        .map(({ textContent }) => textContent);

      expect(labels).toEqual(['Plan v3needs a person', 'Plan v2', 'Plan v1', 'Look']);
    });

    it('keeps the name of one a person attached last, which opens in the reader', async () => {
      const user = userEvent.setup();
      const made = await openWith([...PLANS.slice(0, 1), PLAN]);
      expect(made.queryByText(/older plan/)).toBeNull();
      expect(made.getByRole('button', { name: PLANS[0]!.name })).toBeVisible();
      await user.click(made.getByRole('button', { name: 'The plan' }));
      expect(await screen.findByRole('region', { name: 'Plan for GM-002' })).toBeInTheDocument();
      expect(readIds()).toEqual(['/api/v1/artifacts/plan-1']);
    });
  });

  it('offers no decision on a plan that was read before its gate opened', async () => {
    const rewritten: TicketSummary = { ...PLANNED, gate: { ...GATE, id: 'g3' } };
    let read: Ticket = READ_PLANNED;
    answering((url) => {
      if (isList(url)) return listOf(rewritten);

      return isTicket(url, 'GM-002') ? json(read) : undefined;
    });

    const client = renderBoard('/?ticket=GM-002&plan=1');
    const reader = within(await screen.findByRole('region', { name: 'Plan for GM-002' }));
    expect(await reader.findByText('One per wait.')).toBeInTheDocument();
    expect(reader.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Reject', hidden: true })).toBeNull();
    read = { ...READ_PLANNED, gate: rewritten.gate };
    await act(() => client.invalidateQueries({ queryKey: ['tickets', 'GM-002'] }));
    expect(await reader.findByRole('button', { name: 'Approve' })).toBeEnabled();
  });
});

it('keeps cards lean: a cue only for what needs attention, and no station track', async () => {
  renderBoard();
  expect((await column('Plan')).getByText('Stopped')).toBeInTheDocument();
  expect((await column('Review')).getByText('Review code')).toBeInTheDocument();
  expect((await column('Build')).getByText('Building…')).toBeInTheDocument();
  expect(screen.queryByRole('img', { name: /Intake:/ })).not.toBeInTheDocument();
});

it('lets a viewer read the board and nothing else', async () => {
  renderBoard('/?new', 'viewer');
  const card = (await column('Backlog')).getByRole('button', { name: /Dark theme/ });
  expect(card).toHaveAccessibleName(/Enter opens it\.$/);
  expect(
    screen.queryByRole('button', { name: /New ticket|Create ticket|Add a ticket/ }),
  ).toBeNull();
  expect((await column('Review')).queryByText('Review code')).toBeNull();
  expect((await column('Review')).getByText('Needs approval')).toBeInTheDocument();
  expect((await column('Plan')).getByText('Stopped')).toBeInTheDocument();
  expect(screen.queryByRole('complementary')).toBeNull();
});

it('leaves the decision out for a member, who can still add a ticket', async () => {
  reply = TICKETS[3]!;
  renderBoard('/?ticket=GM-004', 'member');
  expect(await screen.findByRole('button', { name: 'New ticket' })).toBeInTheDocument();
  const panel = await openTicket();
  expect(panel.getByText('Waits for an approver.')).toBeInTheDocument();
  expect(panel.queryByRole('button', { name: /Approve|Reject/ })).toBeNull();
});

it('tells a viewer a card opens, not that it can be moved', async () => {
  renderBoard('/', 'viewer');
  const card = (await column('Backlog')).getByRole('button', { name: /Dark theme/ });
  expect(card).not.toHaveAttribute('aria-disabled');
  expect(card).not.toHaveAttribute('aria-roledescription');
  card.focus();
  await userEvent.keyboard(' ');
  expect(address()).toBe('?ticket=GM-001');
});

it('lets a viewer who was made a member add a ticket, with no reload', async () => {
  const client = renderBoard('/', 'viewer');
  await column('Backlog');
  act(() => void client.setQueryData(['me'], meAs('member')));
  await userEvent.click((await screen.findAllByRole('button', { name: /New ticket/ }))[0]!);
  const panel = await openTicket();
  expect(panel.getByRole('button', { name: 'R0' })).toBeDisabled();
  expect(panel.getByRole('button', { name: 'R1' })).toBeEnabled();
});

it('keeps a half-written ticket when the role is lowered meanwhile', async () => {
  const client = renderBoard('/', 'member');
  await userEvent.click(await screen.findByRole('button', { name: 'New ticket' }));
  await userEvent.type(screen.getByRole('textbox', { name: /^Title/ }), 'Half a title');
  act(() => void client.setQueryData(['me'], meAs('viewer')));
  await waitFor(() => expect(screen.queryAllByRole('button', { name: /New ticket/ })).toEqual([]));
  expect(screen.getByRole('textbox', { name: /^Title/ })).toHaveValue('Half a title');
});

it('closes the filter menu when the focus moves on, and gives it back on Escape', async () => {
  const user = userEvent.setup();
  renderBoard();
  await column('Backlog');
  const button = screen.getByRole('button', { name: /^Filter/ });
  await user.click(button);
  await user.tab();
  await user.keyboard('{Escape}');
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute('aria-expanded', 'false');
  await user.click(button);
  act(() => screen.getByRole('button', { name: /Rate limit the API/ }).focus());
  expect(button).toHaveAttribute('aria-expanded', 'false');
});

describe('dragging by keyboard', () => {
  const COLUMN_NAMES = ['Backlog', 'Plan', 'Build', 'Review', 'Done'];
  const COLUMN_WIDTH = 300;
  const CARD_HEIGHT = 100;

  // NOTE: jsdom lays nothing out, and dnd-kit steers a keyboard drag by where the cards are.
  function layOut(this: Element): DOMRect {
    const section = this.closest('section[aria-label]');
    const x = COLUMN_NAMES.indexOf(section?.getAttribute('aria-label') ?? '') * COLUMN_WIDTH;
    // The drag overlay sits outside the columns: it starts where the picked-up card is.
    const picked = document.activeElement?.closest('section[aria-label] [role="button"]');
    if (!section || x < 0) return picked ? layOut.call(picked) : new DOMRect();
    const card = [...section.querySelectorAll('[role="button"]')].indexOf(this);
    return card < 0
      ? new DOMRect(x, 40, 280, 900)
      : new DOMRect(x, 50 + card * CARD_HEIGHT, 280, 80);
  }

  /** Picks a card up with Space, moves it with the arrow keys and drops it with Space. */
  async function drag(columnName: string, card: RegExp, keys: string) {
    const user = userEvent.setup();
    renderBoard();
    (await column(columnName)).getByRole('button', { name: card }).focus();
    await user.keyboard(' ');
    await user.keyboard(keys);
    await user.keyboard(' ');
    return user;
  }

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(layOut);
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => vi.restoreAllMocks());

  it('starts a backlog ticket dropped on Plan, at the place it was dropped', async () => {
    reply = { ...TICKETS[0]!, station: 'plan', status: 'in_progress' };
    await drag('Backlog', /Dark theme/, '{ArrowRight}');
    await waitFor(() =>
      expect(writes()).toEqual([
        {
          url: '/api/v1/tickets/GM-001',
          method: 'PATCH',
          // One above the ticket it was dropped on, whose rank is 0.
          body: { status: 'in_progress', rank: -1 },
        },
      ]),
    );
    await waitFor(() => expect(toastText()).toBe('GM-001 moved to Plan.'));
  });

  it('puts a card dropped on Plan too early back, and starts it anyway where it was dropped', async () => {
    reply = { ...TICKETS[0]!, station: 'plan', status: 'in_progress' };
    refuseEarlyStarts([linkedTicket()]);
    const user: User = await drag('Backlog', /Dark theme/, '{ArrowRight}');
    const dialog: Within = within(
      await screen.findByRole('dialog', { name: /^GM-6 is not done yet/ }),
    );

    expect((await column('Backlog')).getByText('Dark theme')).toBeInTheDocument();
    expect((await column('Plan')).queryByText('Dark theme')).toBeNull();
    expect(toastText()).toBe('');

    await user.click(dialog.getByRole('button', { name: 'Start anyway' }));
    await waitFor(() => expect(toastText()).toBe('GM-001 moved to Plan.'));
    expect(writes().map(({ body }) => body)).toEqual([
      { status: 'in_progress', rank: -1 },
      { status: 'in_progress', rank: -1, start_anyway: true },
    ]);
  });

  describe('of a task in the backlog', () => {
    const backlog: Partial<TicketSummary> = { title: 'Map the fields', station: 'intake' };
    const task: TicketSummary = taskOf(epicTicket(), 2, { ...backlog, status: 'ready', rank: 9 });

    beforeEach(() => {
      const data: TicketSummary[] = [task, ...TICKETS.slice(1)];
      reply = { ...task, station: 'build', status: 'in_progress' };
      vi.mocked(fetch).mockImplementation((url) =>
        Promise.resolve(new Response(JSON.stringify(isList(url) ? { ...LIST, data } : reply))),
      );
    });

    it('starts it on Build, with the same request', async () => {
      await drag('Backlog', /Map the fields/, '{ArrowRight}{ArrowRight}');
      await waitFor(() => expect(toastText()).toBe('GM-62 moved to Build.'));
      expect(writes()).toMatchObject([
        { url: `/api/v1/tickets/${task.id}`, method: 'PATCH', body: { status: 'in_progress' } },
      ]);
    });

    it('asks first when it comes too early', async () => {
      refuseEarlyStarts([linkedTicket()]);
      const user: User = await drag('Backlog', /Map the fields/, '{ArrowRight}{ArrowRight}');
      await user.click(await screen.findByRole('button', { name: 'Start anyway' }));
      await waitFor(() => expect(toastText()).toBe('GM-62 moved to Build.'));
      expect(writes().at(-1)?.body).toMatchObject({ start_anyway: true });
    });

    it('refuses it on Plan, and says why', async () => {
      await drag('Backlog', /Map the fields/, '{ArrowRight}');
      expect(toastText()).toBe('GM-62 went back. Its epic already has the plan.');
      expect(writes()).toEqual([]);
    });
  });

  it('says on the card that only a person starts a task', async () => {
    const byHand: Partial<TicketSummary> = { station: 'intake', start_by_hand: true };
    const task: TicketSummary = taskOf(epicTicket(), 4, { ...byHand, status: 'ready' });
    vi.mocked(fetch).mockImplementation((url) =>
      Promise.resolve(
        new Response(
          JSON.stringify(isList(url) ? { ...LIST, data: [task, ...TICKETS.slice(1)] } : reply),
        ),
      ),
    );
    renderBoard();
    expect((await column('Backlog')).getByText('Start by hand')).toBeInTheDocument();
  });

  it('leaves a card dropped on Plan too early in its place on Not now', async () => {
    refuseEarlyStarts([linkedTicket()]);
    const user: User = await drag('Backlog', /Dark theme/, '{ArrowRight}');
    await user.click(await screen.findByRole('button', { name: 'Not now' }));
    expect((await column('Backlog')).getByText('Dark theme')).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
    expect(toastText()).toBe('');
  });

  it('moves a card to an empty lane next door, not past it to a card further on', async () => {
    const data = TICKETS.filter(({ station }) => station !== 'plan');
    const list = { metadata: { ...LIST.metadata, total: data.length }, data };
    vi.mocked(fetch).mockImplementation((url) =>
      Promise.resolve(new Response(JSON.stringify(isList(url) ? list : reply))),
    );
    await drag('Backlog', /Dark theme/, '{ArrowRight}');
    await waitFor(() => expect(writes()).toMatchObject([{ body: { status: 'in_progress' } }]));
  });

  it('tells a screen reader where the card is now, and does not open it on Enter', async () => {
    const user = userEvent.setup();
    renderBoard();
    (await column('Backlog')).getByRole('button', { name: /Dark theme/ }).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowRight}');
    await waitFor(() =>
      expect(document.querySelector('[aria-live="assertive"]')).toHaveTextContent(
        'Dark theme is over Plan, position 1 of 2. Drop to start it.',
      ),
    );
    await user.keyboard('{Enter}');
    await user.keyboard('n');
    expect(address()).toBe('');
    expect(writes()).toEqual([]);
    await user.keyboard('{Escape}');
    expect((await column('Backlog')).getByText('Dark theme')).toBeInTheDocument();
  });

  it('tells a screen reader that a drop on Build approves the plan', async () => {
    const gate = { id: 'g2', kind: 'plan_approval', created: TICKETS[1]!.created } as const;
    const data = TICKETS.map((t) => (t.key === 'GM-002' ? { ...t, gate } : t));
    vi.mocked(fetch).mockImplementation((url) =>
      Promise.resolve(new Response(JSON.stringify(isList(url) ? { ...LIST, data } : reply))),
    );
    stubPlanComments();
    const spoken = () => document.querySelector('[aria-live="assertive"]');
    const user = await drag('Plan', /Retry webhooks/, '{ArrowRight}');
    expect(spoken()).toHaveTextContent('Dropped Retry webhooks. This approves its plan.');
    await waitFor(() => expect(writes()).toMatchObject([{ url: '/api/v1/gates/g2' }]));
    (await column('Build')).getByRole('button', { name: /Warm workers/ }).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowRight}');
    expect(spoken()).toHaveTextContent(/is over Review.*Forge moves it when the code is ready/);
    await user.keyboard('{Escape}');
  });

  it('approves nothing on a drop of a plan with tasks on Build, and says to open it', async () => {
    const gate: OpenGate = { id: 'g2', kind: 'plan_approval', created: TICKETS[1]!.created };
    const over: Partial<TicketSummary> = { gate, proposed_parts: proposedTasks() };
    const data: TicketSummary[] = TICKETS.map((t) => (t.key === 'GM-002' ? { ...t, ...over } : t));
    vi.mocked(fetch).mockImplementation((url) =>
      Promise.resolve(new Response(JSON.stringify(isList(url) ? { ...LIST, data } : reply))),
    );

    stubPlanComments();
    await drag('Plan', /Retry webhooks/, '{ArrowRight}');
    await waitFor(() =>
      expect(toastText()).toBe(
        'GM-002 went back. Its plan has tasks. Open it to choose how to build it.',
      ),
    );

    expect((await column('Plan')).getByText('Retry webhooks')).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it.each([
    {
      why: 'comments would stay unsent',
      answer: undefined,
      said: 'GM-002 has 1 unsent plan comment: open it to send them or approve without them.',
    },
    {
      why: 'the comments cannot be read',
      answer: () => new Response('{}', { status: 500 }),
      said: 'GM-002: the comments on its plan could not be read. Approve it from here.',
    },
  ])('opens a ticket dropped on Build instead, when $why', async ({ answer, said }) => {
    const gate = { id: 'g2', kind: 'plan_approval', created: TICKETS[1]!.created } as const;
    const data = TICKETS.map((t) => (t.key === 'GM-002' ? { ...t, gate } : t));
    reply = { ...TICKETS[1]!, gate, runs: [] };
    vi.mocked(fetch).mockImplementation((url) =>
      Promise.resolve(new Response(JSON.stringify(isList(url) ? { ...LIST, data } : reply))),
    );
    stubPlanComments(planComment()).refuse.GET = answer;
    await drag('Plan', /Retry webhooks/, '{ArrowRight}');
    await waitFor(() => expect(toastText()).toBe(said));
    await waitFor(() => expect(address()).toBe('?ticket=GM-002'));
    expect((await column('Plan')).getByText('Retry webhooks')).toBeInTheDocument();
    expect((await column('Build')).queryByText('Retry webhooks')).toBeNull();
    expect(writes()).toEqual([]);
  });

  it.each([
    { screen: 'tablet', isPhone: false, said: 'Picked up Rate limit the API.' },
    { screen: 'phone', isPhone: true, said: '' },
  ])('on a $screen, a finger resting on a card says "$said"', async ({ isPhone, said }) => {
    vi.spyOn(globalThis, 'matchMedia').mockImplementation((media) =>
      Object.assign(new EventTarget() as MediaQueryList, { media, matches: isPhone }),
    );
    renderBoard();
    const card = (await column('Review')).getByRole('button', { name: /Rate limit the API/ });
    vi.useFakeTimers();
    try {
      fireEvent.touchStart(card, { touches: [{ clientX: 5, clientY: 5 }] });
      act(() => void vi.advanceTimersByTime(300));
      expect(document.querySelector('[aria-live="assertive"]')?.textContent ?? '').toBe(said);
      fireEvent.touchEnd(card);
      // NOTE: dnd-kit holds clicks back for a moment after a drag.
      act(() => void vi.advanceTimersByTime(100));
    } finally {
      vi.useRealTimers();
    }
  });

  it('reorders inside a column with the midpoint of the new neighbours', async () => {
    await drag('Backlog', /Export to CSV/, '{ArrowUp}');
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: '/api/v1/tickets/GM-008', method: 'PATCH', body: { rank: 5 } },
      ]),
    );
    expect(toastText()).toBe('');
  });

  it.each<Role>(['member', 'admin'])('keeps the card where a %s dropped it', async (role) => {
    const user = userEvent.setup();
    const client = renderBoard('/', role);
    // NOTE: held just before the list itself is changed, when only the drop knows the order.
    vi.spyOn(client, 'cancelQueries').mockReturnValue(new Promise(() => {}));
    (await column('Backlog')).getByRole('button', { name: /Export to CSV/ }).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowUp}');
    await user.keyboard(' ');
    await waitFor(() => expect(client.cancelQueries).toHaveBeenCalled());
    const cards = (await column('Backlog')).getAllByRole('button', { name: /Export|Audit log/ });
    const titles = cards.map((card) => /Export|Audit log/.exec(card.textContent ?? '')?.[0]);
    expect(titles).toEqual(['Export', 'Audit log']);
  });

  it('refuses a drop on a column forge has no action for, and says why', async () => {
    await drag('Build', /Warm workers/, '{ArrowRight}');
    expect(toastText()).toEqual(expect.stringMatching(/^GM-003 went back\. .+\.$/));
    expect(writes()).toEqual([]);
    expect((await column('Build')).getByText('Warm workers')).toBeInTheDocument();
  });

  it('opens the ticket on a drop on Done, merges only from its button, and says when that failed', async () => {
    reply = {
      ...TICKETS[3]!,
      pull_requests: [
        { repository: 'example/api', number: 7, url: 'https://github.com/example/api/pull/7' },
        {
          repository: 'example/web',
          number: 9,
          url: 'https://github.com/example/web/pull/9',
          merge_error: 'Pull Request is not mergeable',
        },
      ],
    };
    const user = await drag('Review', /Rate limit the API/, '{ArrowRight}');
    const panel = await openTicket();
    expect(panel.getByText('A merge can’t be undone.')).toBeInTheDocument();
    expect(writes()).toEqual([]);
    expect((await column('Review')).getByText('Rate limit the API')).toBeInTheDocument();

    await merge(user, panel);
    await waitFor(() =>
      expect(writes()).toEqual([
        { url: '/api/v1/gates/g4', method: 'PATCH', body: { status: 'approved' } },
      ]),
    );
    await waitFor(() =>
      expect(toastText()).toBe(
        'GM-004 was approved, but its merge failed: Pull Request is not mergeable',
      ),
    );
  });
});

it('shows, filters and finds creators by the name they go by, with the email on hover', async () => {
  const people = [
    { email: 'maya', name: 'Maya Cohen', nickname: 'Captain' },
    { email: 'jonas', name: 'Jonas Levi' },
  ];
  vi.mocked(fetch).mockImplementation((url) =>
    Promise.resolve(
      new Response(
        JSON.stringify(
          String(url).includes('/v1/users?')
            ? { metadata: { limit: 50, page: 1, total: people.length }, data: people }
            : LIST,
        ),
      ),
    ),
  );
  renderBoard('/?q=captain&user=maya');
  expect((await screen.findAllByText('by Captain,'))[0]!.parentElement).toHaveAttribute(
    'title',
    expect.stringMatching(/^Created by maya on /),
  );
  expect(screen.queryByText('by Jonas Levi,')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Remove the creator filter Captain' }));
  expect(screen.queryByText('by Jonas Levi,')).toBeNull();
  expect(screen.getAllByText('by Captain,').length).toBeGreaterThan(0);
});

describe('a start that comes too early', () => {
  let user: User;
  let unfinished: LinkedTicket[];

  beforeEach(() => {
    user = userEvent.setup();
    reply = { ...TICKETS[0]!, station: 'plan', status: 'in_progress' };
    unfinished = [
      linkedTicket(),
      linkedTicket({ key: 'GM-9', title: 'Billing', status: 'failed' }),
    ];

    refuseEarlyStarts(unfinished);
  });

  const TITLE: string = '2 tickets are not done yet. Start anyway?';

  it('asks after the Start button, naming what is not done, and starts it anyway', async () => {
    renderBoard('/?ticket=GM-001');
    await user.click((await openTicket()).getByRole('button', { name: /^Start/ }));
    const dialog: Within = within(await screen.findByRole('dialog', { name: TITLE }));
    expect(dialog.getByText('GM-001 waits for:')).toBeInTheDocument();
    expect(dialog.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'GM-6 Audit logIn progress',
      'GM-9 BillingFailed',
    ]);

    expect(dialog.getByRole('link', { name: 'GM-6 Audit log' })).toHaveAttribute(
      'href',
      `/tickets/${unfinished[0]!.id}`,
    );

    expect(toastText()).toBe('');
    await user.click(dialog.getByRole('button', { name: 'Start anyway' }));
    await waitFor(() => expect(toastText()).toBe('GM-001 moved to Plan.'));
    expect(writes().map(({ body }) => body)).toEqual([
      { status: 'in_progress' },
      { status: 'in_progress', start_anyway: true },
    ]);
  });

  it('starts nothing on Not now, and leaves the ticket where it is', async () => {
    renderBoard('/?ticket=GM-001');
    await user.click((await openTicket()).getByRole('button', { name: /^Start/ }));
    await user.click(await screen.findByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((await column('Backlog')).getByText('Dark theme')).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
  });

  it('says why a start told to go ahead was still refused, and puts the card back', async () => {
    renderBoard('/?ticket=GM-001');
    await user.click((await openTicket()).getByRole('button', { name: /^Start/ }));
    const start: HTMLElement = await screen.findByRole('button', { name: 'Start anyway' });
    vi.mocked(fetch).mockImplementation((url) =>
      Promise.resolve(
        isList(url)
          ? new Response(JSON.stringify(LIST))
          : new Response(JSON.stringify({ description: 'boom' }), { status: 500 }),
      ),
    );

    await user.click(start);
    await waitFor(() => expect(toastText()).toBe('boom'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((await column('Backlog')).getByText('Dark theme')).toBeInTheDocument();
  });
});

describe('the links on a card', () => {
  const show = (over: Partial<TicketSummary>): void => {
    const data: TicketSummary[] = [ticket({ key: 'GM-007', title: 'Audit log', ...over })];
    const list: Page<TicketSummary> = { metadata: { ...LIST.metadata, total: 1 }, data };
    vi.mocked(fetch).mockImplementation((url) =>
      Promise.resolve(new Response(JSON.stringify(isList(url) ? list : reply))),
    );

    renderBoard();
  };

  it('says what the ticket waits for and what waits for it, to a screen reader too', async () => {
    show({
      waits_for: [
        linkedTicket(),
        linkedTicket({ key: 'GM-7', status: 'done' }),
        linkedTicket({ key: 'GM-8', status: 'ready' }),
      ],
      waited_for_by: [linkedTicket({ key: 'GM-11', status: 'ready' })],
    });

    const backlog: Within = await column('Backlog');
    expect(backlog.getByText('Waits for GM-6, GM-8')).toBeInTheDocument();
    expect(backlog.getByText('GM-11 waits for it')).toBeInTheDocument();
    expect(backlog.queryByText('Ready to start')).toBeNull();
    expect(backlog.getByRole('button', { name: /Audit log/ })).toHaveAccessibleName(
      'GM-007 Audit log, Ready. Waits for GM-6, GM-8. GM-11 waits for it. Enter opens it, Space picks it up to move.',
    );
  });

  it('says it is ready to start once all it waits for is done, and starts nothing', async () => {
    show({ waits_for: [linkedTicket({ status: 'done' })] });
    const backlog: Within = await column('Backlog');
    expect(backlog.getByText('Ready to start')).toBeInTheDocument();
    expect(backlog.getByRole('button', { name: /Audit log, Ready to start\./ })).toBeVisible();
    expect(writes()).toEqual([]);
  });

  it.each([
    { name: 'a ticket without links', over: { waits_for: [], waited_for_by: [] } },
    { name: 'an older forge', over: {} },
  ])('says nothing for $name', async ({ over }) => {
    show(over);
    const card: HTMLElement = (await column('Backlog')).getByRole('button', { name: /Audit log/ });
    expect(card).not.toHaveTextContent(/waits? for|Ready to start/i);
    expect(card).toHaveAccessibleName(
      'GM-007 Audit log, Ready. Enter opens it, Space picks it up to move.',
    );
  });
});

describe('what a new ticket waits for', () => {
  let user: User;
  let linkable: TicketSummary[];
  const PICKER: { name: RegExp } = { name: /^Waits for/ };
  const BODY: CreateTicket = { title: 'T', description: 'D', origin: 'ui', dod: ['one'] };
  const refuse = (description: string, status: number): void => {
    const answer: typeof fetch = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation((url, init) =>
      init?.method === 'POST'
        ? Promise.resolve(new Response(JSON.stringify({ description }), { status }))
        : answer(url, init),
    );
  };

  const writeWaiting = async (): Promise<void> => {
    renderBoard();
    await user.click(await screen.findByRole('button', { name: 'New ticket' }));
    await write(user);
    await user.type(screen.getByRole('combobox', PICKER), 'audit log{Enter}');
  };

  beforeEach(() => {
    user = userEvent.setup();
    linkable = TICKETS.map((t) => ({ ...t, waits_for: [], waited_for_by: [] }));
    vi.mocked(fetch).mockImplementation((url) =>
      Promise.resolve(
        new Response(JSON.stringify(isList(url) ? { ...LIST, data: linkable } : reply)),
      ),
    );
  });

  it('is sent by key, and gone from the next new ticket', async () => {
    await writeWaiting();
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    await waitFor(() => expect(toastText()).toBe('GM-001 saved to the backlog.'));
    expect(writes().map(({ body }) => body)).toEqual([
      { ...BODY, status: 'ready', waits_for: ['GM-007'] },
    ]);

    await user.click(screen.getByRole('button', { name: 'New ticket' }));
    await screen.findByRole('combobox', PICKER);
    expect(screen.queryByRole('button', { name: /^Stop waiting/ })).toBeNull();
  });

  it('is left out of the request when nothing is picked', async () => {
    await writeWaiting();
    await user.click(screen.getByRole('button', { name: 'Stop waiting for GM-007' }));
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).toEqual({ ...BODY, status: 'ready' });
  });

  it('stays picked, with its list closed by Escape, and the panel open', async () => {
    await writeWaiting();
    await user.type(screen.getByRole('combobox', PICKER), 'csv{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('form', { name: 'New ticket' })).toBeInTheDocument();
    expect(address()).toBe('?new=1');
  });

  it('asks on Start now from the picker, keeps the draft on Not now, and starts it anyway', async () => {
    refuseEarlyStarts([linkedTicket({ key: 'GM-007' })]);
    await writeWaiting();
    await user.keyboard('{Control>}{Enter}{/Control}');
    const dialog: HTMLElement = await screen.findByRole('dialog', {
      name: /^GM-007 is not done yet/,
    });

    expect(dialog).toHaveTextContent('The new ticket waits for:');
    expect(toastText()).toBe('');
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(writes()).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: /^Title/ })).toHaveValue('T');
    expect(screen.getByRole('button', { name: 'Stop waiting for GM-007' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();

    reply = { ...TICKETS[0]!, station: 'plan', status: 'in_progress' };
    await user.click(screen.getByRole('button', { name: /^Start now/ }));
    await user.click(await screen.findByRole('button', { name: 'Start anyway' }));
    await waitFor(() => expect(toastText()).toBe('GM-001 started. It is at plan.'));
    const body: CreateTicket = { ...BODY, status: 'in_progress', waits_for: ['GM-007'] };
    expect(writes().map((sent) => sent.body)).toEqual([
      body,
      body,
      { ...body, start_anyway: true },
    ]);

    await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
    expect(address()).toBe('');
  });

  it('says in the panel why a ticket told to go ahead was still refused', async () => {
    refuseEarlyStarts([linkedTicket()]);
    await writeWaiting();
    await user.click(screen.getByRole('button', { name: /^Start now/ }));
    const start: HTMLElement = await screen.findByRole('button', { name: 'Start anyway' });
    refuse('boom', 500);
    await user.click(start);
    expect(await screen.findByRole('alert')).toHaveTextContent('boom');
    expect(screen.getByRole('textbox', { name: /^Title/ })).toHaveValue('T');
  });

  it('is asked about after the person left the board, and still started', async () => {
    let refuseHeld: () => void = () => {};
    refuseEarlyStarts([linkedTicket()]);
    const answer: typeof fetch = vi.mocked(fetch).getMockImplementation()!;
    const left: Promise<void> = new Promise((resolve) => (refuseHeld = resolve));
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (init?.method) await left;
      const response: Response = await answer(url, init);

      return response;
    });

    renderBoard('/?new=1');
    await screen.findByRole('form');
    await write(user);
    await user.click(screen.getByRole('button', { name: /^Start now/ }));
    await user.click(screen.getByRole('button', { name: 'Back in the browser' }));
    expect(await screen.findByText('the ticket page')).toBeInTheDocument();
    reply = { ...TICKETS[0]!, station: 'plan', status: 'in_progress' };
    act(() => refuseHeld());
    await user.click(await screen.findByRole('button', { name: 'Start anyway' }));
    await waitFor(() => expect(toastText()).toBe('GM-001 started. It is at plan.'));
    const body: CreateTicket = { ...BODY, status: 'in_progress' };
    expect(writes().map((sent) => sent.body)).toEqual([body, { ...body, start_anyway: true }]);
    expect(screen.getByText('the ticket page')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Forward in the browser' }));
    expect(await screen.findByRole('textbox', { name: /^Title/ })).toHaveValue('');
  });

  it('is kept when forge refuses it, with its reason', async () => {
    await writeWaiting();
    refuse("Ticket 'GM-007' does not exist", 400);
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Ticket 'GM-007' does not exist");
    expect(screen.getByRole('button', { name: 'Stop waiting for GM-007' })).toBeInTheDocument();
  });

  it('cannot be picked on an older forge', async () => {
    linkable = TICKETS;
    renderBoard();
    await user.click(await screen.findByRole('button', { name: 'New ticket' }));
    expect(await screen.findByRole('form', { name: 'New ticket' })).toBeInTheDocument();
    expect((await column('Backlog')).getByText('Dark theme')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', PICKER)).toBeNull();
  });
});

describe('epics', () => {
  const EPIC: TicketSummary = epicTicket();
  const OTHER: TicketSummary = epicTicket({ key: 'GM-7', title: 'Audit log export' });
  const TASKS: TicketSummary[] = [
    taskOf(EPIC, 1, { title: 'Read the export' }),
    taskOf(EPIC, 2, { title: 'Map the fields', station: 'intake', status: 'ready' }),
    taskOf(OTHER, 1, { title: 'Write the file' }),
  ];
  const DONE: Partial<TicketSummary> = {
    status: 'done',
    parts_progress: { ...EPIC.parts_progress!, done: 4, running: 0 },
  };
  const DROPPED: Partial<TicketSummary> = {
    id: crypto.randomUUID(),
    key: 'GM-9',
    status: 'cancelled',
  };

  const REPORTS: Partial<TicketSummary> = {
    id: crypto.randomUUID(),
    key: 'GM-8',
    title: 'Reports',
  };

  const ALL: TicketSummary[] = [EPIC, OTHER, ...TASKS, ...TICKETS];

  const answerWith = (data: TicketSummary[]): void => {
    const metadata: Page<TicketSummary>['metadata'] = { ...LIST.metadata, total: data.length };
    vi.mocked(fetch).mockImplementation((url) =>
      Promise.resolve(new Response(JSON.stringify(isList(url) ? { metadata, data } : reply))),
    );
  };

  /** The titles of the cards on the board, or of the rows of the list view. */
  const shownTitles = (): string[] =>
    screen.getAllByRole('heading', { level: 3 }).map(({ textContent }) => textContent);

  beforeEach(() => answerWith(ALL));

  it('shows only the tasks of the epics in the URL, each with a chip that says its title', async () => {
    const user: User = userEvent.setup();
    renderBoard('/?epic=GM-6&epic=GM-7');
    const chip: HTMLElement = await screen.findByRole('button', {
      name: 'Remove the epic filter GM-7 Audit log export',
    });
    expect(chip).toHaveAttribute('title', 'Audit log export');
    expect(shownTitles()).toEqual(
      expect.arrayContaining(['Read the export', 'Map the fields', 'Write the file']),
    );
    expect(screen.queryByText('Retry webhooks')).not.toBeInTheDocument();
    await user.click(chip);
    expect(address()).toBe('?epic=GM-6');
    expect(screen.queryByText('Write the file')).not.toBeInTheDocument();
  });

  it('shows no ticket for an epic it does not know, and a chip to drop it', async () => {
    const user: User = userEvent.setup();
    renderBoard('/?epic=GM-999');
    await user.click(await screen.findByRole('button', { name: 'Remove the epic filter GM-999' }));
    expect(address()).toBe('');
    expect(screen.getByText('Retry webhooks')).toBeInTheDocument();
  });

  describe('the line above the board', () => {
    const line = async (): Promise<Within> =>
      within(await screen.findByRole('region', { name: 'Epics' }));

    const noLine = (): void =>
      expect(screen.queryByRole('region', { name: 'Epics' })).not.toBeInTheDocument();

    const epics = (): string[] => new URLSearchParams(address()).getAll('epic');
    const openList = async (user: User): Promise<Within> => {
      await user.click((await line()).getByRole('button', { name: /^Epics/ }));

      const list: Within = within(screen.getByRole('dialog', { name: 'Epics' }));

      return list;
    };

    it('has the open epics on the board and in the list view', async () => {
      const user: User = userEvent.setup();
      const needy: TicketSummary = {
        ...OTHER,
        parts_progress: { ...OTHER.parts_progress!, needs_person: 2 },
      };
      answerWith([EPIC, needy, ...TASKS]);
      renderBoard();
      const names: string[] = [
        'GM-7 Audit log export, 1 of 4 tasks done, 2 need a person',
        'GM-6 Import from Jira, 1 of 4 tasks done',
      ];
      const chips = async (): Promise<(string | null)[]> =>
        (await line())
          .getAllByRole('button', { name: /^GM-/ })
          .map((chip) => chip.getAttribute('aria-label'));

      expect(await chips()).toEqual(names);
      expect((await line()).getAllByText('1/4')).toHaveLength(2);
      await user.keyboard('v');
      expect(screen.getByRole('region', { name: 'All tickets by station' })).toBeInTheDocument();
      expect(await chips()).toEqual(names);
    });

    it.each<{ what: string; tickets: TicketSummary[] }>([
      { what: 'no epics', tickets: TICKETS },
      { what: 'only done ones', tickets: [{ ...EPIC, ...DONE }, ...TICKETS] },
    ])('is not there with $what', async ({ tickets }) => {
      answerWith(tickets);
      renderBoard();
      await column('Plan');
      noLine();
    });

    it('takes open epics out of the columns and the counts', async () => {
      answerWith([{ ...EPIC, status: 'waiting' }, OTHER, ...TICKETS]);
      renderBoard();
      expect((await column('Plan')).getAllByRole('heading', { level: 3 })).toHaveLength(1);
      expect((await column('Plan')).queryByText('Import from Jira')).not.toBeInTheDocument();
      expect(screen.getByText('1 plan')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Needs approval2' })).toBeInTheDocument();
    });

    it('does not ask for the first ticket when there are only epics', async () => {
      answerWith([EPIC]);
      renderBoard();
      await line();
      expect(screen.queryByText('Write the first ticket')).not.toBeInTheDocument();
    });

    it('shows one epic alone, whatever was picked, and everything when pressed again', async () => {
      const user: User = userEvent.setup();
      renderBoard('/?epic=GM-6&epic=GM-7');
      const chip: HTMLElement = (await line()).getByRole('button', { name: /^GM-6 / });
      await user.click(chip);
      expect(epics()).toEqual(['GM-6']);
      expect(chip).toHaveAttribute('aria-pressed', 'true');
      expect((await line()).getByRole('button', { name: /^GM-7 / })).toHaveClass('opacity-55');
      expect(screen.queryByText('Write the file')).not.toBeInTheDocument();
      await user.click(chip);
      expect(epics()).toEqual([]);
      expect(screen.getByText('Write the file')).toBeInTheDocument();
    });

    it('follows the search, and keeps what is picked', async () => {
      const user: User = userEvent.setup();
      renderBoard('/?epic=GM-7&q=fields');
      expect((await line()).getAllByRole('button', { name: /^GM-/ })).toHaveLength(2);
      await user.click((await line()).getByRole('button', { name: /^GM-7 / }));
      expect((await line()).getAllByRole('button', { name: /^GM-/ })).toHaveLength(1);
      await user.type(screen.getByRole('searchbox', { name: 'Search tickets' }), ' nowhere');
      const list: Within = await openList(user);
      expect((await line()).getByRole('button', { name: /^Epics/ })).toHaveTextContent('Epics 0');
      expect(list.getByText('No epics match')).toBeInTheDocument();
    });

    it('hides the chips that do not fit, from the keyboard too', async () => {
      const top: MockInstance<() => number> = vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get');
      // NOTE: jsdom lays nothing out: here the second chip is the first to wrap.
      let wrapped: string = 'GM-7 ';
      top.mockImplementation(function (this: HTMLElement): number {
        const isWrapped: boolean = !!this.getAttribute('aria-label')?.startsWith(wrapped);
        const offset: number = isWrapped ? 36 : 0;

        return offset;
      });

      const measures: ((entries: []) => void)[] = [];
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(measure: (entries: []) => void) {
            measures.push(measure);
          }
          observe(): void {}
          disconnect(): void {}
        },
      );

      try {
        renderBoard();
        const chips: Within = await line();
        expect(chips.getByRole('button', { name: /^GM-6 / })).not.toHaveClass('invisible');
        expect(chips.getByTitle('Audit log export')).toHaveClass('invisible');
        wrapped = 'none';
        act(() => measures.forEach((measure) => measure([])));
        expect(chips.getByTitle('Audit log export')).not.toHaveClass('invisible');
      } finally {
        top.mockRestore();
      }
    });

    it('lists every epic, and any number can be picked there', async () => {
      const user: User = userEvent.setup();
      const done: TicketSummary = { ...EPIC, ...DONE, ...REPORTS };
      const dropped: TicketSummary = { ...done, ...DROPPED };
      answerWith([done, dropped, ...ALL]);
      renderBoard();
      const list: Within = await openList(user);
      const groups: (string | null)[] = list
        .getAllByRole('group')
        .map((group) => group.getAttribute('aria-label'));
      expect(groups).toEqual(['Open', 'Done']);
      expect(list.getByRole('link', { name: 'Open the page of GM-8' })).toHaveAttribute(
        'href',
        `/tickets/${REPORTS.id}`,
      );
      await user.click(list.getByRole('button', { name: /^Import from Jira/ }));
      await user.click(list.getByRole('button', { name: /^Audit log export/ }));
      expect(epics()).toEqual(['GM-6', 'GM-7']);
      expect(screen.getAllByRole('button', { name: /^Remove the epic filter/ })).toHaveLength(2);
      expect(screen.getByText('Map the fields')).toBeInTheDocument();
      expect(screen.getByText('Write the file')).toBeInTheDocument();
      expect(screen.queryByText('Retry webhooks')).not.toBeInTheDocument();
      await user.click(list.getByRole('button', { name: /^Audit log export/ }));
      expect(epics()).toEqual(['GM-6']);
    });

    it('opens its list with Enter, and Escape closes only the list', async () => {
      const user: User = userEvent.setup();
      renderBoard(`/?ticket=${TASKS[0]!.id}`);
      const button: HTMLElement = (await line()).getByRole('button', { name: /^Epics/ });
      button.focus();
      await user.keyboard('{Enter}{Tab}');
      expect(screen.getByRole('link', { name: 'Open the page of GM-6' })).toHaveFocus();
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog', { name: 'Epics' })).not.toBeInTheDocument();
      expect(button).toHaveFocus();
      expect(new URLSearchParams(address()).has('ticket')).toBe(true);
    });

    it.each<{ at: string }>([{ at: '/?' }, { at: '/?view=pipeline&' }])(
      'shows a cancelled epic at $at with the closed',
      async ({ at }) => {
        const cancelled: TicketSummary = {
          ...EPIC,
          ...DROPPED,
        };
        answerWith([OTHER, cancelled, ...TICKETS]);
        renderBoard(at);
        await line();
        expect(screen.queryByText('Epic · 1/4')).not.toBeInTheDocument();
        cleanup();
        const user: User = userEvent.setup();
        renderBoard(`${at}closed=1`);
        expect(await screen.findByText('Epic · 1/4')).toBeInTheDocument();
        const list: Within = await openList(user);
        expect(list.getByRole('group', { name: 'Cancelled' })).toBeInTheDocument();
      },
    );

    it('opens an epic by link as one, and not as a ticket being planned', async () => {
      reply = { ...EPIC, runs: [] };
      renderBoard(`/?ticket=${EPIC.id}`);
      const panel: Within = await openTicket();
      expect(panel.getByText('1 of 4 tasks done')).toBeInTheDocument();
      expect(panel.getByText('Epic')).toBeInTheDocument();
      expect(panel.queryByText('Plan')).not.toBeInTheDocument();
      expect(panel.queryByText('Planning…')).not.toBeInTheDocument();
    });

    it('has no row in the list view while it is open', async () => {
      renderBoard('/?view=pipeline');
      await line();
      expect(await screen.findByText('Map the fields')).toBeInTheDocument();
      expect(screen.queryByText('Epic · 1/4')).not.toBeInTheDocument();
    });
  });

  describe('the label on a task', () => {
    const NAME: string = 'GM-6, task 1 of 4. Show only this epic';
    const label = async (): Promise<HTMLElement> => screen.findByRole('button', { name: NAME });
    const dragSaid = (): string =>
      document.querySelector('[aria-live="assertive"]')?.textContent ?? '';

    it.each<{ url: string; rest: string }>([
      { url: '/', rest: '' },
      { url: '/?view=pipeline', rest: '&view=pipeline' },
    ])('shows only its epic at $url, and everything when pressed again', async ({ url, rest }) => {
      const user: User = userEvent.setup();
      renderBoard(`${url}${rest ? '&' : '?'}epic=GM-6&epic=GM-7`);
      expect(await label()).toHaveTextContent('GM-6 · 1/4');
      expect(await label()).toHaveAttribute('aria-pressed', 'false');
      await user.click(await label());
      expect(new URLSearchParams(address()).getAll('epic')).toEqual(['GM-6']);
      expect(new URLSearchParams(address()).has('ticket')).toBe(false);
      expect(await label()).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByText('Write the file')).not.toBeInTheDocument();
      await user.click(await label());
      expect(new URLSearchParams(address()).has('epic')).toBe(false);
      expect(screen.getByText('Write the file')).toBeInTheDocument();
    });

    it.each<{ url: string; key: string }>([
      { url: '/', key: '{Enter}' },
      { url: '/', key: ' ' },
      { url: '/?view=pipeline', key: '{Enter}' },
      { url: '/?view=pipeline', key: ' ' },
    ])('takes "$key" at $url, and neither opens nor picks up its card', async ({ url, key }) => {
      const user: User = userEvent.setup();
      renderBoard(url);
      (await label()).focus();
      await user.keyboard(key);
      expect(new URLSearchParams(address()).getAll('epic')).toEqual(['GM-6']);
      expect(new URLSearchParams(address()).has('ticket')).toBe(false);
      expect(dragSaid()).toBe('');
    });

    it('starts no drag under a mouse or a finger', async () => {
      renderBoard();
      const pressed: HTMLElement = await label();
      vi.useFakeTimers();
      try {
        fireEvent.mouseDown(pressed, { button: 0, clientX: 5, clientY: 5 });
        fireEvent.mouseMove(document, { clientX: 60, clientY: 60 });
        fireEvent.mouseUp(document);
        fireEvent.touchStart(pressed, { touches: [{ clientX: 5, clientY: 5 }] });
        act(() => void vi.advanceTimersByTime(300));
        expect(dragSaid()).toBe('');
      } finally {
        vi.useRealTimers();
      }
    });

    it('leaves Escape to the board, which closes the ticket beside it', async () => {
      const user: User = userEvent.setup();
      renderBoard(`/?ticket=${TASKS[0]!.id}`);
      (await label()).focus();
      await user.keyboard('{Escape}');
      expect(address()).toBe('');
    });

    it('is said with the card, and with the row', async () => {
      const user: User = userEvent.setup();
      renderBoard();
      const card: HTMLElement = (await column('Build')).getByRole('button', {
        name: /^GM-61 Read the export, task 1 of 4 of epic GM-6\. Building…\./,
      });
      expect(card).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Pipeline' }));
      const row: HTMLElement = screen.getByRole('button', { name: /^GM-61 ?Read the export/ });
      expect(row).toHaveAccessibleName(expect.stringContaining('GM-6, task 1 of 4'));
    });

    it('stays whole beside an organization', async () => {
      const tasks: TicketSummary[] = TASKS.map((t) => ({ ...t, organization: 'acme-labs' }));
      forgeWith({ data: ORGANIZATIONS }, tasks);
      renderBoard();
      const organization: HTMLElement = (await screen.findAllByText('acme-labs'))[0]!;
      expect(organization).toHaveClass('min-w-0', 'truncate');
      expect(await label()).toHaveClass('flex-none');
    });
  });

  it('says on a done epic’s card that it is one, in the epic’s own words', async () => {
    const done: TicketSummary = { ...EPIC, ...DONE };
    answerWith([done, ...TICKETS]);
    renderBoard();
    const card: HTMLElement = (await column('Done')).getByRole('button', {
      name: /^GM-6 Import from Jira, epic, 4 of 4 tasks done\. Done\./,
    });
    expect(within(card).getByText('Epic · 4/4')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /Show only/ })).not.toBeInTheDocument();
  });

  it.each<{ key: string }>([{ key: '{Enter}' }, { key: ' ' }])(
    'opens a row of the list view with "$key"',
    async ({ key }) => {
      const user: User = userEvent.setup();
      renderBoard('/?view=pipeline');
      const row: HTMLElement = await screen.findByRole('button', {
        name: /^GM-61 ?Read the export/,
      });
      row.focus();
      await user.keyboard(key);
      expect(row).toHaveAttribute('aria-expanded', 'true');
      expect(new URLSearchParams(address()).get('ticket')).toBe(TASKS[0]!.id);
    },
  );

  it('leaves epics out of the filter menu', async () => {
    const user: User = userEvent.setup();
    renderBoard();
    await user.click(await screen.findByRole('button', { name: 'Filter' }));
    const menu: Within = within(screen.getByRole('dialog', { name: 'Filter the board' }));
    expect(menu.getByRole('group', { name: 'creator' })).toBeInTheDocument();
    expect(menu.queryByRole('group', { name: 'epic' })).not.toBeInTheDocument();
  });
});
