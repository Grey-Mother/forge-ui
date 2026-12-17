import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { signedIn } from '../test/helpers';
import { AppShell } from './AppShell';

afterEach(() => {
  vi.unstubAllGlobals();
  document.head.innerHTML = '';
});

function renderShell(url: string, client: QueryClient = signedIn('approver')) {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="*" element={<p>a page</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it.each([
  ['<meta name="company" content="acme">', 'Grey Mother_acme'],
  ['<meta name="company" content="">', 'Grey Mother_forge'],
])('names the company on the logo: %s', (head, name) => {
  document.head.innerHTML = head;
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => {})),
  );
  renderShell('/');
  expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/');
});

it('names every icon of the rail, marks the open page and counts who waits', async () => {
  const data = ['waiting', 'waiting', 'ready'].map((status, i) => ({ id: `t${i}`, status }));
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ metadata: { limit: 50, page: 1, total: 3 }, data })),
      ),
    ),
  );
  renderShell('/tickets/t1');
  const nav = within(screen.getByRole('navigation', { name: 'Main' }));
  await nav.findByRole('link', { name: 'Board · 2 waiting for a person' });
  expect(nav.getAllByRole('link').map((a) => a.textContent)).toEqual([
    expect.stringContaining('Board'),
    'Tickets',
    'Artifacts',
    'Agents',
    'People',
    'Settings',
  ]);
  // A ticket's own page is still under Tickets; the board is not.
  expect(nav.getByRole('link', { current: 'page' })).toHaveTextContent('Tickets');

  const dark = screen.getByRole('button', { name: 'Dark mode' });
  expect(dark).toHaveAttribute('aria-pressed', 'false');
  await userEvent.click(dark);
  expect(dark).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: /^Search forge/ })).toBeInTheDocument();
});

it.each([
  { role: 'member', name: 'Board' },
  { role: 'approver', name: 'Board · 1 waiting for a person' },
] as const)('counts who waits for a $role as $name', ({ role, name }) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => {})),
  );
  const client = signedIn(role);
  client.setQueryData(['tickets'], [{ id: 't0', status: 'waiting' }]);
  renderShell('/tickets', client);
  const nav = within(screen.getByRole('navigation', { name: 'Main' }));
  expect(nav.getAllByRole('link')[0]).toHaveAccessibleName(name);
});
