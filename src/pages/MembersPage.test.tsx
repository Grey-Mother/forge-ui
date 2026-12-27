import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { InviteUser, Role, UpdateUser, User } from '../api/types';
import { AppShell } from '../components/AppShell';
import { ToastProbe, meAs, signedIn, toastText, writes } from '../test/helpers';
import { toast } from '../lib/toast';
import { Component as MembersPage } from './MembersPage';

const person = (name: string, over: Partial<User> = {}): User => ({
  id: `u-${name.toLowerCase()}`,
  email: `${name.toLowerCase()}@example.com`,
  name: `${name} Levi`,
  role: 'member',
  status: 'active',
  invited_by: 'maya@example.com',
  created: '2026-12-02T10:00:00.000Z',
  modified: '2026-12-02T10:00:00.000Z',
  ...over,
});
const PEOPLE: User[] = [
  person('Noa', { role: 'approver' }),
  person('Maya', { name: 'Maya Cohen', role: 'admin' }),
  person('Sam', { name: undefined, status: 'invited' }),
  person('Jonas', { status: 'disabled' }),
];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const copied = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => copied.mockReset().mockResolvedValue());
afterEach(() => {
  vi.unstubAllGlobals();
  toast('');
});

function renderMembers({
  role = 'admin',
  people = PEOPLE,
  refusal,
  shell = false,
}: { role?: Role; people?: User[]; refusal?: () => Response; shell?: boolean } = {}) {
  let saved: User[] = people;
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      if (url.endsWith('/users/me')) return Promise.resolve(json(meAs(role)));
      if (init?.body && refusal) return Promise.resolve(refusal());
      if (init?.method === 'DELETE') {
        saved = saved.map((user) => ({ ...user, ai_credentials: undefined }));
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      const body = init?.body && (JSON.parse(String(init.body)) as InviteUser & UpdateUser);
      if (body && init?.method === 'POST') {
        const user = person('New', { ...body, name: undefined, status: 'invited' });
        saved = [...saved, user];
        return Promise.resolve(json(user, 201));
      }
      if (body) {
        saved = saved.map((user) => (url.endsWith(user.id) ? { ...user, ...body } : user));
        return Promise.resolve(json(saved.find(({ id }) => url.endsWith(id))));
      }
      return Promise.resolve(json({ data: saved, metadata: { total: saved.length } }));
    }),
  );
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(copied);
  render(
    <QueryClientProvider client={signedIn(role)}>
      <MemoryRouter>
        <MembersPage />
        {shell && <AppShell />}
        <ToastProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return user;
}

const row = (name: string) => screen.findByRole('listitem', { name });
const rows = () =>
  within(screen.getByRole('list', { name: 'Members' }))
    .queryAllByRole('listitem')
    .map((item) => item.getAttribute('aria-label'));
const invite = async (user: ReturnType<typeof userEvent.setup>, email: string) => {
  await screen.findByRole('listitem', { name: 'Noa Levi' });
  await user.click(screen.getByRole('button', { name: /^Invite/ }));
  await user.type(screen.getByRole('textbox', { name: 'Email address' }), `${email}{Enter}`);
};

it.each<Role>(['viewer', 'member', 'approver'])('shows a %s no list', (role) => {
  renderMembers({ role });
  expect(screen.getByRole('heading')).toHaveTextContent('Members is for admins');
  expect(screen.queryByRole('list')).toBeNull();
});

it('lists you first, then who is invited, and counts only who is active', async () => {
  renderMembers();
  await row('Noa Levi');
  expect(rows()).toEqual(['Maya Cohen', 'sam@example.com', 'Noa Levi']);
  expect(screen.getByText('2')).toBeInTheDocument();
  expect(within(await row('Maya Cohen')).queryByRole('button')).toBeNull();
});

it('changes a role at once, and Undo puts it back', async () => {
  const user = renderMembers({ shell: true });
  await row('Noa Levi');
  await user.click(screen.getByRole('button', { name: 'Role of Noa Levi: Approver' }));
  await user.click(screen.getByRole('menuitemradio', { name: /^Admin/ }));
  await waitFor(() => expect(toastText()).toBe('Noa Levi is now an Admin.'));
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  await screen.findByRole('button', { name: 'Role of Noa Levi: Approver' });
  expect(writes().map(({ body }) => body)).toEqual([{ role: 'admin' }, { role: 'approver' }]);
});

it('removes a person, and restores them from the removed ones', async () => {
  const user = renderMembers();
  await user.click(within(await row('Noa Levi')).getByRole('button', { name: /^Remove/ }));
  expect(writes()).toEqual([]);
  await user.click(screen.getByRole('button', { name: 'Really remove Noa Levi?' }));
  await waitFor(() => expect(rows()).toEqual(['Maya Cohen', 'sam@example.com']));
  await user.click(screen.getByText('Removed (2)'));
  await user.click(screen.getByRole('button', { name: 'Restore Noa Levi as Approver' }));
  await waitFor(() => expect(rows()).toContain('Noa Levi'));
  expect(writes().map(({ body }) => body)).toEqual([{ status: 'disabled' }, { status: 'active' }]);
});

