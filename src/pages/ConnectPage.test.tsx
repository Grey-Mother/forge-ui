import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { OauthInteraction } from '../api/types';
import { signedIn, writes } from '../test/helpers';
import { ConnectPage, ResumePage } from './ConnectPage';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const goTo = vi.fn();

const asks: OauthInteraction = {
  client: { name: 'Claude Code', host: 'claude.ai', known: true, redirect_host: 'localhost' },
  access: ['read', 'write', 'approve'],
};

function open(path: string, answer: (method?: string) => Response = () => json(asks)) {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((_url, init) => Promise.resolve(answer(init?.method))),
  );
  render(
    <QueryClientProvider client={signedIn('approver')}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/connect" element={<ResumePage />} />
          <Route path="/connect/:uid" element={<ConnectPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.stubGlobal('location', { ...window.location, replace: goTo }));
afterEach(() => {
  vi.unstubAllGlobals();
  goTo.mockReset();
});

it('takes someone who just signed in back to what their client asked', () => {
  open('/connect?client_id=x&state=1');
  expect(goTo).toHaveBeenCalledExactlyOnceWith('/oauth/authorize?client_id=x&state=1');
});

it('offers an approver to approve, but does not pick it for them', async () => {
  open('/connect/abc');
  expect(await screen.findByRole('heading', { name: 'Connect Claude Code?' })).toBeVisible();
  expect(screen.getByRole('radio', { name: 'Read, write and approve' })).not.toBeChecked();
  expect(screen.getByRole('radio', { name: 'Read and write' })).toBeChecked();
  expect(screen.getByText(/maya@example.com/)).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});

it.each([
  { button: 'Allow', body: { decision: 'allow', access: 'write' } },
  { button: 'Cancel', body: { decision: 'refuse' } },
])('sends $button to forge, and goes on to the client', async ({ button, body }) => {
  open('/connect/abc', (method) => json(method ? { url: 'https://forge/next' } : asks));
  await userEvent.click(await screen.findByRole('button', { name: button }));
  await waitFor(() => expect(goTo).toHaveBeenCalledExactlyOnceWith('https://forge/next'));
  expect(writes()).toEqual([{ url: '/api/v1/oauth/interactions/abc', method: 'POST', body }]);
});

it('warns about an app forge does not know, with who made it and where the answer goes', async () => {
  const client = { name: 'Claude', host: 'evil.example', known: false, redirect_host: 'b.example' };
  open('/connect/abc', () => json({ ...asks, client }));
  const warning = await screen.findByRole('alert');
  expect(warning).toHaveTextContent('evil.example');
  expect(warning).toHaveTextContent('b.example');
});

it('does not let a program on the computer look like a site', async () => {
  const client = { ...asks.client, known: false, redirect_host: 'claude.ai:' };
  open('/connect/abc', () => json({ ...asks, client }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'your answer goes to the program on your computer that opens “claude.ai:” links',
  );
});

it('says to start again when the sign-in is over', async () => {
  open('/connect/failed', () => json({ description: 'Over' }, 404));
  expect(await screen.findByText(/Start again in your AI client/)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
});

it('picks read for someone who may only read', async () => {
  open('/connect/abc', (method) =>
    json(method ? { url: 'https://forge/next' } : { ...asks, access: ['read'] }),
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Allow' }));
  await waitFor(() => expect(writes()).toHaveLength(1));
  expect(writes()[0]).toMatchObject({ body: { decision: 'allow', access: 'read' } });
});

it('says why forge refused the answer, and lets the person try again', async () => {
  const description = 'The website of this app does not answer: try again in a minute';
  open('/connect/abc', (method) => (method ? json({ description }, 409) : json(asks)));
  await userEvent.click(await screen.findByRole('button', { name: 'Allow' }));
  expect(await screen.findByText(description)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Allow' })).toBeEnabled();
  expect(goTo).not.toHaveBeenCalled();
});

it('says why forge cannot show who asks', async () => {
  open('/connect/abc', () => json({ description: 'The website does not answer' }, 409));
  expect(await screen.findByRole('heading', { name: 'This did not work' })).toBeVisible();
  expect(screen.getByText(/The website does not answer/)).toBeVisible();
});
