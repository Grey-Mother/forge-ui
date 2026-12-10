import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import type { Ticket } from '../api/types';
import { Component as TicketPage } from './TicketPage';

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
  pipeline_id: 'p1',
  user_id: 'maya',
  station: 'build',
  auto_approve: false,
  config_version: 1,
  created: '2026-12-08T10:15:00.000Z',
  modified: '2026-12-08T10:15:00.000Z',
  stations: [
    { id: 'run-plan-1', name: 'plan', status: 'succeeded', attempt: 1 },
    { id: 'run-build-1', name: 'build', status: 'failed', attempt: 1 },
    { id: 'run-build-2', name: 'build', status: 'failed', attempt: 2 },
  ],
};

afterEach(() => vi.unstubAllGlobals());

function renderTicket() {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(TICKET)))),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/tickets/t1']}>
        <Suspense fallback="loading">
          <Routes>
            <Route path="/tickets/:id" element={<TicketPage />} />
          </Routes>
        </Suspense>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("shows the current station's runs, and another station's when it is picked", async () => {
  const user = userEvent.setup();
  renderTicket();
  const pipeline = within(await screen.findByRole('region', { name: 'Pipeline' }));
  expect(pipeline.getByRole('button', { name: /Build/, pressed: true })).toHaveTextContent(
    'attempt 2',
  );
  expect(pipeline.getByText('run-build-1')).toBeInTheDocument();
  expect(pipeline.getByText('run-build-2')).toBeInTheDocument();
  expect(pipeline.queryByText('run-plan-1')).not.toBeInTheDocument();
  expect(pipeline.getByText('Needs a person')).toBeInTheDocument();

  await user.click(pipeline.getByRole('button', { name: /Plan/ }));
  expect(pipeline.getByText('run-plan-1')).toBeInTheDocument();
  expect(pipeline.queryByText('run-build-1')).not.toBeInTheDocument();

  await user.click(pipeline.getByRole('button', { name: /Intake/ }));
  expect(pipeline.getByText('No agent runs here.')).toBeInTheDocument();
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
