import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { Me, Role } from '../api/types';
import { AccountMenu } from '../components/AccountMenu';
import { ToastProbe, meAs, signedIn, toastText, writes } from '../test/helpers';
import { Component as SettingsPage } from './SettingsPage';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

afterEach(() => vi.unstubAllGlobals());

/** Settings against a forge that saves the nickname, trimmed, or answers `refusal`. */
function renderSettings({
  role = 'member',
  nickname,
  refusal,
  organizations,
}: {
  role?: Role;
  nickname?: string;
  refusal?: () => Response;
  /** What forge answers to GET /v1/organizations; without it, what a forge from before it had them does. */
  organizations?: unknown;
} = {}) {
  let me: Me = { ...meAs(role), ...(nickname && { nickname }) };
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      if (init?.method === 'PATCH') {
        if (refusal) return Promise.resolve(refusal());
        const sent = (JSON.parse(String(init.body)) as { nickname: string }).nickname.trim();
        me = { ...meAs(role), ...(sent && { nickname: sent }) };
      }
      if (String(input).endsWith('/v1/organizations'))
        return Promise.resolve(
          organizations ? json(organizations) : json({ description: 'Not Found' }, 404),
        );
      return Promise.resolve(
        json(String(input).endsWith('/health') ? { status: 'ok', dependencies: [] } : me),
      );
    }),
  );
  const client = signedIn(role);
  client.setQueryData(['me'], me);
  render(
    <QueryClientProvider client={client}>
      <AccountMenu />
      <SettingsPage />
      <ToastProbe />
    </QueryClientProvider>,
  );

  return screen.getByRole('textbox', { name: 'Nickname' });
}

it.each<Role>(['viewer', 'member', 'approver', 'admin'])(
  'lets a %s pick a nickname, which shows at once',
  async (role) => {
    const field = renderSettings({ role });
    expect(field).toHaveAttribute('placeholder', 'Maya Cohen');
    await userEvent.type(field, '  May {Enter}');
    await screen.findByRole('button', { name: 'Account: May' });
    expect(field).toHaveValue('May');
    expect(toastText()).toBe('You are now May.');
    expect(writes()).toEqual([
      { url: '/api/v1/users/me', method: 'PATCH', body: { nickname: '  May ' } },
    ]);
  },
);

it('goes back to the Google name when emptied', async () => {
  const field = renderSettings({ nickname: 'May' });
  expect(field).toHaveValue('May');
  await userEvent.clear(field);
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Account: Maya Cohen' });
  expect(toastText()).toContain('gone');
});

it.each([
  { status: 400, says: /Leave out @/ },
  { status: 409, says: /Sign-in is off/ },
])('keeps what was typed when forge answers $status, and says why', async ({ status, says }) => {
  const field = renderSettings({ refusal: () => json({ description: 'Sign-in is off' }, status) });
  await userEvent.type(field, 'a@b');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText(says)).toBeVisible();
  expect(field).toHaveFocus();
  expect(field).toHaveValue('a@b');
  expect(field).toHaveAccessibleDescription(says);
  await userEvent.type(field, 'c');
  await waitFor(() => expect(screen.queryByText(says)).toBeNull());
});

it('shows the name as others see it while it is typed, and saves only a change', async () => {
  const field = renderSettings({ nickname: 'May' });
  const save = screen.getByRole('button', { name: 'Save' });
  expect(save).toHaveAttribute('aria-disabled', 'true');
  await userEvent.type(field, ' {Enter}');
  expect(writes()).toEqual([]);
  await userEvent.type(field, 'B');
  expect(screen.getByText('May B')).toBeVisible();
  expect(save).toHaveAttribute('aria-disabled', 'false');
  await userEvent.clear(field);
  expect(screen.getByText('Maya Cohen')).toBeVisible();
});

it('switches the theme from the keyboard, and keeps it', async () => {
  renderSettings();
  screen.getByRole('radio', { name: 'Light' }).focus();
  await userEvent.keyboard('{ArrowRight}');
  expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
  expect(document.documentElement).toHaveClass('dark');
  await userEvent.click(screen.getByRole('radio', { name: 'Light' }));
  expect(document.documentElement).not.toHaveClass('dark');
});

it('keeps what is typed while a save is on its way', async () => {
  const field = renderSettings();
  await userEvent.type(field, 'May{Enter} B');
  await screen.findByRole('button', { name: 'Account: May' });
  await waitFor(() => expect(toastText()).toBe('You are now May.'));
  expect(field).toHaveValue('May B');
});

it('switches the theme back and forth when the browser blocks storage', async () => {
  const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  renderSettings();
  await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
  expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
  await userEvent.click(screen.getByRole('radio', { name: 'Light' }));
  expect(document.documentElement).not.toHaveClass('dark');
  blocked.mockRestore();
});

it('lists the GitHub organizations forge works in, with the default one marked', async () => {
  renderSettings({
    organizations: {
      data: [
        { login: 'acme', name: 'Acme', default: true },
        { login: 'acme-labs', name: 'acme-labs', default: false },
      ],
    },
  });
  const list = await screen.findByRole('list', { name: 'GitHub organizations' });
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['Acmedefault', 'acme-labs']);
});

it('shows no GitHub section for a forge from before it had organizations', async () => {
  renderSettings();
  await screen.findByText('forge');
  expect(screen.queryByRole('region', { name: 'GitHub' })).not.toBeInTheDocument();
});
