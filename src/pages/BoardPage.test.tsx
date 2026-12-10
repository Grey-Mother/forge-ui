import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it } from 'vitest';
import * as api from '../api';
import { Component as BoardPage } from './BoardPage';

beforeEach(() => api.resetData());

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
const column = (name: string) => screen.findByRole('region', { name });

it('shows every column with its tickets', async () => {
  renderBoard();
  for (const name of ['Backlog', 'Plan', 'Build', 'Review', 'Done'])
    expect(await column(name)).toBeInTheDocument();
  const review = within(await column('Review'));
  expect(review.getByText('Rate limit the public API per key')).toBeInTheDocument();
  expect(review.getByRole('link', { name: /Pull request #41/ })).toHaveAttribute(
    'href',
    'https://github.com/example/harbor-api/pull/41',
  );
  expect(within(await column('Plan')).getByText('1 to approve')).toBeInTheDocument();
  expect(within(await column('Build')).getByText('with Claude')).toBeInTheDocument();
});

it('filters by search text', async () => {
  const user = userEvent.setup();
  renderBoard();
  await user.type(await screen.findByRole('searchbox', { name: 'Search tickets' }), 'webhook');
  expect(screen.getByText('Retry failed webhook deliveries')).toBeInTheDocument();
  expect(screen.queryByText('Rate limit the public API per key')).not.toBeInTheDocument();
  expect(
    within(await column('Review')).getByText('Nothing matches the filter'),
  ).toBeInTheDocument();
});

it('creates a ticket in the column whose + was pressed', async () => {
  const user = userEvent.setup();
  renderBoard();
  await user.click(await screen.findByRole('button', { name: 'New ticket in Plan' }));
  await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'Ship the thing');
  await user.click(screen.getByRole('button', { name: 'Create ticket' }));
  expect(await within(await column('Plan')).findByText('Ship the thing')).toBeInTheDocument();
  expect((await api.list('tickets')).find((t) => t.title === 'Ship the thing')).toMatchObject({
    col: 'plan',
    prio: 'medium',
    num: 17,
  });
});
