import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { CreateToken, Role, Token } from '../api/types';
import { ToastProbe, meAs, signedIn, toastText } from '../test/helpers';
import { McpSetup } from './McpSetup';

const DAY_MS: number = 86_400_000;
const at = (days: number): string => new Date(Date.now() + days * DAY_MS).toISOString();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const token = (id: string, change: Partial<Token> = {}): Token => ({
  id,
  name: id,
  access: 'write',
  expires: at(90),
  created: at(0),
  ...change,
});

afterEach(() => vi.unstubAllGlobals());

/** The setup against a forge that keeps `tokens`, or has no sign-in. */
function renderSetup({
  role = 'member',
  tokens = [],
  signInOff = false,
  answer,
}: {
  role?: Role;
  tokens?: Token[];
  signInOff?: boolean;
  /** Answers instead of forge, when it has one. `lists` is how often the tokens were read. */
  answer?: (method: string, lists: number) => Promise<Response> | undefined;
} = {}) {
  let saved: Token[] = tokens;
  let lists: number = 0;
  const sent: CreateToken[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const method: string = init?.method ?? 'GET';
      if (method === 'GET') lists += 1;
      if (method === 'DELETE') saved = saved.filter(({ id }) => !String(input).endsWith(`/${id}`));
      const other = answer?.(method, lists);
      if (other) return other;
      if (signInOff) return Promise.resolve(json({ description: 'Sign-in is off' }, 409));
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as CreateToken;
        sent.push(body);
        saved = [token('new', body), ...saved];
        return Promise.resolve(json({ ...saved[0], token: 'forge_secret' }, 201));
      }
      if (init?.method === 'DELETE') {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.resolve(json({ data: saved }));
    }),
  );
  render(
    <QueryClientProvider client={signedIn(role)}>
      <McpSetup me={meAs(role)} />
      <ToastProbe />
    </QueryClientProvider>,
  );

  return sent;
}

const newToken = () => screen.getByRole('button', { name: 'New token' });
const openDialog = async () => {
  await waitFor(() => expect(newToken()).toBeEnabled());
  await userEvent.click(newToken());
};
const createToken = async () => {
  await openDialog();
  await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'mine{Enter}');
};
const revoke = async (name: string) => {
  await userEvent.click(await screen.findByRole('button', { name: `Revoke ${name}` }));
  await userEvent.click(screen.getByRole('button', { name: `Click again to revoke ${name}` }));
};
const MCP_URL: string = `${window.location.origin}/mcp`;

it('fills a new token into the setup of every client that cannot sign in by itself', async () => {
  const sent = renderSetup();
  await openDialog();
  await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), ' my laptop {Enter}');
  expect(await screen.findByText('forge_secret')).toBeVisible();
  expect(sent).toEqual([{ name: 'my laptop', access: 'write', expires_in_days: 90 }]);
  expect(screen.getByText(/claude mcp add/).textContent).toBe(
    `claude mcp add --transport http --scope user forge ${MCP_URL}`,
  );
  expect(screen.queryByText(/already in the setup/)).toBeNull();
  await userEvent.click(screen.getByRole('radio', { name: 'Cursor' }));
  expect(screen.getByText(/already in the setup/)).toBeVisible();
  expect(JSON.parse(screen.getByText(/mcpServers/).textContent ?? '')).toEqual({
    mcpServers: { forge: { url: MCP_URL, headers: { Authorization: 'Bearer forge_secret' } } },
  });
  const cursor: string = screen.getByRole('link', { name: 'Add to Cursor' }).getAttribute('href')!;
  expect(JSON.parse(atob(new URL(cursor).searchParams.get('config')!))).toEqual({
    url: MCP_URL,
    headers: { Authorization: 'Bearer forge_secret' },
  });
  await userEvent.click(screen.getByRole('radio', { name: 'VS Code' }));
  expect(JSON.parse(screen.getByText(/mcpServers/).textContent ?? '')).toEqual({
    mcpServers: {
      forge: {
        type: 'http',
        url: MCP_URL,
        headers: { Authorization: 'Bearer forge_secret' },
        tools: ['*'],
      },
    },
  });
  await userEvent.click(screen.getByRole('radio', { name: 'Other' }));
  expect(screen.getByText(/^URL:/)).toHaveTextContent('Authorization: Bearer forge_secret');
});

it('asks for a name before it creates a token', async () => {
  const sent = renderSetup();
  await openDialog();
  await userEvent.click(screen.getByRole('button', { name: 'Create token' }));
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveAccessibleDescription(/name/);
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus();
  expect(sent).toEqual([]);
});

