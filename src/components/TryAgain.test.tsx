import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { Role, Ticket } from '../api/types';
import { signedIn, writes } from '../test/helpers';
import { TryAgain } from './TryAgain';

afterEach(() => vi.unstubAllGlobals());

const TICKET = {
  id: 't1',
  key: 'GM-001',
  status: 'failed',
  station: 'build',
  runs: [{ station: 'build', status: 'failed' }],
} as Ticket;
const renderIt = (role: Role, ticket: Ticket = TICKET) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(TICKET)))),
  );
  render(
    <QueryClientProvider client={signedIn(role)}>
      <TryAgain ticket={ticket} />
    </QueryClientProvider>,
  );
};

it('starts the stopped station again', async () => {
  renderIt('member');
  expect(screen.getByText('Starts Build again.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() =>
    expect(writes()).toEqual([
      { url: '/api/v1/tickets/t1', method: 'PATCH', body: { status: 'in_progress' } },
    ]),
  );
});

it('says that a person decides when the review refused the code', () => {
  renderIt('member', {
    ...TICKET,
    status: 'waiting',
    station: 'review',
    runs: [{ station: 'review', status: 'succeeded' }],
  } as Ticket);
  expect(screen.getByRole('button', { name: 'Ask a person' })).toBeInTheDocument();
  expect(screen.getByText(/^Opens a code review/)).toBeInTheDocument();
});

it('is not there for a viewer', () => {
  renderIt('viewer');
  expect(screen.queryByRole('button')).toBeNull();
});
