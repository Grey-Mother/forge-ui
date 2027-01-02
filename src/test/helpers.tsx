import type { LinkedTicket, Me, Permission, Role, TicketSummary } from '../api/types';
import { screen, type BoundFunctions, type queries } from '@testing-library/react';
import type { ArtifactImage, ArtifactSummary, PlanComment } from '../api/types';
import type { QueryClient } from '@tanstack/react-query';
import { createQueryClient } from '../api/queries';
import type { PartsProgress, ProposedPart, TicketPart } from '../api/types';
import { useToast } from '../lib/toast';
import { vi } from 'vitest';

const MEMBER: Permission[] = ['tickets:write', 'artifacts:write'];
const APPROVER: Permission[] = [...MEMBER, 'gates:decide', 'risks:ungate'];
/** What each role can do, as forge answers it. */
const PERMISSIONS: Record<Role, Permission[]> = {
  viewer: [],
  member: MEMBER,
  approver: APPROVER,
  admin: [
    ...APPROVER,
    'tickets:delete',
    'artifacts:delete',
    'models:manage',
    'users:manage',
    'mcp-servers:manage',
  ],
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

export type Within = BoundFunctions<typeof queries>;

export const listedTicket = (over: Partial<TicketSummary> = {}): TicketSummary => ({
  description: 'What to build',
  type: 'feature',
  origin: 'ui',
  repositories: [],
  tags: [],
  dod: ['Done'],
  pipeline: { id: crypto.randomUUID(), config: '9f2c1e7ab04d5c63', version: 1 },
  user_id: 'maya',
  rank: 0,
  auto_approve: false,
  created: '2026-12-08T10:15:00.000Z',
  modified: '2026-12-08T10:15:00.000Z',
  ...linkedTicket(),
  ...over,
});

export const linkedTicket = (over: Partial<LinkedTicket> = {}): LinkedTicket => ({
  id: crypto.randomUUID(),
  key: 'GM-6',
  title: 'Audit log',
  station: 'build',
  status: 'in_progress',
  ...over,
});

/** A task that a plan proposes, which starts at once. */
export const proposedTask = (over: Partial<ProposedPart> = {}): ProposedPart => ({
  number: 1,
  title: 'Store the retries',
  repositories: ['example/api'],
  waits_for: [],
  start_by_hand: false,
  ...over,
});

/** The three tasks of a plan, not in their order. */
export const proposedTasks = (): ProposedPart[] => [
  proposedTask({
    number: 3,
    title: 'Turn it on for everyone',
    repositories: ['example/api', 'example/web'],
    start_by_hand: true,
  }),
  proposedTask(),
  proposedTask({
    number: 2,
    title: 'Show the retries',
    repositories: ['example/web'],
    waits_for: [1],
  }),
];

const progress = (over: Partial<PartsProgress>): PartsProgress => ({
  total: 4,
  done: 1,
  cancelled: 0,
  running: 1,
  needs_person: 0,
  cost_usd: 12.5,
  ...over,
});

/** An open epic as forge lists it: in progress at plan, with no run on it. */
export const epicTicket = (
  over: Partial<TicketSummary> = {},
  parts: Partial<PartsProgress> = {},
): TicketSummary =>
  listedTicket({
    title: 'Import from Jira',
    station: 'plan',
    status: 'in_progress',
    parts_paused: false,
    parts_progress: progress(parts),
    ...over,
  });

/** Task `number` of an epic, which is being built. */
export const taskOf = (
  epic: TicketSummary,
  number: number,
  over: Partial<TicketSummary> = {},
): TicketSummary =>
  listedTicket({
    key: `${epic.key}${number}`,
    title: `Task ${number}`,
    parent: {
      id: epic.id,
      key: epic.key,
      title: epic.title,
      status: epic.status,
      parts_total: epic.parts_progress?.total ?? 0,
    },
    part_number: number,
    start_by_hand: false,
    ...over,
  });

/** A task as its epic has it, which is being built. */
export const ticketPart = (over: Partial<TicketPart> = {}): TicketPart => ({
  ...proposedTask(),
  id: crypto.randomUUID(),
  key: 'GM-61',
  status: 'in_progress',
  station: 'build',
  needs_person: false,
  ...over,
});

/** An image of the board at desktop size, as a ticket has it. */
export const screenshot = (
  stage: ArtifactImage['stage'],
  over: Partial<ArtifactSummary> = {},
): ArtifactSummary => ({
  id: crypto.randomUUID(),
  type: 'image',
  name: `Board, desktop, ${stage}`,
  image: { stage, screen: 'Board', size: 'desktop' },
  user_id: '*',
  created: '2026-12-08T10:15:00.000Z',
  modified: '2026-12-08T10:15:00.000Z',
  ...over,
});

/** A comment by the person signed in, on the last line of a plan and not sent. */
export const planComment = (over: Partial<PlanComment> = {}): PlanComment => ({
  id: crypto.randomUUID(),
  ticket_id: 'GM-002',
  artifact_id: 'plan-1',
  version: '2026-12-08T10:15:00.000Z',
  current: true,
  start_line: 7,
  end_line: 7,
  quote: 'One per wait.',
  section: 'Tests',
  body: 'Two',
  anchor: { from: 3, start: 0, until: 3, end: 13 },
  user_id: 'maya@example.com',
  created: '2026-12-08T10:20:00.000Z',
  modified: '2026-12-08T10:20:00.000Z',
  ...over,
});

/** What forge has of the comments on a plan, in a test that changes it. */
export interface ForgeComments {
  comments: PlanComment[];
  /** What it answers in place of the next requests, by their method. */
  refuse: Partial<Record<string, () => Response | Promise<Response>>>;
}

const isGet = (method: string): boolean => method === 'GET';
const isDelete = (method: string): boolean => method === 'DELETE';

/** Answers for the comments on a plan as forge does, and leaves the rest as stubbed. */
export function stubPlanComments(...comments: PlanComment[]): ForgeComments {
  const forge: ForgeComments = { comments, refuse: {} };
  const rest: typeof fetch | undefined = vi.mocked(fetch).getMockImplementation();
  const answer = (method: string, id: string, body: Partial<PlanComment>): Response => {
    if (isGet(method)) {
      const metadata: { total: number } = { total: forge.comments.length };
      const list: string = JSON.stringify({ metadata, data: forge.comments });
      const listed: Response = new Response(list);

      return listed;
    }

    if (isDelete(method)) {
      forge.comments = forge.comments.filter((c) => c.id !== id);

      return new Response(null, { status: 204 });
    }

    const before: PlanComment | undefined = forge.comments.find((c) => c.id === id);
    const saved: PlanComment = { ...(before ?? planComment()), ...body };
    forge.comments = [...forge.comments.filter((c) => c !== before), saved];

    const text: string = JSON.stringify(saved);
    const response: Response = new Response(text);

    return response;
  };

  vi.mocked(fetch).mockImplementation(async (url, init) => {
    const [, id] = /\/plan-comments(?:\/([^/?]+))?(?:\?.*)?$/.exec(String(url)) ?? [];
    if (!String(url).includes('/plan-comments')) return rest!(url, init);
    const method: string = init?.method ?? 'GET';
    const body: Partial<PlanComment> = JSON.parse(String(init?.body ?? '{}'));
    const response: Response = await (forge.refuse[method]?.() ?? answer(method, id ?? '', body));

    return response;
  });

  return forge;
}

const isStart = (body: string): boolean => body.includes('"status":"in_progress"');
const isToldToGoAhead = (body: string): boolean => body.includes('"start_anyway":true');

const isEarlyStart = (init?: RequestInit): boolean => {
  const body: string = String(init?.body ?? '');
  const isEarly: boolean = isStart(body) && !isToldToGoAhead(body);

  return isEarly;
};

/** Refuses each start that is not told to go ahead, as forge does, and leaves the rest as stubbed. */
export function refuseEarlyStarts(unfinished: LinkedTicket[]): void {
  const answer: typeof fetch | undefined = vi.mocked(fetch).getMockImplementation();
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

/** What a stubbed forge answers, or nothing for a route it leaves to the test's own stub. */
export type Answer = (url: string, init?: RequestInit) => Response | undefined;

/** A forge from before the choice of a model. */
export const olderForge: Answer = (url) =>
  url.endsWith('/v1/models')
    ? new Response(JSON.stringify({ description: 'Not Found' }), { status: 404 })
    : undefined;
