import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Role, Stats, Ticket, TicketSummary } from '../api/types';
import { epicTicket, signedIn } from '../test/helpers';
import { Component as HomePage } from './HomePage';

const NOW = new Date(2026, 11, 27, 12);
const ago = (hours: number): string => new Date(NOW.getTime() - hours * 3_600_000).toISOString();

const STATS: Stats = {
  spend: Array.from({ length: 14 }, (_, i) => ({
    day: `2026-12-${14 + i}`,
    cost_usd: i === 13 ? 4 : 1,
  })),
  shipped: 2,
  stations: [
    { station: 'plan', agent_ms: 600_000, person_ms: 7_200_000 },
    { station: 'build', agent_ms: 3_000_000, person_ms: 0 },
    { station: 'review', agent_ms: 0, person_ms: 0 },
  ],
};

const ticket = (n: number, over: Partial<TicketSummary>): TicketSummary =>
  ({
    id: `t${n}`,
    title: `Ticket ${n}`,
    station: 'build',
    created: ago(500),
    modified: ago(n),
    ...over,
  }) as TicketSummary;
const gate = { id: 'g', kind: 'plan_approval', created: ago(30) } as const;

const TICKETS: TicketSummary[] = [
  ticket(1, {
    status: 'waiting',
    station: 'review',
    gate: { ...gate, kind: 'code_review', created: ago(2) },
  }),
  ticket(2, { status: 'waiting', station: 'plan', gate }),
  ticket(3, { status: 'failed' }),
  ticket(4, { status: 'done', cost_usd: 3 }),
  ticket(26, { status: 'done', cost_usd: 1 }),
  ticket(400, { status: 'done' }),
  ticket(5, { status: 'cancelled' }),
];

beforeEach(() => vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const run = { id: 'r', station: 'build', attempt: 1, created: ago(1) } as const;
/** What a ticket read in full has more than in the list. */
const RUNS: Record<string, Partial<Ticket>> = {
  t1: { status: 'in_progress', runs: [{ ...run, status: 'running', started: ago(0.1) }] },
  t4: { runs: [{ ...run, status: 'succeeded' }] },
  t5: {
    gates: [
      { ...gate, id: 'no', status: 'rejected', decided: ago(0.5), decided_by: 'noa@example.com' },
    ],
  },
  t26: {
    runs: [
      { ...run, status: 'failed' },
      { ...run, id: 'r2', attempt: 2, status: 'succeeded' },
    ],
  },
};

interface Served {
  role?: Role;
  stats?: Stats | null;
  /** The id of a ticket forge cannot read. */
  broken?: string;
  tickets?: TicketSummary[];
}

function renderHome({ role, stats = STATS, broken, tickets = TICKETS }: Served = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((url) => {
      if (String(url).includes('/stats'))
        return Promise.resolve(
          stats ? Response.json(stats) : Response.json({ description: 'No' }, { status: 404 }),
        );
      const one = tickets.find((t) => String(url).endsWith(`/tickets/${t.id}`));
      if (one)
        return Promise.resolve(
          one.id === broken
            ? Response.json({ description: 'No' }, { status: 404 })
            : Response.json({ runs: [], gates: [], ...one, ...RUNS[one.id] }),
        );
      return Promise.resolve(
        Response.json({ data: tickets, metadata: { total: tickets.length, page: 1, limit: 50 } }),
      );
    }),
  );
  render(
    <QueryClientProvider client={signedIn(role)}>
      <MemoryRouter>
        <Suspense fallback="loading">
          <HomePage />
        </Suspense>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const block = async (name: string) => within(await screen.findByRole('region', { name }));

it('lists what needs you, the longest wait first, and links to each', async () => {
  renderHome();
  const needs = await block('Needs you');
  expect(needs.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
    'Ticket 2Approve the plan1d',
    'Ticket 3It stopped. Try again3h',
    'Ticket 1Approve the code2h',
  ]);
  const links = needs.getAllByRole('link');
  expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
    ['Ticket 2', '/tickets?ticket=t2'],
    ['Approve the plan', '/tickets?ticket=t2&plan=1'],
    ['Ticket 3', '/tickets?ticket=t3'],
    ['Ticket 1', '/tickets?ticket=t1'],
    ['Approve the code', '/tickets?ticket=t1&gate=g'],
  ]);
});

it('asks nothing of someone who can neither decide nor retry', async () => {
  renderHome({ role: 'viewer' });
  expect((await block('Needs you')).getByText(/Nothing\. Go get a coffee/)).toBeInTheDocument();
});

