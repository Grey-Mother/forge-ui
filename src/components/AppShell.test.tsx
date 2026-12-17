import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { meAs, signedIn } from '../test/helpers';
import { AppShell, PageError } from './AppShell';
import { Dialog } from './Dialog';

const fetchMock = vi.fn<typeof fetch>();
const answer = (body: unknown, status = 200) =>
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  );

beforeEach(() => {
  answer({ data: [], metadata: { total: 0 } });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const search = () => screen.queryByRole('dialog', { name: 'Search forge' });

function renderShell(dialog = false) {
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
  renderShell();
  await userEvent.keyboard('{Control>}k{/Control}');
  expect(search()).toBeInTheDocument();
  await userEvent.keyboard('{Control>}k{/Control}');
  expect(search()).not.toBeInTheDocument();
});

it('does not open the search over another dialog', async () => {
  renderShell(true);
  await userEvent.keyboard('{Control>}k{/Control}');
  expect(search()).not.toBeInTheDocument();
});

it('loads a page that failed while signed out again once someone is signed in', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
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
