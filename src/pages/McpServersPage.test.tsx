import { ToastProbe, meAs, signedIn, toastText, writes } from '../test/helpers';
import { render, screen, waitFor, within } from '@testing-library/react';
import type { McpServer, Permission, Role } from '../api/types';
import { Component as McpServersPage } from './McpServersPage';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { AppShell } from '../components/AppShell';
import { MemoryRouter } from 'react-router';
import { toast } from '../lib/toast';

type User = ReturnType<typeof userEvent.setup>;

const TOKEN: string = 'sk-secret-0123456789';

const DOCS: McpServer = {
  id: 's-docs',
  name: 'docs',
  url: 'https://mcp.acme.example/mcp',
  auth_type: 'bearer',
  enabled: true,
  all_organizations: false,
  organizations: ['gone-org'],
  stations: ['plan'],
  token_set: true,
  token_readable: true,
  token_saved: '2026-12-28T10:00:00.000Z',
  created: '2026-12-28T10:00:00.000Z',
  modified: '2026-12-28T10:00:00.000Z',
};

const json = (body: unknown, status: number = 200): Response =>
  new Response(JSON.stringify(body), { status });

const isDelete = (init?: RequestInit): boolean => init?.method === 'DELETE';

function answerWrite(init: RequestInit, refusal?: () => Response): Response {
  if (refusal) return refusal();

  const answer: Response = isDelete(init) ? new Response(null, { status: 204 }) : json(DOCS);

  return answer;
}

interface Setup {
  role?: Role;
  permissions?: Permission[];
  servers?: McpServer[];
  list?: () => Response;
  refusal?: () => Response;
}

function renderPage({ role = 'admin', permissions, servers = [DOCS], list, refusal }: Setup = {}): {
  user: User;
  client: QueryClient;
} {
  const me = { ...meAs(role), ...(permissions && { permissions }) };
  const listed = (): Response => json({ data: servers, metadata: { total: servers.length } });
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const url: string = String(input);
      if (url.endsWith('/users/me')) return json(me);
      if (url.endsWith('/organizations')) return json({ data: [{ login: 'acme', name: 'Acme' }] });
      if (!url.includes('/mcp-servers')) return json({ data: [], metadata: { total: 0 } });
      if (init?.method) return answerWrite(init, refusal);

      return (list ?? listed)();
    }),
  );

  const client: QueryClient = signedIn(role);
  client.setQueryData(['me'], me);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <McpServersPage />
        <AppShell />
        <ToastProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return { user: userEvent.setup(), client };
}

// NOTE: everything the app keeps that a token could be in.
function kept(client: QueryClient): string {
  const queries = client.getQueryCache().getAll();
  const mutations = client.getMutationCache().getAll();
  const all: string = JSON.stringify([
    queries.map(({ state }) => state),
    mutations.map(({ state }) => state),
    { ...localStorage },
    { ...sessionStorage },
    window.location.href,
  ]);

  return all;
}

async function openAdd(user: User): Promise<HTMLElement> {
  await user.click(await screen.findByRole('button', { name: 'Add server' }));

  return screen.getByRole('dialog');
}

async function openEdit(user: User): Promise<HTMLElement> {
  await user.click(await screen.findByRole('button', { name: 'Edit docs' }));

  return screen.getByRole('dialog');
}

const save = (user: User): Promise<void> =>
  user.click(screen.getByRole('button', { name: 'Save' }));

afterEach(() => {
  vi.unstubAllGlobals();
  toast('');
});

describe('who sees it', () => {
  it('lists the servers for an admin, with the menu item and both notes', async () => {
    renderPage();
    const row = await screen.findByRole('listitem', { name: 'docs' });
    expect(row).toHaveTextContent('Bearer token');
    expect(row).toHaveTextContent('Token set');
    expect(row).toHaveTextContent('gone-org');
    expect(screen.getByRole('link', { name: 'MCP servers' })).toBeInTheDocument();
    expect(screen.getByText(/applies from the next run/)).toHaveTextContent('extraEgress');
  });

  it('shows a member neither the menu item nor the page', async () => {
    renderPage({ role: 'member' });
    expect(await screen.findByRole('heading', { name: /is for admins/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'MCP servers' })).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalledWith('/api/v1/mcp-servers', expect.anything());
  });

  it.each<{ name: string; setup: Setup; says: RegExp }>([
    {
      name: 'an admin of a forge without the permission',
      setup: { permissions: ['users:manage'] },
      says: /too old/,
    },
    {
      name: 'a forge without the routes',
      setup: { list: () => json({ description: 'Not Found' }, 404) },
      says: /too old/,
    },
    {
      name: 'a forge without its key',
      setup: {
        list: () => json({ description: 'AI_CREDENTIALS_KEY is not set' }, 409),
      },
      says: /AI_CREDENTIALS_KEY is not set/,
    },
  ])('tells $name why there is nothing to manage', async ({ setup, says }) => {
    renderPage(setup);
    expect(await screen.findByText(says)).toBeInTheDocument();
  });

  it('says that a token cannot be read', async () => {
    renderPage({ servers: [{ ...DOCS, token_readable: false }] });
    expect(await screen.findByText('Token unreadable, replace it')).toBeInTheDocument();
  });
});