it('counts the tickets of each column, without the cancelled ones', async () => {
  renderHome();
  const forge = await block('The forge right now');
  expect(
    forge
      .getAllByRole('button')
      .slice(0, 5)
      .map((a) => a.getAttribute('aria-label')),
  ).toEqual([
    'Backlog, 0 tickets',
    'Plan, 1 ticket, 1 waiting for a person',
    'Build, 1 ticket',
    'Review, 1 ticket, 1 waiting for a person',
    'Done, 3 tickets',
  ]);
});

it('leaves an open epic out of the stream and of what works now', async () => {
  const working: TicketSummary[] = [6, 7].map((n) => ticket(n, { status: 'in_progress' }));
  renderHome({ tickets: [epicTicket(), ...working] });
  const forge = await block('The forge right now');
  expect(forge.getByRole('button', { name: 'Plan, 0 tickets' })).toBeInTheDocument();
  expect(forge.getByRole('button', { name: 'Build, 2 tickets' })).toBeInTheDocument();
  const line: HTMLElement = within(screen.getByRole('banner')).getByRole('button');
  const lines: string[] = Array.from({ length: 42 }, () => {
    fireEvent.click(line);

    return line.textContent;
  });
  expect(lines).toContain('Two guys working, zero guys talking. Dream team.');
});

it('lists the tickets of a column on a click, not on hover, and closes again', async () => {
  renderHome();
  const forge = await block('The forge right now');
  const done = forge.getByRole('button', { name: /^Done/ });
  await userEvent.hover(done);
  expect(forge.queryByRole('group')).not.toBeInTheDocument();
  await userEvent.click(done);
  const list = within(forge.getByRole('group', { name: 'Done tickets' }));
  expect(list.getAllByRole('link')[0]).toHaveAttribute('href', '/tickets?ticket=t4');
  await userEvent.keyboard('{Escape}');
  expect(forge.queryByRole('group')).not.toBeInTheDocument();
});

it('lists only the tickets that wait at a gate when its circle is clicked', async () => {
  renderHome();
  const forge = await block('The forge right now');
  await userEvent.click(forge.getByRole('button', { name: '1 waiting for a person after Plan' }));
  const links = within(forge.getByRole('group', { name: 'Waiting after Plan' })).getAllByRole(
    'link',
  );
  expect(links.map((a) => a.getAttribute('href'))).toEqual([
    '/tickets?ticket=t2',
    '/tickets?scope=waiting',
  ]);
});

it('adds up cost, time and what shipped, and tells of one day when it is picked', async () => {
  renderHome();
  const cost = await block('Cost');
  expect(await cost.findByText('$17.00')).toBeInTheDocument();
  expect(cost.getByText(/^in 14 days\. \$2\.00 a ticket, less than a coffee/)).toBeInTheDocument();
  await userEvent.hover(cost.getByRole('button', { name: 'today, so far, $4.00' }));
  expect(cost.getByText('today, so far')).toBeInTheDocument();

  const time = await block('Time per ticket');
  expect(time.getByText('3h')).toBeInTheDocument();
  expect(time.getByText('Agents take 1h. The rest is us.')).toBeInTheDocument();

  const shipped = await block('Shipped');
  expect(shipped.getByText('2')).toBeInTheDocument();
  expect(shipped.getByRole('button', { name: 'today: Ticket 4' })).toBeInTheDocument();
});

it('still opens with a forge that has no such numbers', async () => {
  renderHome({ stats: null });
  await block('Cost');
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await (await block('Cost')).findByText('Forge could not say.')).toBeInTheDocument();
  expect((await block('Needs you')).getAllByRole('listitem')).toHaveLength(3);
});

it('shows which agents work now, for how long, and what shipped on the first try', async () => {
  renderHome();
  const link = await (await block('Working now')).findByRole('link');
  expect(link).toHaveTextContent(/^Ticket 1Build 6:0\d$/);
  expect(link).toHaveAttribute('href', '/tickets/t1');
  expect(
    await (await block('Shipped')).findByText('this week. 1 of 2 on the first try.'),
  ).toBeInTheDocument();
});

it('says when a ticket could not be read', async () => {
  renderHome({ broken: 't4' });
  // NOTE: once it asked again.
  const alert = await screen.findByRole('alert', {}, { timeout: 4000 });
  expect(alert).toHaveTextContent('1 ticket could not be read');
});

it('lists what happened last, each with a link to its ticket', async () => {
  renderHome();
  const rows = (await block('Live feed')).getAllByRole('link');
  // NOTE: a rejected ticket is cancelled, and its rejection still shows.
  expect(rows[0]).toHaveTextContent(/rejected the planTicket 5/);
  expect(rows[1]).toHaveTextContent('ShippedTicket 44h ago');
  expect(rows[1]).toHaveAttribute('href', '/tickets/t4');
  expect(rows).toHaveLength(5);
});
