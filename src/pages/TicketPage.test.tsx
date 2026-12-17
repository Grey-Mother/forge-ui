import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Role, Ticket } from '../api/types';
import { toUpdateTicket } from '../components/EditTicketDialog';
import { ToastProbe, signedIn, toastText, writes } from '../test/helpers';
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

/**
 * Forge answers every write with `refusal` when there is one, and with the ticket otherwise.
 * Once a write went out, the ticket reads as changed by `after`.
 */
function renderTicket(
  over: Partial<Ticket> = {},
  {
    refusal,
    after,
    entry = '/tickets/t1',
    role,
  }: {
    refusal?: { status: number; description: string };
    after?: Partial<Ticket>;
    entry?: string;
    role?: Role;
  } = {},
) {
  const ticket: Ticket = { ...TICKET, ...over };
  let written = false;
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init?: RequestInit) => {
      if (init?.method && refusal)
        return Promise.resolve(
          new Response(JSON.stringify({ description: refusal.description }), {
            status: refusal.status,
          }),
        );
      written ||= !!init?.method;
      return Promise.resolve(
        new Response(JSON.stringify(written ? { ...ticket, ...after } : ticket)),
      );
    }),
  );
  const qc = signedIn(role);
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <ToastProbe />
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

it("shows the current station's runs, and another station's when it is picked", async () => {
  const user = userEvent.setup();
  renderTicket();
  const pipeline = within(await screen.findByRole('region', { name: 'Pipeline' }));
  expect(pipeline.getByRole('button', { name: /Build/, pressed: true })).toHaveTextContent('try 2');
  expect(pipeline.getByText('run-build-1')).toBeInTheDocument();
  expect(pipeline.getByText('run-build-2')).toBeInTheDocument();
  expect(pipeline.queryByText('run-plan-1')).not.toBeInTheDocument();
  expect(pipeline.getAllByText(/needs a person/).length).toBeGreaterThan(0);

  await user.click(pipeline.getByRole('button', { name: /Plan/ }));
  expect(pipeline.getByText('run-plan-1')).toBeInTheDocument();
  expect(pipeline.queryByText('run-build-1')).not.toBeInTheDocument();

  await user.click(pipeline.getByRole('button', { name: /Intake/ }));
  expect(pipeline.getByText(/no agent runs here/)).toBeInTheDocument();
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

it('opens at the station a link names', async () => {
  renderTicket({}, { entry: '/tickets/t1?station=plan' });
  const pipeline = within(await screen.findByRole('region', { name: 'Pipeline' }));
  expect(pipeline.getByRole('button', { name: /Plan/, pressed: true })).toBeInTheDocument();
  expect(pipeline.getByText('run-plan-1')).toBeInTheDocument();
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
          repo: 'example/api',
          number: 7,
          url: 'https://github.com/example/api/pull/7',
          merged: '2026-12-08T10:15:00.000Z',
        },
        {
          repo: 'example/web',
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
    expect(toUpdateTicket(TICKET, FORM)).toEqual({ problems: { form: 'Nothing changed.' } });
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
    expect(toUpdateTicket(TICKET, { ...FORM, repositories: '' })).toEqual({
      problems: { repositories: 'Name at least one repository, as owner/name.' },
    });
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