it('says why forge refuses a change', async () => {
  const user = renderMembers({ refusal: () => json({ description: 'Not now' }, 500) });
  await user.click(within(await row('Noa Levi')).getByRole('button', { name: /^Remove/ }));
  await user.click(screen.getByRole('button', { name: 'Really remove Noa Levi?' }));
  await waitFor(() => expect(toastText()).toContain('Not now'));
  expect(rows()).toContain('Noa Levi');
});

it('invites with the picked role, and copies the message', async () => {
  const user = renderMembers();
  await invite(user, 'New@Example.com');
  await screen.findByText('Message copied. Paste it to new@example.com.');
  expect(copied.mock.calls[0]![0]).toBe(
    `You’re invited to Forge. Sign in with Google as new@example.com: ${window.location.origin}`,
  );
  expect(writes()).toEqual([
    { url: '/api/v1/users', method: 'POST', body: { email: 'new@example.com', role: 'member' } },
  ]);
});

it('copies again without a second invite when the browser refused', async () => {
  const user = renderMembers();
  copied.mockRejectedValueOnce(new Error('denied'));
  await invite(user, 'new@example.com');
  await screen.findByText(/Send them this: You’re invited to Forge/);
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText(/^Message copied/);
  expect(writes()).toHaveLength(1);
});

it.each([
  { email: ' ', says: 'Enter an email address first.' },
  { email: 'maya', says: 'That doesn’t look like an email address.' },
  { email: 'sam@example.com', says: 'Already invited.' },
  { email: 'NOA@example.com', says: 'Noa Levi is already on the team.' },
])('sends nothing for "$email"', async ({ email, says }) => {
  const user = renderMembers();
  await invite(user, email);
  expect(await screen.findByText(says)).toBeVisible();
  expect(writes()).toEqual([]);
});

it('gives a removed person their access back instead of inviting them anew', async () => {
  const user = renderMembers();
  await invite(user, 'jonas@example.com');
  await screen.findByText(/^Message copied/);
  expect(writes()).toEqual([
    {
      url: '/api/v1/users/u-jonas',
      method: 'PATCH',
      body: { status: 'active', role: 'member' },
    },
  ]);
});

it('keeps the address after a press outside, and clears it on Escape', async () => {
  const user = renderMembers();
  await invite(user, 'half');
  await user.click(screen.getByRole('heading', { name: 'Members' }));
  expect(screen.queryByRole('form')).toBeNull();
  await user.click(screen.getByRole('button', { name: /^Invite/ }));
  expect(screen.getByRole('textbox', { name: 'Email address' })).toHaveValue('half');
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: /^Invite/ }));
  expect(screen.getByRole('textbox', { name: 'Email address' })).toHaveValue('');
});

it('filters from the "/" key, and shows everyone again', async () => {
  const user = renderMembers();
  await row('Noa Levi');
  await user.keyboard('/noa@');
  expect(rows()).toEqual(['Noa Levi']);
  expect(screen.getByText('1 of 2')).toBeInTheDocument();
  await user.keyboard('zz');
  await user.click(screen.getByRole('button', { name: 'Show everyone' }));
  expect(rows()).toHaveLength(3);
});

it('shows eight people, then more', async () => {
  const many = Array.from({ length: 10 }, (_, i) => person(`P${i}`));
  const user = renderMembers({ people: many });
  await row('P0 Levi');
  expect(rows()).toHaveLength(8);
  await user.click(screen.getByRole('button', { name: 'Show more' }));
  expect(rows()).toHaveLength(10);
});

it('shows who gave forge a Claude plan, and removes it on the second click', async () => {
  const plan = { user_id: 'u-noa', provider: 'claude', created: '2026-12-22T10:15:00Z' } as const;
  const user = renderMembers({
    people: PEOPLE.map((p) => (p.id === plan.user_id ? { ...p, ai_credentials: [plan] } : p)),
  });
  expect(within(await row('Noa Levi')).getByText('Claude plan')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Remove plan of Noa Levi' }));
  expect(writes()).toEqual([]);
  await user.click(screen.getByRole('button', { name: 'Click again to remove plan of Noa Levi' }));
  await waitFor(() => expect(screen.queryByText('Claude plan')).toBeNull());
  expect(toastText()).toBe('The Claude plan of Noa Levi was removed.');
  expect(screen.getByRole('heading', { name: 'Members' })).toHaveFocus();
  expect(writes()).toEqual([
    { url: '/api/v1/users/u-noa/ai-credentials/claude', method: 'DELETE' },
  ]);
});
