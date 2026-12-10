import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TicketSummary } from '../api/types';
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
          <BoardPage />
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
  expect(
    (await column('Review')).getByRole('link', { name: /Rate limit the API/ }),
  ).toHaveAttribute('href', '/tickets/GM-004');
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
  expect(toCreateTicket({ ...form, title: ' ' })).toBe('Give the ticket a title.');
  expect(toCreateTicket({ ...form, repositories: 'not a repo' })).toMatch(/owner\/name/);
  expect(toCreateTicket({ ...form, dod: '' })).toBe('Add at least one done criterion.');
});

it('says what is missing instead of sending a bad ticket', async () => {
  const user = userEvent.setup();
  renderBoard();
  await user.click(await screen.findByRole('button', { name: /New ticket/ }));
  await user.click(await screen.findByRole('button', { name: 'Submit ticket' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Give the ticket a title.');
  await user.type(screen.getByRole('textbox', { name: 'Title' }), 'T');
  await user.click(screen.getByRole('button', { name: 'Submit ticket' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Describe what to build.');
});

it('keeps cards lean: a cue only for what needs attention, and no station track', async () => {
  renderBoard();
  expect((await column('Plan')).getByText('Needs a person')).toBeInTheDocument();
  expect((await column('Build')).queryByText('In progress')).not.toBeInTheDocument();
  expect(screen.queryByRole('img', { name: /Intake:/ })).not.toBeInTheDocument();
});
