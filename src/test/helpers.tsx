import type { QueryClient } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import { createQueryClient } from '../api/queries';
import type { Me, Permission, Role } from '../api/types';
import { useToast } from '../lib/toast';
import { vi } from 'vitest';

const MEMBER: Permission[] = ['tickets:write', 'artifacts:write'];
const APPROVER: Permission[] = [...MEMBER, 'gates:decide', 'risks:ungate'];
/** What each role can do, as forge answers it. */
const PERMISSIONS: Record<Role, Permission[]> = {
  viewer: [],
  member: MEMBER,
  approver: APPROVER,
  admin: [...APPROVER, 'tickets:delete', 'artifacts:delete', 'models:manage', 'users:manage'],
};

export const meAs = (role: Role): Me => ({
  id: 'u-maya',
  email: 'maya@example.com',
  name: 'Maya Cohen',
  role,
  permissions: PERMISSIONS[role],
});

/** A query client in which `role` is signed in. */
export function signedIn(role: Role = 'admin'): QueryClient {
  const client: QueryClient = createQueryClient();
  client.setQueryData(['me'], meAs(role));

  return client;
}

export interface Write {
  url: string;
  method?: string;
  body?: unknown;
}

/** Every request with a method that went to the stubbed `fetch`: the writes sent to forge. */
export function writes(): Write[] {
  const sent: Write[] = vi
    .mocked(fetch)
    .mock.calls.filter(([, init]) => init?.method)
    .map(([url, init]) => ({
      url: String(url),
      method: init?.method,
      ...(init?.body && { body: JSON.parse(String(init.body)) as unknown }),
    }));

  return sent;
}

/** Renders the toast, which the app shell shows and a page test does not mount. */
export function ToastProbe() {
  return <output aria-label="toast">{useToast().text}</output>;
}

export const toastText = (): string =>
  screen.getByRole('status', { name: 'toast' }).textContent ?? '';

/** What a stubbed forge answers, or nothing for a route it leaves to the test's own stub. */
export type Answer = (url: string, init?: RequestInit) => Response | undefined;

/** A forge from before the choice of a model. */
export const olderForge: Answer = (url) =>
  url.endsWith('/v1/models')
    ? new Response(JSON.stringify({ description: 'Not Found' }), { status: 404 })
    : undefined;