describe('adding and editing', () => {
  it('adds a server with a header token by keyboard, and keeps the token nowhere', async () => {
    const { user, client } = renderPage({ servers: [] });
    await openAdd(user);
    expect(screen.getByLabelText(/^Name/)).toHaveFocus();
    await user.keyboard('wiki');
    await user.type(screen.getByLabelText('URL'), 'https://wiki.example.com/mcp');
    await user.click(screen.getByRole('radio', { name: 'Token in a header' }));
    await user.type(screen.getByLabelText('Header name'), 'X-API-Key');
    await user.type(screen.getByLabelText('Token'), `${TOKEN}{Enter}`);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    expect(writes()).toEqual([
      {
        url: '/api/v1/mcp-servers',
        method: 'POST',
        body: {
          name: 'wiki',
          url: 'https://wiki.example.com/mcp',
          auth_type: 'header',
          auth_header: 'X-API-Key',
          all_organizations: true,
          stations: ['plan', 'build', 'review'],
          token: TOKEN,
        },
      },
    ]);
    await waitFor(() => expect(kept(client)).not.toContain(TOKEN));
  });

  it.each([
    { name: 'keeps the saved token', token: undefined },
    { name: 'replaces the token', token: TOKEN },
  ])('$name on an edit, and keeps a saved organization', async ({ token }) => {
    const { user } = renderPage();
    const dialog = await openEdit(user);
    expect(dialog).toHaveTextContent('A token is set');
    expect(within(dialog).queryByLabelText('Token')).not.toBeInTheDocument();
    if (token) {
      await user.click(screen.getByRole('button', { name: 'Replace token' }));
      expect(screen.getByLabelText('Token')).toHaveValue('');
      await user.keyboard(token);
    }
    await save(user);

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toStrictEqual({
      url: '/api/v1/mcp-servers/s-docs',
      method: 'PATCH',
      body: {
        name: 'docs',
        url: DOCS.url,
        auth_type: 'bearer',
        all_organizations: false,
        organizations: ['gone-org'],
        stations: ['plan'],
        ...(token && { token }),
      },
    });
  });

  it('keeps the saved token when the replacing field is left empty', async () => {
    const { user } = renderPage();
    await openEdit(user);
    await user.click(screen.getByRole('button', { name: 'Replace token' }));
    await user.keyboard('  ');
    await user.click(await screen.findByRole('checkbox', { name: 'acme' }));
    await save(user);
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]?.body).not.toHaveProperty('token');
    expect(writes()[0]?.body).toHaveProperty('organizations', ['acme', 'gone-org']);
  });

  it('asks for what a new server still needs', async () => {
    const { user } = renderPage();
    await openAdd(user);
    await user.click(screen.getByRole('radio', { name: 'Token in a header' }));
    await save(user);
    expect(screen.getByText('Give the server a name.')).toBeInTheDocument();
    expect(screen.getByText('Give the server’s address.')).toBeInTheDocument();
    expect(screen.getByText('Name the header.')).toBeInTheDocument();
    expect(screen.getByText('Paste the token.')).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it('sends nothing until organizations and stations are picked', async () => {
    const { user } = renderPage();
    await openEdit(user);
    await user.click(screen.getByRole('checkbox', { name: 'gone-org' }));
    await user.click(screen.getByRole('checkbox', { name: 'Plan' }));
    await save(user);
    expect(screen.getByText('Pick at least one organization.')).toBeInTheDocument();
    expect(screen.getByText('Pick at least one station.')).toBeInTheDocument();
    expect(writes()).toEqual([]);
  });

  it('shows forge’s refusal at the form, and forgets the token once it closes', async () => {
    const taken: string = "An MCP server named 'docs' already exists";
    const { user, client } = renderPage({ refusal: () => json({ description: taken }, 409) });
    await openEdit(user);
    await user.click(screen.getByRole('button', { name: 'Replace token' }));
    await user.keyboard(TOKEN);
    await save(user);
    expect(await screen.findByText(taken)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(kept(client)).not.toContain(TOKEN));
    await openEdit(user);
    expect(screen.queryByLabelText('Token')).not.toBeInTheDocument();
  });

  it('makes the network rule stand out for a private address', async () => {
    const { user } = renderPage();
    await openAdd(user);
    await user.type(screen.getByLabelText('URL'), 'https://docs.svc/mcp');
    expect(screen.queryByText(/looks private/)).not.toBeInTheDocument();
    await user.tab();
    expect(screen.getByText(/looks private/)).toHaveAttribute('role', 'alert');
  });
});

describe('the list', () => {
  it('turns a server off', async () => {
    const { user } = renderPage();
    await user.click(await screen.findByRole('switch', { name: 'Use docs' }));
    expect(writes()).toEqual([
      { url: '/api/v1/mcp-servers/s-docs', method: 'PATCH', body: { enabled: false } },
    ]);
  });

  it('takes a server that is already gone as removed', async () => {
    const { user } = renderPage({ refusal: () => json({ description: 'gone' }, 404) });
    await user.click(await screen.findByRole('button', { name: 'Remove docs' }));
    await user.click(screen.getByRole('button', { name: 'Click again to remove docs' }));
    await waitFor(() => expect(toastText()).toBe('docs removed.'));
  });

  it('removes on the second click, after saying what stays', async () => {
    const { user } = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Remove docs' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Revoke the token at the provider');
    expect(writes()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Click again to remove docs' }));
    await waitFor(() => expect(toastText()).toBe('docs removed.'));
    expect(writes()).toEqual([{ url: '/api/v1/mcp-servers/s-docs', method: 'DELETE' }]);
  });
});
