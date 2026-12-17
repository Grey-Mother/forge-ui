import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import type { Role } from '../api/types';
import { signedIn } from '../test/helpers';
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

it.each<[Role, number, number]>([
  ['viewer', 0, 0],
  ['member', 1, 0],
  ['admin', 1, 1],
])('gives a %s %i way to add and %i to delete', async (role, adds, deletes) => {
  const list = { data: [ARTIFACT], metadata: { total: 1, page: 1, limit: 25 } };
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(list)))),
  );
  render(
    <QueryClientProvider client={signedIn(role)}>
      <MemoryRouter>
        <ArtifactsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText('Checkout design');
  expect(screen.queryAllByRole('button', { name: 'Add' })).toHaveLength(adds);
  expect(screen.queryAllByRole('button', { name: 'Delete Checkout design' })).toHaveLength(deletes);
});
