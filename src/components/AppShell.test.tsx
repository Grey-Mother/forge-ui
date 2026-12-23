import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, RouterProvider, Routes, createMemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { meAs, signedIn } from '../test/helpers';
import { AppShell, PageError, RouteError } from './AppShell';
import { Dialog } from './Dialog';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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

const fetchMock = vi.fn<typeof fetch>();
const answer = (body: unknown, status = 200) =>
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  );

const search = () => screen.queryByRole('dialog', { name: 'Search forge' });

/** The shell, signed in and with no tickets, and another dialog open over it when `dialog`. */
function renderWithDialog(dialog = false) {
  answer({ data: [], metadata: { total: 0 } });
  vi.stubGlobal('fetch', fetchMock);
  render(
    <QueryClientProvider client={signedIn()}>
      <MemoryRouter>
        <AppShell />
        {dialog && (
          <Dialog title="New ticket" onClose={vi.fn()}>
            <input aria-label="Title" />
          </Dialog>
        )}
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('opens and closes the search with Ctrl+K', async () => {
  renderWithDialog();
  await userEvent.keyboard('{Control>}k{/Control}');
  expect(search()).toBeInTheDocument();
  await userEvent.keyboard('{Control>}k{/Control}');
  expect(search()).not.toBeInTheDocument();
});

it('does not open the search over another dialog', async () => {
  renderWithDialog(true);
  await userEvent.keyboard('{Control>}k{/Control}');
  expect(search()).not.toBeInTheDocument();
});

it('loads a page that failed while signed out again once someone is signed in', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', fetchMock);
  const Broken = () => {
    throw new Error('Sign in first');
  };

  const client = signedIn();
  const router = createMemoryRouter([
    { errorElement: <PageError />, children: [{ index: true, element: <Broken /> }] },
  ]);
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  expect(screen.getByText('Sign in first')).toBeInTheDocument();
  const reload = vi.fn();
  vi.stubGlobal('location', { reload });

  // NOTE: react-query tells the page a moment after the answer, so each one gets time to show.
  const askAgain = () =>
    act(async () => {
      await client.invalidateQueries({ queryKey: ['me'] });
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

  answer({ description: 'Sign in' }, 401);
  await askAgain();
  expect(reload).not.toHaveBeenCalled();
  answer(meAs('member'));
  await askAgain();
  expect(reload).toHaveBeenCalledOnce();
});

it.each([
  { path: '/no-such-page', heading: 'Oh no…' },
  { path: '/broken', heading: 'Something broke' },
])('shows "$heading" for $path', async ({ path, heading }) => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const Broken = () => {
    throw new Error('No luck');
  };
  const router = createMemoryRouter(
    [
      { path: 'broken', element: <Broken />, errorElement: <RouteError /> },
      { path: '*', element: <RouteError /> },
    ],
    { initialEntries: [path] },
  );
  const { unmount } = render(<RouterProvider router={router} />);
  expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
  // NOTE: before the page's head is emptied, where React keeps the title.
  unmount();
});
