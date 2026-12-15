// The Forge API client: every request the UI makes goes through `request`.
// The browser calls /api on its own origin; Vite (dev) or nginx (container) proxies it to forge.
import { getPref, toUserId } from '../lib/prefs';
import type {
  Artifact,
  ArtifactSort,
  ArtifactType,
  CreateArtifact,
  CreateTicket,
  DecideGate,
  Health,
  Page,
  Ticket,
  TicketSummary,
  UpdateTicket,
} from './types';

export const API_BASE = '/api';
const PAGE_SIZE = 50; // the contract's maximum
/** A request forge hasn't answered by then fails, so a hung write can't freeze the board's polling. */
const REQUEST_TIMEOUT_MS = 30_000;
const UNREACHABLE = 'Forge is not reachable. Is it running?';
const TIMED_OUT =
  'Forge did not answer in 30 seconds. Reload to see whether the change went through.';

const isTimeout = (failure: unknown): boolean =>
  failure instanceof DOMException && failure.name === 'TimeoutError';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Forge answers `{ description }`; for a validation error the description is a JSON list. */
function describe(status: number, body: string) {
  try {
    const { description } = JSON.parse(body) as { description?: unknown };
    if (typeof description === 'string') {
      try {
        const list: unknown = JSON.parse(description);
        if (Array.isArray(list)) return list.join('; ');
      } catch {
        // Plain text.
      }
      return description;
    }
  } catch {
    // Not JSON: a proxy's error page.
  }
  return status >= 502 && status <= 504 ? UNREACHABLE : `Forge answered ${status}.`;
}

async function send<T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> {
  const user = toUserId(getPref('me'));
  // Every ticket request needs both headers. Reads work before you say who you are; writes do not.
  if (!user && init.method) throw new ApiError(0, 'Say who you are in Settings first.');
  let response: Response;
  try {
    response = await fetch(API_BASE + path, {
      ...init,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        'X-Request-Id': crypto.randomUUID(),
        'X-User-Id': user || 'anonymous',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch (failure) {
    const reason: string = isTimeout(failure) ? TIMED_OUT : UNREACHABLE;
    throw new ApiError(0, reason);
  }
  if (!response.ok)
    throw new ApiError(response.status, describe(response.status, await response.text()));
  const body = (response.status === 204 ? undefined : await response.json()) as T;
  return { status: response.status, body };
}

const request = async <T>(path: string, init?: RequestInit) => (await send<T>(path, init)).body;

/** Every ticket in the board's shared order, lowest rank first. Pages of 50, without the runs. */
export async function listTickets(): Promise<TicketSummary[]> {
  const all: TicketSummary[] = [];
  for (let page = 1; ; page++) {
    const { data, metadata } = await request<Page<TicketSummary>>(
      `/v1/tickets?sort=rank&limit=${PAGE_SIZE}&page=${page}`,
    );
    all.push(...data);
    if (!data.length || all.length >= metadata.total) return all;
  }
}

export const getTicket = (id: string) => request<Ticket>(`/v1/tickets/${encodeURIComponent(id)}`);

/** Submits a ticket. Forge starts its pipeline at once, unless its status is `ready`. */
export const createTicket = (ticket: CreateTicket) =>
  request<Ticket>('/v1/tickets', { method: 'POST', body: JSON.stringify(ticket) });

/** Edits, reorders, starts or cancels a ticket. Forge answers with the whole ticket. */
export const updateTicket = (id: string, body: UpdateTicket) =>
  request<Ticket>(`/v1/tickets/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });

/** Decides an open gate, which moves its ticket on. A gate already decided is a 409. */
export const decideGate = (id: string, body: DecideGate) =>
  request<unknown>(`/v1/gates/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });

export const deleteTicket = (id: string) =>
  request<void>(`/v1/tickets/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const getHealth = () => request<Health>('/health');

// ---- artifacts ----

export const ARTIFACT_PAGE_SIZE = 25;

export interface ArtifactQuery {
  type?: ArtifactType;
  sort?: ArtifactSort;
  page?: number;
}

/** One page of artifacts. Forge filters by type and sorts; there is no text search. */
export function listArtifacts({ type, sort = '-created', page = 1 }: ArtifactQuery = {}) {
  const query = new URLSearchParams({
    sort,
    page: String(page),
    limit: String(ARTIFACT_PAGE_SIZE),
  });
  if (type) query.set('type', type);
  return request<Page<Artifact>>(`/v1/artifacts?${query}`);
}

/**
 * Saves a reference. A url forge already has is not saved again: forge answers with the artifact
 * it has, unchanged, and `existed` is true.
 */
export async function createArtifact(artifact: CreateArtifact) {
  const { status, body } = await send<Artifact>('/v1/artifacts', {
    method: 'POST',
    body: JSON.stringify(artifact),
  });
  return { artifact: body, existed: status === 200 };
}

export const deleteArtifact = (id: string) =>
  request<void>(`/v1/artifacts/${encodeURIComponent(id)}`, { method: 'DELETE' });
