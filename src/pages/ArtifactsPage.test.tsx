import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setPref } from '../lib/prefs';
import { Component as ArtifactsPage } from './ArtifactsPage';

const NOW: string = new Date().toISOString();
const artifact = (id: string, type: string, name: string) => ({
  id,
  type,
  name,
  user_id: '*',
  created: NOW,
  modified: NOW,
});
const PLAN = artifact('a1', 'plan', 'Flow metrics');
const DATA = artifact('a2', 'data', 'Runs and cost');
const TICKET = {
  id: 't1',
  key: 'GM-017',
  title: 'Metrics',
  station: 'plan',
  status: 'waiting',
  created: NOW,
};

const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  const list = (data: unknown[]) => ({ data, metadata: { total: data.length } });
  const body: unknown =
    init?.method === 'DELETE'
      ? undefined
      : url.includes('/v1/tickets?')
        ? list([TICKET])
        : url.includes('/v1/artifacts?')
          ? list([PLAN, DATA])
          : url.endsWith('/v1/tickets/t1')
            ? { ...TICKET, artifacts: [PLAN] }
            : { ...DATA, content: 'Stage,Runs\nPlan,2' };
  return Promise.resolve(new Response(JSON.stringify(body)));
});
const writes = (): string[] =>
  fetchMock.mock.calls.flatMap(([url, init]) => (init?.method ? [`${init.method} ${url}`] : []));
const press = (key: string) => fireEvent.keyDown(document.body, { key });

beforeEach(() => {
  setPref('me', 'maya');
  vi.stubGlobal('fetch', fetchMock);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ArtifactsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockClear();
});

it('keeps an artifact its ticket has, and detaches it', async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Flow metrics/ }));
  await screen.findByText('1 ticket');
  // Escape leaves the picker, not the card.
  fireEvent.click(screen.getByRole('button', { name: 'Attach to a ticket' }));
  fireEvent.keyDown(screen.getByLabelText('Find a ticket'), { key: 'Escape' });
  expect(screen.getByRole('heading', { name: 'Flow metrics' }).closest('[inert]')).toBeNull();
  press('Backspace');
  expect(screen.queryByText('Undo')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Detach from GM-017' }));
  await screen.findByText('No tickets yet');
  await waitFor(() => expect(writes()).toEqual(['DELETE /api/v1/tickets/t1/artifacts/a1']));
});

it('opens an artifact in a drawer, and closes it back to its card', async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Runs and cost/ }));
  // The whole card shimmers until its content and its tickets are in.
  expect(screen.getByRole('region', { name: 'Runs and cost' })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  expect(screen.queryByRole('button', { name: 'Open ↗' })).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Open ↗' }));
  const drawer = within(screen.getByRole('dialog', { name: 'Runs and cost' }));
  await drawer.findByRole('cell', { name: 'Plan' });
  fireEvent.click(drawer.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: 'Open ↗' }).closest('[inert]')).toBeNull();
});

it('sends a delete only once it can no longer be undone', async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Runs and cost/ }));
  await screen.findByRole('cell', { name: 'Plan' });
  await screen.findByText('No tickets yet');
  vi.useFakeTimers();
  press('Backspace');
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await act(() => vi.advanceTimersByTimeAsync(8000));
  expect(writes()).toEqual([]);

  press('Backspace');
  expect(screen.queryByRole('button', { name: /Runs and cost/ })).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(6900));
  expect(writes()).toEqual([]);
  await act(() => vi.advanceTimersByTimeAsync(200));
  expect(writes()).toEqual(['DELETE /api/v1/artifacts/a2']);
});

it('starts a new artifact in its content, and stays in the name while it is typed', async () => {
  await screen.findByRole('button', { name: /Flow metrics/ });
  press('n');
  expect(screen.getByLabelText('Content')).toHaveFocus();
  const name = screen.getByLabelText('Name');
  name.focus();
  fireEvent.change(name, { target: { value: 'F' } });
  expect(name).toHaveFocus();
});

it('tells what a new artifact is from its text, and names it', async () => {
  await screen.findByRole('button', { name: /Flow metrics/ });
  press('n');
  const add = screen.getByRole('button', { name: 'Add artifact' });
  expect(add).toHaveProperty('disabled', true);
  fireEvent.change(screen.getByLabelText('Content'), { target: { value: 'example.com/docs' } });
  expect(screen.getByLabelText('Name')).toHaveProperty('value', 'example.com/docs');
  fireEvent.click(add);
  await waitFor(() => expect(writes()).toEqual(['POST /api/v1/artifacts']));
  const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
  expect(JSON.parse(String(post?.[1]?.body))).toEqual({
    type: 'link',
    name: 'example.com/docs',
    content: 'https://example.com/docs',
  });
});
