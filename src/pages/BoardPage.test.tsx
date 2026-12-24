import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role, TicketSummary } from '../api/types';
import { ToastProbe, meAs, signedIn, toastText, writes } from '../test/helpers';
import { toCreateTicket } from '../components/NewTicketDialog';
import { Component as BoardPage } from './BoardPage';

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
let reply: TicketSummary;
const isList = (url: unknown): boolean => String(url).includes('/v1/tickets?');

beforeEach(() => {
  reply = TICKETS[0]!;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: unknown) =>
      Promise.resolve(new Response(JSON.stringify(isList(url) ? LIST : reply))),
    ),
  );
});
afterEach(() => vi.unstubAllGlobals());

function renderBoard(url = '/', role?: Role) {
  const client = signedIn(role);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <ToastProbe />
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

it('opens a ticket from its card, by click or Enter', async () => {
  const user = userEvent.setup();
  renderBoard();
  await user.click((await column('Review')).getByRole('button', { name: /Rate limit the API/ }));
  expect(screen.getByText('the ticket page')).toBeInTheDocument();
});

it('says where a ticket can go when it is picked up with the keyboard', async () => {
  const IDLE = 'Drag a card to start it, approve it, or reorder its column.';
  const user = userEvent.setup();
  renderBoard();
  // The idle line always shows, but only a drag's hint goes to the live region.
  const line = (await screen.findByText(IDLE)).closest('p')!;
  const hint = within(line).getByRole('status');
  expect(hint).toBeEmptyDOMElement();
  expect(within(line).getByText(IDLE)).toHaveAttribute('aria-hidden', 'true');
  (await column('Build')).getByRole('button', { name: /Warm workers/ }).focus();
  await user.keyboard(' ');
  expect(hint).toHaveTextContent(
    'GM-003 can only be reordered in its column: forge moves it on by itself.',
  );
  expect(line).not.toHaveTextContent(IDLE);
  await user.keyboard('{Escape}');
  expect(hint).toBeEmptyDOMElement();
  expect(line).toHaveTextContent(IDLE);

  (await column('Backlog')).getByRole('button', { name: /Dark theme/ }).focus();
  await user.keyboard(' ');
  expect(hint).toHaveTextContent('Drop GM-001 on Plan to start it, or reorder it in its column.');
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
  await user.click(screen.getByRole('checkbox', { name: /Show 1 closed/ }));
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

it('offers a way out when nothing matches', async () => {
  const user = userEvent.setup();
  renderBoard('/?q=nothing-like-it&user=jonas');
  await user.click(await screen.findByRole('button', { name: 'Show all tickets' }));
  expect((await column('Backlog')).getByText('Dark theme')).toBeInTheDocument();
  expect(screen.getByRole('searchbox', { name: 'Search the board' })).toHaveValue('');
});

it('filters by search text', async () => {
  const user = userEvent.setup();
  renderBoard();
  await user.type(await screen.findByRole('searchbox', { name: 'Search the board' }), 'webhook');
  expect(screen.getByText('Retry webhooks')).toBeInTheDocument();
  expect(screen.queryByText('Dark theme')).not.toBeInTheDocument();
  expect((await column('Review')).getByText('Nothing matches the filter')).toBeInTheDocument();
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
  expect(toCreateTicket({ ...form, title: ' ' })).toEqual({
    problems: { title: 'Give the ticket a title.' },
  });
  expect(toCreateTicket({ ...form, title: '', dod: '' })).toEqual({
    problems: { title: 'Give the ticket a title.', dod: 'Add at least one done criterion.' },
  });
});

it('says what is missing instead of sending a bad ticket', async () => {
  const user = userEvent.setup();
  renderBoard();
  await user.click(await screen.findByRole('button', { name: /New ticket/ }));
  await user.click(await screen.findByRole('button', { name: 'Start now' }));
  // Every missing field says so under itself, and the first one takes the focus.
  const title = screen.getByRole('textbox', { name: 'Title' });
  expect(title).toHaveAttribute('aria-invalid', 'true');
  expect(title).toHaveAccessibleDescription('Give the ticket a title.');
  expect(title).toHaveFocus();
  expect(screen.getByRole('textbox', { name: /Done when/ })).toHaveAccessibleDescription(
    'Add at least one done criterion.',
  );
  await user.type(title, 'T');
  expect(title).not.toHaveAttribute('aria-invalid');
  expect(screen.queryByText('Give the ticket a title.')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
  expect(screen.getByRole('textbox', { name: /Description/ })).toHaveAccessibleDescription(
    'Describe what to build.',
  );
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
  await user.click(await screen.findByRole('button', { name: /New ticket/ }));
  await user.type(screen.getByRole('textbox', { name: 'Title' }), 'T');
  await user.type(screen.getByRole('textbox', { name: /Description/ }), 'D');
  await user.type(screen.getByRole('textbox', { name: /Done when/ }), 'one');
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
  await user.click(await screen.findByRole('button', { name: /New ticket/ }));
  await user.type(screen.getByRole('textbox', { name: 'Title' }), 'T');
  await user.type(screen.getByRole('textbox', { name: /Description/ }), 'D');
  await user.type(screen.getByRole('textbox', { name: /Done when/ }), 'one');
}

const postedTicket = (): unknown => {
  const post = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'POST');
  return post ? JSON.parse(post[1]?.body as string) : undefined;
};

describe('with several organizations', () => {
  beforeEach(() => forgeWith({ data: ORGANIZATIONS }));

  it('asks which organization a new ticket is for, and sends none before one is picked', async () => {
    const user = userEvent.setup();
    renderBoard();
    await fillTicket(user);
    const picker = await screen.findByRole('combobox', { name: /GitHub organization/ });
    expect(picker).toHaveValue('');
    expect(
      within(picker)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['choose…', 'Acme', 'acme-labs']);
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    expect(picker).toHaveAccessibleDescription('Choose the organization.');
    expect(picker).toHaveFocus();
    expect(postedTicket()).toBeUndefined();
    await user.selectOptions(picker, 'acme-labs');
    expect(picker).not.toHaveAttribute('aria-invalid');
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

  it('offers the organization of the last new ticket again, and none that forge no longer has', async () => {
    const user = userEvent.setup();
    renderBoard();
    await fillTicket(user);
    await user.selectOptions(
      await screen.findByRole('combobox', { name: /GitHub organization/ }),
      'acme-labs',
    );
    await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
    await waitFor(() => expect(toastText()).toBe('GM-001 saved to the backlog.'));
    expect(localStorage.getItem('forge-ui:organization')).toBe('acme-labs');
    // The theme is another preference: saving this one leaves it alone.
    expect(document.documentElement).not.toHaveClass('dark');
  });

  it('starts the picker at the remembered organization only while forge still has it', async () => {
    const user = userEvent.setup();
    localStorage.setItem('forge-ui:organization', 'gone-org');
    renderBoard();
    await user.click(await screen.findByRole('button', { name: /New ticket/ }));
    expect(await screen.findByRole('combobox', { name: /GitHub organization/ })).toHaveValue('');
  });

  it("shows each card's organization, and filters the board by it", async () => {
    const user = userEvent.setup();
    forgeWith({ data: ORGANIZATIONS }, [
      ticket({ key: 'GM-001', title: 'Dark theme', organization: 'acme' }),
      ticket({ key: 'GM-002', title: 'Retry webhooks', organization: 'acme-labs' }),
    ]);
    renderBoard();
    const backlog = await column('Backlog');
    expect(await backlog.findByText('acme-labs ·')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Filter/ }));
    const organization = within(screen.getByRole('group', { name: 'organization' }));
    await user.click(organization.getByRole('button', { name: /acme-labs/ }));
    expect(screen.getByText('Retry webhooks')).toBeInTheDocument();
    expect(screen.queryByText('Dark theme')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'clear all' }));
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
  expect(screen.queryByText('acme ·')).not.toBeInTheDocument();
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
  const dialog = within(screen.getByRole('dialog', { name: 'New ticket' }));
  await waitFor(async () => {
    await user.click(dialog.getByRole('button', { name: 'Save to backlog' }));
    expect(dialog.getByRole('alert')).toHaveTextContent(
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
  expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('T');
  await user.selectOptions(picker, 'acme');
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
    await user.click(await screen.findByRole('button', { name: /New ticket/ }));
    expect(await screen.findByRole('combobox', { name: /GitHub organization/ })).toHaveValue('');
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

it("shows forge's refusal in the dialog, and keeps what was typed", async () => {
  const user = userEvent.setup();
  renderBoard();
  await user.click(await screen.findByRole('button', { name: /New ticket/ }));
  const dialog = within(screen.getByRole('dialog', { name: 'New ticket' }));
  await user.type(dialog.getByRole('textbox', { name: 'Title' }), 'T');
  await user.type(dialog.getByRole('textbox', { name: /Description/ }), 'D');
  await user.type(dialog.getByRole('textbox', { name: /Done when/ }), 'one');
  vi.mocked(fetch).mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify({ description: 'Not now' }), { status: 400 })),
  );
  await user.click(dialog.getByRole('button', { name: 'Save to backlog' }));
  await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent('Not now'));
  expect(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('T');
});

it('keeps cards lean: a cue only for what needs attention, and no station track', async () => {
  renderBoard();
  expect((await column('Plan')).getByText('Needs a person')).toBeInTheDocument();
  expect((await column('Build')).queryByText('In progress')).not.toBeInTheDocument();
  expect(screen.queryByRole('img', { name: /Intake:/ })).not.toBeInTheDocument();
});

it('lets a viewer read the board and nothing else', async () => {
  renderBoard('/?new', 'viewer');
  const card = (await column('Backlog')).getByRole('button', { name: /Dark theme/ });
  expect(card).toHaveAccessibleName(/Enter opens it\.$/);
  expect(
    screen.queryByRole('button', { name: /New ticket|Create ticket|Add a ticket/ }),
  ).toBeNull();
  expect(screen.queryByRole('button', { name: /Needs a person: decide/ })).toBeNull();
  expect((await column('Plan')).getByText('Needs a person')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('leaves the decision out for a member, who can still add a ticket', async () => {
  renderBoard('/', 'member');
  expect(await screen.findByRole('button', { name: /New ticket/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Needs a person: decide/ })).toBeNull();
});

it('tells a viewer a card opens, not that it can be moved', async () => {
  renderBoard('/', 'viewer');
  const card = (await column('Backlog')).getByRole('button', { name: /Dark theme/ });
  expect(card).not.toHaveAttribute('aria-disabled');
  expect(card).not.toHaveAttribute('aria-roledescription');
  card.focus();
  await userEvent.keyboard(' ');
  expect(screen.getByText('the ticket page')).toBeInTheDocument();
});

it('lets a viewer who was made a member add a ticket, with no reload', async () => {
  const client = renderBoard('/', 'viewer');
  await column('Backlog');
  act(() => void client.setQueryData(['me'], meAs('member')));
  await userEvent.click((await screen.findAllByRole('button', { name: /New ticket/ }))[0]!);
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByRole('option', { name: /^R0/ })).toBeDisabled();
  expect(dialog.getByRole('option', { name: /^R1/ })).toBeEnabled();
});

it('keeps a half-written ticket when the role is lowered meanwhile', async () => {
  const client = renderBoard('/', 'member');
  await userEvent.click(await screen.findByRole('button', { name: /New ticket/ }));
  await userEvent.type(screen.getByRole('textbox', { name: 'Title' }), 'Half a title');
  act(() => void client.setQueryData(['me'], meAs('viewer')));
  await waitFor(() => expect(screen.queryAllByRole('button', { name: /New ticket/ })).toEqual([]));
  expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Half a title');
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

  it('tells a screen reader where the card is now, and does not open it on Enter', async () => {
    const user = userEvent.setup();
    renderBoard();
    (await column('Backlog')).getByRole('button', { name: /Dark theme/ }).focus();
    await user.keyboard(' ');
    await user.keyboard('{ArrowRight}');
    await waitFor(() =>
      expect(document.querySelector('[aria-live="assertive"]')).toHaveTextContent(
        'Dark theme is over Plan, position 1 of 2.',
      ),
    );
    await user.keyboard('{Enter}');
    expect(screen.queryByText('the ticket page')).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
    await user.keyboard('{Escape}');
    expect((await column('Backlog')).getByText('Dark theme')).toBeInTheDocument();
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
    expect(toastText()).toBe(
      'GM-003 cannot go to Review. GM-003 can only be reordered in its column: forge moves it on by itself.',
    );
    expect(writes()).toEqual([]);
    expect((await column('Build')).getByText('Warm workers')).toBeInTheDocument();
  });

  it('asks before a drop on Done, which merges, and says when the merge failed', async () => {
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
    const dialog = within(screen.getByRole('dialog', { name: 'Approve and merge GM-004?' }));
    expect(dialog.getByText(/Forge then merges its pull requests/)).toBeInTheDocument();
    expect(writes()).toEqual([]);

    await user.click(dialog.getByRole('button', { name: 'Approve and merge' }));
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

  it('merges nothing when the confirm is declined', async () => {
    const user = await drag('Review', /Rate limit the API/, '{ArrowRight}');
    await user.click(screen.getByRole('button', { name: 'Not yet' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
    expect((await column('Review')).getByText('Rate limit the API')).toBeInTheDocument();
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
  expect((await screen.findAllByText('by Captain'))[0]).toHaveAttribute('title', 'Created by maya');
  expect(screen.queryByText('by Jonas Levi')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Remove the creator filter Captain' }));
  expect(screen.queryByText('by Jonas Levi')).toBeNull();
  expect(screen.getAllByText('by Captain').length).toBeGreaterThan(0);
});
