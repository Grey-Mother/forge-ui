import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiCredential, Me, Role } from '../api/types';
import { AccountMenu } from '../components/AccountMenu';
import { describeElement } from '../lib/comment';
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
      if (String(input).includes('/ai-credentials'))
        return Promise.resolve(json({ description: 'No AI plans here' }, 409));
      if (String(input).endsWith('/v1/organizations'))
        return Promise.resolve(
          organizations ? json(organizations) : json({ description: 'Not Found' }, 404),
        );
      return Promise.resolve(json(me));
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

  return screen.getByRole('textbox', { name: 'Your name' });
}

it.each<Role>(['viewer', 'member', 'approver', 'admin'])(
  'lets a %s pick a nickname, which shows at once',
  async (role) => {
    const field = renderSettings({ role });
    expect(field).toHaveAttribute('placeholder', 'Maya Cohen');
    await userEvent.clear(field);
    await userEvent.type(field, '  May {Enter}');
    await screen.findByRole('button', { name: 'Account: May' });
    expect(field).toHaveValue('May');
    expect(await screen.findByText('Saved')).toBeVisible();
    expect(writes()).toEqual([
      { url: '/api/v1/users/me', method: 'PATCH', body: { nickname: 'May' } },
    ]);
  },
);

it('goes back to the Google name when emptied, and saves when the field is left', async () => {
  const field = renderSettings({ nickname: 'May' });
  expect(field).toHaveValue('May');
  await userEvent.clear(field);
  await userEvent.tab();
  await screen.findByRole('button', { name: 'Account: Maya Cohen' });
  await waitFor(() => expect(field).toHaveValue('Maya Cohen'));
});

it.each([
  { status: 400, says: /Leave out @/ },
  { status: 409, says: /Sign-in is off/ },
])('keeps what was typed when forge answers $status, and says why', async ({ status, says }) => {
  const field = renderSettings({ refusal: () => json({ description: 'Sign-in is off' }, status) });
  await userEvent.clear(field);
  await userEvent.type(field, 'a@b{Enter}');
  expect(await screen.findByText(says)).toBeVisible();
  expect(field).toHaveValue('a@b');
  expect(field).toHaveAccessibleDescription(says);
  await userEvent.type(field, 'c');
  await waitFor(() => expect(screen.queryByText(says)).toBeNull());
});

