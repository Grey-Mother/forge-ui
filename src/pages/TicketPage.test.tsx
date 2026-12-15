import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ticket } from '../api/types';
import { toUpdateTicket } from '../components/EditTicketDialog';
import { setPref } from '../lib/prefs';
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
  rank: 0,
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

/** Forge answers every write with `refusal` when there is one, and with the ticket otherwise. */
function renderTicket(
  over: Partial<Ticket> = {},
  refusal?: { status: number; description: string },
) {
  const ticket: Ticket = { ...TICKET, ...over };
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method && refusal
          ? new Response(JSON.stringify({ description: refusal.description }), {
              status: refusal.status,
            })
          : new Response(JSON.stringify(ticket)),
      ),
    ),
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

describe('the ••• menu', () => {
  const writes = () =>
    vi
      .mocked(fetch)
      .mock.calls.filter(([, init]) => init?.method)
      .map(([url, init]) => ({
        url: String(url),
        method: init!.method,
        body: JSON.parse(init!.body as string) as unknown,
      }));
  const openMenu = async (user: ReturnType<typeof userEvent.setup>) =>
    user.click(await screen.findByLabelText('Ticket actions'));
  const GATE = { id: 'g1', kind: 'plan_approval' as const, created: TICKET.created };

  it('says what a cancel does, and sends it only after the confirm', async () => {
    const user = userEvent.setup();
    setPref('me', 'maya');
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
    setPref('me', 'maya');
    renderTicket();
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Cancel ticket' }));
    await user.click(screen.getByRole('button', { name: 'Keep ticket' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it.each(['done', 'cancelled'] as const)(
    'offers no edit and no cancel on a %s ticket',
    async (status) => {
      const user = userEvent.setup();
      renderTicket({ status });
      await openMenu(user);
      expect(screen.getByRole('button', { name: 'Delete ticket' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Cancel ticket' })).not.toBeInTheDocument();
    },
  );

  it('moves a ticket by its real action: approving the open gate', async () => {
    const user = userEvent.setup();
    setPref('me', 'maya');
    renderTicket({ station: 'plan', gate: GATE });
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Move to Build' }));
    expect(writes()).toEqual([
      { url: '/api/v1/gates/g1', method: 'PATCH', body: { status: 'approved' } },
    ]);
  });

  it('offers no move where forge has no action', async () => {
    const user = userEvent.setup();
    renderTicket();
    await openMenu(user);
    expect(screen.queryByRole('button', { name: /Move to/ })).not.toBeInTheDocument();
  });

  it('asks for a reason before lowering the risk, and sends only what changed', async () => {
    const user = userEvent.setup();
    setPref('me', 'maya');
    renderTicket({ risk: { level: 'R2', reason: 'touches billing' } });
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Edit GM-007' }));
    expect(dialog.getByRole('textbox', { name: 'Title' })).toHaveValue('Rate limit the API');

    await user.selectOptions(dialog.getByRole('combobox', { name: 'Risk' }), 'R1');
    await user.click(dialog.getByRole('button', { name: 'Save changes' }));
    expect(dialog.getByRole('alert')).toHaveTextContent(
      'Lowering the risk from R2 to R1 needs a reason.',
    );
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
  });

  it("shows forge's refusal in the edit dialog and keeps it open", async () => {
    const user = userEvent.setup();
    setPref('me', 'maya');
    renderTicket({}, { status: 409, description: "Ticket 't1' is done; only its rank can change" });
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Edit GM-007' }));
    await user.type(dialog.getByRole('textbox', { name: 'Title' }), ' v2');
    await user.click(dialog.getByRole('button', { name: 'Save changes' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      "Ticket 't1' is done; only its rank can change",
    );
  });
});

describe('toUpdateTicket', () => {
  const FORM = {
    title: TICKET.title,
    description: TICKET.description,
    repositories: 'example/api',
    tags: 'api',
    dod: TICKET.dod.join('\n'),
    type: 'feature',
    priority: 'high',
    risk: '',
    reason: '',
  };

  it('sends only the fields that changed', () => {
    expect(toUpdateTicket(TICKET, FORM)).toBe('Nothing changed.');
    expect(toUpdateTicket(TICKET, { ...FORM, title: 'New title' })).toEqual({ title: 'New title' });
    expect(
      toUpdateTicket(TICKET, {
        ...FORM,
        description: 'D',
        repositories: 'example/api\nexample/web',
        tags: '',
        dod: 'one',
        type: 'bug',
        priority: 'low',
      }),
    ).toEqual({
      description: 'D',
      repositories: ['example/api', 'example/web'],
      tags: [],
      dod: ['one'],
      type: 'bug',
      priority: 'low',
    });
    expect(toUpdateTicket(TICKET, { ...FORM, repositories: '' })).toMatch(
      /at least one repository/,
    );
  });

  it.each([
    // An unset risk counts as R3, so any first level below it is a lowering.
    {
      from: undefined,
      to: 'R2',
      reason: '',
      result: 'Lowering the risk from R3 to R2 needs a reason.',
    },
    { from: undefined, to: 'R3', reason: '', result: { risk: { level: 'R3' } } },
    { from: 'R1', to: 'R0', reason: '', result: 'Lowering the risk from R1 to R0 needs a reason.' },
    { from: 'R1', to: 'R0', reason: 'docs', result: { risk: { level: 'R0', reason: 'docs' } } },
    { from: 'R1', to: 'R3', reason: '', result: { risk: { level: 'R3' } } },
    { from: 'R1', to: 'R1', reason: '', result: 'Nothing changed.' },
    { from: 'R1', to: 'R1', reason: 'why', result: { risk: { level: 'R1', reason: 'why' } } },
  ] as const)('risk $from to $to with reason "$reason"', ({ from, to, reason, result }) => {
    const ticket: Ticket = { ...TICKET, ...(from && { risk: { level: from } }) };
    expect(toUpdateTicket(ticket, { ...FORM, risk: to, reason })).toEqual(result);
  });
});
