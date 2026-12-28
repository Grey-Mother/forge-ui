import type { QueryClient } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import { createQueryClient } from '../api/queries';
import type { LinkedTicket, Me, Permission, Role } from '../api/types';
import { useToast } from '../lib/toast';
import { vi } from 'vitest';

const MEMBER: Permission[] = ['tickets:write', 'artifacts:write'];
const APPROVER: Permission[] = [...MEMBER, 'gates:decide', 'risks:ungate'];
/** What each role can do, as forge answers it. */
const PERMISSIONS: Record<Role, Permission[]> = {
  viewer: [],
  member: MEMBER,
  approver: APPROVER,
  admin: [...APPROVER, 'tickets:delete', 'artifacts:delete', 'users:manage'],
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

export const linkedTicket = (over: Partial<LinkedTicket> = {}): LinkedTicket => ({
  id: crypto.randomUUID(),
  key: 'GM-6',
  title: 'Audit log',
  station: 'build',
  status: 'in_progress',
  ...over,
});

const isEarlyStart = (init?: RequestInit): boolean => {
  const body: string = String(init?.body ?? '');

  return body.includes('"status":"in_progress"') && !body.includes('"start_anyway":true');
};

/** Refuses each start that is not told to go ahead, as forge does, and leaves the rest as stubbed. */
export function refuseEarlyStarts(unfinished: LinkedTicket[]): void {
  const answer = vi.mocked(fetch).getMockImplementation();
  const refusal: string = JSON.stringify({ description: 'It waits for others', unfinished });
  vi.mocked(fetch).mockImplementation((url, init) =>
    isEarlyStart(init) || !answer
      ? Promise.resolve(new Response(refusal, { status: 409 }))
      : answer(url, init),
  );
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
