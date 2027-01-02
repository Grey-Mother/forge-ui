import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import type { Role, TicketSummary } from '../api/types';
import { epicTicket, signedIn } from '../test/helpers';
import { CommandBar } from './CommandBar';

afterEach(() => vi.unstubAllGlobals());

const ticket = (n: number, over: Partial<TicketSummary> = {}): TicketSummary =>
  ({
    id: `t${n}`,
    key: `GM-00${n}`,
    title: `Limit ${n}`,
    description: '',
    tags: [],
    status: 'in_progress',
    station: 'build',
    user_id: 'maya@example.com',
    modified: `2026-12-0${n}T10:00:00.000Z`,
    ...over,
  }) as TicketSummary;

const Where = () => {
  const { pathname, search } = useLocation();
  return <output aria-label="where">{pathname + search}</output>;
};

function renderSearch(tickets: TicketSummary[] | undefined, role: Role = 'admin') {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((url) =>
      Promise.resolve(
        tickets || !String(url).includes('/tickets')
          ? new Response(JSON.stringify({ data: [], metadata: { total: 0 } }))
          : new Response('{"description":"down"}', { status: 400 }),
      ),
    ),
  );
  const client = signedIn(role);
  if (tickets) client.setQueryData(['tickets'], tickets, { updatedAt: Date.now() + 60_000 });
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CommandBar onClose={onClose} />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return onClose;
}

const names = (): (string | null)[] =>
  screen.getAllByRole('group').map((group) => group.getAttribute('aria-label'));
const where = () => screen.getByRole('status', { name: 'where' }).textContent;
const active = () => screen.getByRole('option', { selected: true }).textContent;

it('starts with what needs approval, and the pages this person has', async () => {
  const gate = { id: 'g', kind: 'plan_approval' } as TicketSummary['gate'];
  renderSearch([ticket(1), ticket(2, { status: 'waiting', gate })], 'approver');
  expect(await screen.findAllByRole('option')).not.toHaveLength(0);
  expect(names()).toEqual(['Needs approval', 'Recent', 'Actions', 'Go to']);
  expect(active()).toContain('GM-002');
  expect(screen.queryByRole('option', { name: 'Members' })).toBeNull();
});

it('opens the ticket picked with the keys, which go round', async () => {
  const onClose = renderSearch([ticket(1), ticket(2)]);
  await userEvent.type(screen.getByRole('combobox'), 'limit{ArrowDown}');
  expect(active()).toContain('GM-002');
  await userEvent.keyboard('{ArrowUp}{ArrowUp}');
  expect(active()).toBe('New ticket “limit”');
  await userEvent.keyboard('{ArrowDown}{Enter}');
  expect(where()).toBe('/tickets/t1');
  expect(onClose).toHaveBeenCalled();
});

it('says how far an open epic is, not that it is being planned', async () => {
  renderSearch([epicTicket()]);
  await userEvent.type(screen.getByRole('combobox'), 'jira');
  const [option] = screen.getAllByRole('option');
  expect(option).toHaveTextContent('Import from Jira, epic1 of 4 tasks doneGM-6');
  expect(option).not.toHaveTextContent('Plan');
});

it('puts a page first when its name starts so, unless a ticket has it in its title', async () => {
  renderSearch([ticket(1, { description: 'settings' })]);
  await userEvent.type(screen.getByRole('combobox'), 'sett');
  expect(names()[0]).toBe('Go to');
});

it('shows eight tickets, and leads to the board for the rest', async () => {
  renderSearch([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ticket(n)));
  await userEvent.type(screen.getByRole('combobox'), 'limit');
  await userEvent.click(screen.getByRole('option', { name: 'See all 9 on the board' }));
  expect(where()).toBe('/tickets?q=limit&closed=1');
});

it('offers a ticket when nothing matches, but not to a viewer', async () => {
  renderSearch([ticket(1)], 'viewer');
  await userEvent.type(screen.getByRole('combobox'), 'zebra');
  expect(screen.getByText('Nothing matches “zebra”')).toBeInTheDocument();
  expect(screen.queryByRole('option')).toBeNull();
});

it('says when the tickets cannot be read, and still leads to the pages', async () => {
  renderSearch(undefined);
  expect(
    await screen.findByText('Can’t show tickets right now', {}, { timeout: 4000 }),
  ).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'Artifacts' })).toBeInTheDocument();
});
