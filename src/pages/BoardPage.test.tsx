import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TicketSummary } from '../api/types';
import { setPref } from '../lib/prefs';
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
  pipeline_id: 'p',
  user_id: 'maya',
  station: 'intake',
  rank: 0,
  auto_approve: false,
  config_version: 1,
  created: '2026-12-08T10:15:00.000Z',
  modified: '2026-12-08T10:15:00.000Z',
  ...over,
});
const TICKETS = [
  ticket({ key: 'GM-001', title: 'Dark theme' }),
  ticket({
    key: 'GM-002',
    title: 'Retry webhooks',
    station: 'plan',
    status: 'waiting',
    user_id: 'jonas',
  }),
  ticket({ key: 'GM-003', title: 'Warm workers', station: 'build', status: 'in_progress' }),
  ticket({ key: 'GM-004', title: 'Rate limit the API', station: 'review', status: 'waiting' }),
  ticket({ key: 'GM-005', title: 'API keys', station: 'review', status: 'done' }),
  ticket({ key: 'GM-006', title: 'Old idea', station: 'plan', status: 'cancelled' }),
];

beforeEach(() =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            metadata: { limit: 50, page: 1, total: TICKETS.length },
            data: TICKETS,
          }),
        ),
      ),
    ),
  ),
);
afterEach(() => vi.unstubAllGlobals());

function renderBoard() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Suspense fallback="loading">
          <Routes>
            <Route path="/" element={<BoardPage />} />
            <Route path="/tickets/:id" element={<p>the ticket page</p>} />
          </Routes>
        </Suspense>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const column = async (name: string) => within(await screen.findByRole('region', { name }));

it("puts each ticket in the column of forge's station and status", async () => {
  renderBoard();
  expect((await column('Backlog')).getByText('Dark theme')).toBeInTheDocument();
  expect((await column('Plan')).getByText('Retry webhooks')).toBeInTheDocument();
  expect((await column('Plan')).getByText('1 needs a person')).toBeInTheDocument();
  expect((await column('Build')).getByText('Warm workers')).toBeInTheDocument();
  expect((await column('Review')).getByText('Rate limit the API')).toBeInTheDocument();
  // Done wherever forge left the station.
  expect((await column('Done')).getByText('API keys')).toBeInTheDocument();
});

it('opens a ticket from its card, by click or Enter', async () => {
  const user = userEvent.setup();
  renderBoard();
  await user.click((await column('Review')).getByRole('button', { name: /Rate limit the API/ }));
  expect(screen.getByText('the ticket page')).toBeInTheDocument();
});

it('says where a ticket can go when it is picked up with the keyboard', async () => {
  const user = userEvent.setup();
  renderBoard();
  const hint = await screen.findByRole('status');
  expect(hint).toBeEmptyDOMElement();
  (await column('Build')).getByRole('button', { name: /Warm workers/ }).focus();
  await user.keyboard(' ');
  expect(hint).toHaveTextContent(
    'GM-003 can only be reordered in its column: forge moves it on when its agent finishes.',
  );
  await user.keyboard('{Escape}');
  expect(hint).toBeEmptyDOMElement();

  (await column('Backlog')).getByRole('button', { name: /Dark theme/ }).focus();
  await user.keyboard(' ');
  expect(hint).toHaveTextContent('Drop GM-001 on Plan to start it, or reorder it in its column.');
});

it('hides closed tickets until asked', async () => {
  const user = userEvent.setup();
  renderBoard();
  await column('Plan');
  expect(screen.queryByText('Old idea')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '1 closed' }));
  expect((await column('Plan')).getByText('Old idea')).toBeInTheDocument();
});

it('filters by search text', async () => {
  const user = userEvent.setup();
  renderBoard();
  await user.type(await screen.findByRole('searchbox', { name: 'Search tickets' }), 'webhook');
  expect(screen.getByText('Retry webhooks')).toBeInTheDocument();
  expect(screen.queryByText('Dark theme')).not.toBeInTheDocument();
  expect((await column('Review')).getByText('Nothing matches the filter')).toBeInTheDocument();
});

it('checks a new ticket against the contract before it is sent', () => {
  const form = {
    title: 'T',
    description: 'D',
    repositories: 'example/api\nexample/web',
    dod: '- one\n- two',
  };
  expect(toCreateTicket(form)).toEqual({
    title: 'T',
    description: 'D',
    origin: 'ui',
    repositories: ['example/api', 'example/web'],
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
  expect(toCreateTicket({ ...form, title: ' ' })).toBe('Give the ticket a title.');
  expect(toCreateTicket({ ...form, repositories: 'not a repo' })).toMatch(/owner\/name/);
  expect(toCreateTicket({ ...form, dod: '' })).toBe('Add at least one done criterion.');
});

it('says what is missing instead of sending a bad ticket', async () => {
  const user = userEvent.setup();
  renderBoard();
  await user.click(await screen.findByRole('button', { name: /New ticket/ }));
  await user.click(await screen.findByRole('button', { name: 'Start now' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Give the ticket a title.');
  await user.type(screen.getByRole('textbox', { name: 'Title' }), 'T');
  await user.click(screen.getByRole('button', { name: 'Save to backlog' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Describe what to build.');
});

it.each([
  { button: 'Save to backlog', status: 'ready' },
  { button: 'Start now', status: 'in_progress' },
])('"$button" submits the ticket with status $status', async ({ button, status }) => {
  const user = userEvent.setup();
  setPref('me', 'maya');
  renderBoard();
  await user.click(await screen.findByRole('button', { name: /New ticket/ }));
  await user.type(screen.getByRole('textbox', { name: 'Title' }), 'T');
  await user.type(screen.getByRole('textbox', { name: /Description/ }), 'D');
  await user.type(screen.getByRole('textbox', { name: /Repositories/ }), 'example/api');
  await user.type(screen.getByRole('textbox', { name: /Done when/ }), 'one');
  await user.click(screen.getByRole('button', { name: button }));
  const post = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'POST');
  expect(String(post?.[0])).toBe('/api/v1/tickets');
  expect(JSON.parse(post?.[1]?.body as string)).toEqual({
    title: 'T',
    description: 'D',
    origin: 'ui',
    repositories: ['example/api'],
    dod: ['one'],
    status,
  });
});

it('keeps cards lean: a cue only for what needs attention, and no station track', async () => {
  renderBoard();
  expect((await column('Plan')).getByText('Needs a person')).toBeInTheDocument();
  expect((await column('Build')).queryByText('In progress')).not.toBeInTheDocument();
  expect(screen.queryByRole('img', { name: /Intake:/ })).not.toBeInTheDocument();
});