it('creates a token with the expiration and access that were picked', async () => {
  const sent = renderSetup({ role: 'approver' });
  await openDialog();
  expect(screen.getByRole('radio', { name: 'Read and write' })).toBeChecked();
  await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'x');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Expiration' }), '30 days');
  const approve = screen.getByRole('radio', { name: 'Read, write and approve' });
  expect(approve).toHaveAccessibleDescription(/merges its pull requests/);
  await userEvent.click(approve);
  await userEvent.click(screen.getByRole('button', { name: 'Create token' }));
  await waitFor(() =>
    expect(sent).toEqual([{ name: 'x', access: 'approve', expires_in_days: 30 }]),
  );
});

it.each<{ role: Role; names: string[] }>([
  { role: 'viewer', names: ['Read only'] },
  { role: 'member', names: ['Read only', 'Read and write'] },
])('offers a $role only what their role can do', async ({ role, names }) => {
  renderSetup({ role });
  await openDialog();
  const choices = within(screen.getByRole('dialog')).getAllByRole('radio');
  expect(choices.map((choice) => choice.getAttribute('aria-label'))).toEqual(names);
});

it('offers no one-click link before there is a token to put in it', async () => {
  renderSetup();
  await userEvent.click(screen.getByRole('radio', { name: 'Cursor' }));
  expect(screen.queryByRole('link', { name: 'Add to Cursor' })).toBeNull();
  expect(screen.getByText(/Create a token below first/)).toBeVisible();
});

it('lists an app with who published it, next to a token, and revokes it', async () => {
  renderSetup({ tokens: [token('app', { host: 'claude.ai' }), token('laptop')] });
  expect(await screen.findAllByText(/App by/)).toHaveLength(1);
  expect(screen.getByText(/App by claude.ai/)).toBeVisible();
  // NOTE: the name is the same on every computer, so this is what tells two of them apart.
  expect(screen.getByText(/^connected /)).toBeVisible();
  await revoke('app');
  await waitFor(() => expect(screen.queryByText(/App by/)).toBeNull());
  expect(screen.getByText('laptop')).toBeVisible();
});

it('tells when each token was last used', async () => {
  renderSetup({ tokens: [token('laptop', { last_used: at(-2) }), token('spare')] });
  expect(await screen.findByText(/last used 2d ago/)).toBeVisible();
  expect(screen.getByText(/never used/)).toBeVisible();
});

it('revokes a token on the second click, and says which one expired', async () => {
  renderSetup({ tokens: [token('laptop'), token('old', { expires: at(-1) })] });
  expect(await screen.findByText(/^expired/)).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Revoke laptop' }));
  expect(screen.getByText('laptop')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Click again to revoke laptop' }));
  await waitFor(() => expect(screen.queryByText('laptop')).toBeNull());
  expect(toastText()).toContain('laptop');
  expect(screen.getByText('old')).toBeVisible();
});

it('leaves tokens out when forge runs without sign-in', async () => {
  renderSetup({ signInOff: true });
  expect(await screen.findByText(/no token is needed/)).toBeVisible();
  expect(screen.getByText(/claude mcp add/)).not.toHaveTextContent('Authorization');
});

it('shows a new token at once, also while the list still loads, with the focus on its copy button', async () => {
  renderSetup({
    answer: (method, lists) =>
      method === 'GET' && lists > 1 ? new Promise<Response>(() => undefined) : undefined,
  });
  await createToken();
  expect(await screen.findByText('forge_secret')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Copy the token' })).toHaveFocus();
  await userEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.queryByText(/forge_secret/)).toBeNull();
  expect(newToken()).toHaveFocus();
});

it('keeps the dialog, and what was typed, when forge refuses the token', async () => {
  renderSetup({
    answer: (method) =>
      method === 'POST' ? Promise.resolve(json({ description: 'Not today' }, 403)) : undefined,
  });
  await createToken();
  expect(await screen.findByText('Not today')).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('mine');
});

it.each([504, 404])('forgets a new token whose revoke was answered with %i', async (status) => {
  renderSetup({
    answer: (method) =>
      method === 'DELETE' ? Promise.resolve(json({ description: 'Lost' }, status)) : undefined,
  });
  await createToken();
  expect(await screen.findByText('forge_secret')).toBeVisible();
  await revoke('mine');
  await waitFor(() => expect(screen.queryByText(/forge_secret/)).toBeNull());
});

it('puts the focus on New token after a revoke', async () => {
  renderSetup({ tokens: [token('laptop')] });
  await revoke('laptop');
  await waitFor(() => expect(screen.queryByText('laptop')).toBeNull());
  expect(newToken()).toHaveFocus();
});

it('says when the tokens cannot be loaded', async () => {
  renderSetup({
    answer: () => Promise.resolve(json({ description: 'Forge is tired' }, 403)),
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('Forge is tired');
});

it('tells a viewer what they can do, also with a token from before', async () => {
  renderSetup({ role: 'viewer', tokens: [token('old')] });
  expect(await screen.findByText(/read only with your role/)).toBeVisible();
  expect(screen.queryByText(/Create a forge ticket/)).toBeNull();
  expect(screen.queryByText(/Approve the plan/)).toBeNull();
});
