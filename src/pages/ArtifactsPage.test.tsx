import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import type { Role } from '../api/types';
import { meAs, signedIn } from '../test/helpers';
import { Component as ArtifactsPage } from './ArtifactsPage';

const ARTIFACT = {
  id: 'a1',
  name: 'Checkout design',
  type: 'design',
  url: 'https://example.com/design',
  user_id: 'noa@example.com',
  created: '2026-12-08T10:15:00.000Z',
  modified: '2026-12-08T10:15:00.000Z',
};

afterEach(() => vi.unstubAllGlobals());

async function renderArtifacts(role: Role) {
  const list = { data: [ARTIFACT], metadata: { total: 1, page: 1, limit: 25 } };
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(list)))),
  );
  const client = signedIn(role);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ArtifactsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText('Checkout design');

  return client;
}

it.each<{ role: Role; adds: number; deletes: number }>([
  { role: 'viewer', adds: 0, deletes: 0 },
  { role: 'member', adds: 1, deletes: 0 },
  { role: 'admin', adds: 1, deletes: 1 },
])('gives a $role $adds way to add and $deletes to delete', async ({ role, adds, deletes }) => {
  await renderArtifacts(role);
  expect(screen.queryAllByRole('button', { name: 'Add' })).toHaveLength(adds);
  expect(screen.queryAllByRole('button', { name: 'Delete Checkout design' })).toHaveLength(deletes);
});

it('keeps what was typed when the role is lowered meanwhile', async () => {
  const client = await renderArtifacts('admin');
  await userEvent.type(screen.getByLabelText('Name'), 'Half a name');
  act(() => void client.setQueryData(['me'], meAs('viewer')));
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull());
  expect(screen.getByLabelText('Name')).toHaveValue('Half a name');
});