it('saves only a change, and Escape takes back what was typed', async () => {
  const field = renderSettings({ nickname: 'May' });
  await userEvent.type(field, ' {Enter}');
  expect(field).toHaveValue('May');
  await userEvent.type(field, 'B{Escape}');
  expect(field).toHaveValue('May');
  expect(writes()).toEqual([]);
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

describe('AI plans', () => {
  const TOKEN: string = 'sk-ant-oat01-made-up';
  const PATH: string = '/api/v1/users/me/ai-credentials';
  const SAVED: AiCredential = {
    user_id: 'u-maya',
    provider: 'claude',
    created: '2026-12-22T10:15:00.000Z',
  };
  let stored: AiCredential[];

  beforeEach(() => {
    stored = [];
  });

  /** Settings against a forge that keeps `stored`, or answers `refusals` by method. */
  function renderPlans(refusals: Record<string, Response> = {}) {
    const answer = (url: string, method: string): Response => {
      if (url.endsWith('/health')) return json({ status: 'ok', dependencies: [] });
      if (url.includes('/tokens')) return json({ data: [] });
      if (!url.includes('/ai-credentials')) return json(meAs('member'));
      const refusal: Response | undefined = refusals[method];
      if (refusal) return refusal.clone();
      if (method === 'PUT') stored = [SAVED];
      if (method === 'DELETE') stored = [];
      if (method === 'DELETE') return new Response(null, { status: 204 });
      if (method === 'PUT') return json(SAVED);

      return json({ metadata: { limit: 50, page: 1, total: stored.length }, data: stored });
    };

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) =>
        Promise.resolve(answer(String(input), init?.method ?? 'GET')),
      ),
    );
    const client = signedIn('member');
    render(
      <QueryClientProvider client={client}>
        <SettingsPage />
        <ToastProbe />
      </QueryClientProvider>,
    );
    const section = within(screen.getByRole('region', { name: 'AI plans' }));

    return { client, section };
  }

  it('says since when a saved token is there, and shows it nowhere', async () => {
    const { client, section } = renderPlans();
    const field = await section.findByLabelText('Claude token');
    expect(section.getByText('claude setup-token')).toBeVisible();
    expect(field).toHaveAttribute('type', 'password');
    await userEvent.type(field, ` ${TOKEN} {Enter}`);
    expect(await section.findByText(/^since/)).toHaveTextContent('2026');
    expect(section.queryByLabelText('Claude token')).toBeNull();
    expect(toastText()).toBe('Your Claude plan is saved.');
    expect(document.body).not.toHaveFocus();
    expect(writes()).toEqual([{ url: `${PATH}/claude`, method: 'PUT', body: { token: TOKEN } }]);
    expect(document.documentElement.outerHTML).not.toContain(TOKEN);
    const kept = client.getMutationCache().getAll();
    expect(JSON.stringify(kept.map(({ state }) => state))).not.toContain(TOKEN);
  });

  it('leaves a token typed in the field out of a dev comment', async () => {
    const { section } = renderPlans();
    const field = await section.findByLabelText('Claude token');
    await userEvent.type(field, TOKEN);
    const form: HTMLElement = field.closest('form')!;
    const comments: string = JSON.stringify([field, form].map(describeElement));
    expect(field).toHaveValue(TOKEN);
    expect(comments).toContain('left out: it has a token');
    expect(comments).not.toContain(TOKEN);
  });

  it('replaces a token, and can leave it as it is', async () => {
    stored = [SAVED];
    const { section } = renderPlans();
    await userEvent.click(await section.findByRole('button', { name: 'Replace' }));
    expect(section.getByLabelText('Claude token')).toHaveFocus();
    await userEvent.click(section.getByRole('button', { name: 'Cancel' }));
    expect(section.queryByLabelText('Claude token')).toBeNull();
    await userEvent.click(section.getByRole('button', { name: 'Replace' }));
    await userEvent.type(section.getByLabelText('Claude token'), `${TOKEN}{Enter}`);
    await waitFor(() => expect(section.queryByLabelText('Claude token')).toBeNull());
    expect(writes()).toEqual([{ url: `${PATH}/claude`, method: 'PUT', body: { token: TOKEN } }]);
  });

  it('asks for a token before it saves anything', async () => {
    const { section } = renderPlans();
    await userEvent.click(await section.findByRole('button', { name: 'Save' }));
    expect(section.getByLabelText('Claude token')).toHaveAccessibleDescription(
      'Paste the token first.',
    );
    expect(writes()).toEqual([]);
  });

  it.each([
    {
      status: 400,
      description: 'token has the wrong format',
      says: 'This is not a Claude token. Paste what claude setup-token printed.',
    },
    { status: 500, description: 'Something broke', says: 'Something broke' },
  ])('says why when forge answers $status to a save', async ({ status, description, says }) => {
    const { section } = renderPlans({ PUT: json({ description }, status) });
    const field = await section.findByLabelText('Claude token');
    await userEvent.type(field, 'wrong{Enter}');
    await waitFor(() => expect(field).toHaveAccessibleDescription(says));
    expect(field).toHaveValue('wrong');
  });

  it('removes the token on the second click, and does nothing on the first', async () => {
    stored = [SAVED];
    const { section } = renderPlans();
    await userEvent.click(await section.findByRole('button', { name: 'Remove your Claude plan' }));
    expect(writes()).toEqual([]);
    await userEvent.click(
      section.getByRole('button', { name: 'Click again to remove your Claude plan' }),
    );
    expect(await section.findByLabelText('Claude token')).toBeVisible();
    expect(toastText()).toBe('Your Claude plan was removed.');
    expect(writes()).toEqual([{ url: `${PATH}/claude`, method: 'DELETE' }]);
  });

  it('takes a token that is already gone as removed', async () => {
    stored = [SAVED];
    const { section } = renderPlans({ DELETE: json({ description: 'None' }, 404) });
    await userEvent.dblClick(
      await section.findByRole('button', { name: 'Remove your Claude plan' }),
    );
    await waitFor(() => expect(toastText()).toBe('Your Claude plan was removed.'));
  });

  it.each([
    { problem: 'refused', says: /^Claude refused this token/ },
    { problem: 'limit', says: /^Your plan reached its limit/ },
  ] as const)('says that and when a token was $problem', async ({ problem, says }) => {
    const last_failed: string = '2026-12-23T08:00:00.000Z';
    stored = [{ ...SAVED, problem, last_failed }];
    const { section } = renderPlans();
    const line = await section.findByText(says);
    expect(line.querySelector('time')).toHaveAttribute('datetime', last_failed);
  });

  it('says when forge takes no AI plans, and asks only once', async () => {
    const { section } = renderPlans({ GET: json({ description: 'Off' }, 409) });
    expect(await section.findByText('Forge takes no AI plans here.')).toBeVisible();
    expect(section.queryByLabelText('Claude token')).toBeNull();
    const asked = vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes(PATH));
    expect(asked).toHaveLength(1);
  });

  it('says why the plans could not load, and offers no field', async () => {
    const { section } = renderPlans({ GET: json({ description: 'Not today' }, 403) });
    expect(await section.findByRole('alert')).toHaveTextContent('Not today');
    expect(section.queryByLabelText('Claude token')).toBeNull();
  });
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
  await screen.findByRole('heading', { name: 'Theme' });
  await waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/organizations$/), expect.anything()),
  );
  expect(screen.queryByRole('region', { name: 'GitHub' })).not.toBeInTheDocument();
});
