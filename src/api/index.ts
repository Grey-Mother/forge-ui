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
/** A gate decision or a cancel waits on forge's GitHub calls: two of up to 30 s each per pull request. */
const GITHUB_WRITE_TIMEOUT_MS: number = 120_000;
const MS_PER_SECOND: number = 1000;
const UNREACHABLE = 'Forge is not reachable. Is it running?';
const UNREADABLE: string = "Forge's answer could not be read.";
const MAYBE_CHANGED: string = 'The board will show whether the change went through.';

const isTimeout = (failure: unknown): boolean =>
  failure instanceof DOMException && failure.name === 'TimeoutError';

const isGatewayError = (status: number): boolean => status >= 502 && status <= 504;
const isNoContent = (text: string): boolean => text === '';
const isCancel = (body: UpdateTicket): boolean => body.status === 'cancelled';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Forge did not answer in time. A write may still have gone through. */
export class TimedOutError extends ApiError {}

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
  const fallback: string = isGatewayError(status) ? UNREACHABLE : `Forge answered ${status}.`;

  return fallback;
}

/** How long a request may take, and whether it changes something. */
interface Wait {
  ms: number;
  isWrite: boolean;
}

/** What forge's silence means: nothing for a read; for a write, the board will tell. */
function timedOut({ ms, isWrite }: Wait): TimedOutError {
  const waited: string = `Forge did not answer in ${ms / MS_PER_SECOND} seconds.`;
  const message: string = isWrite ? `${waited} ${MAYBE_CHANGED}` : waited;
  const error: TimedOutError = new TimedOutError(0, message);

  return error;
}

/** The error a request that broke off becomes: forge's silence, or `otherwise`. */
function brokeOff(failure: unknown, wait: Wait, status: number, otherwise: string): ApiError {
  const error: ApiError = isTimeout(failure) ? timedOut(wait) : new ApiError(status, otherwise);

  return error;
}

/** The caller's signal, if any, and the timeout: whichever fires first ends the request. */
function signalOf(ms: number, caller?: AbortSignal | null): AbortSignal {
  const timeout: AbortSignal = AbortSignal.timeout(ms);
  const signal: AbortSignal = caller ? AbortSignal.any([caller, timeout]) : timeout;

  return signal;
}

async function fetchFrom(path: string, init: RequestInit, wait: Wait): Promise<Response> {
  try {
    const response: Response = await fetch(API_BASE + path, init);

    return response;
  } catch (failure) {
    throw brokeOff(failure, wait, 0, UNREACHABLE);
  }
}

// NOTE: the timeout also covers the body, so a stall after the headers is forge's silence too.
async function textOf(response: Response, wait: Wait): Promise<string> {
  try {
    const text: string = await response.text();

    return text;
  } catch (failure) {
    throw brokeOff(failure, wait, response.status, UNREACHABLE);
  }
}

/** A successful answer's JSON, or nothing for an empty one such as a 204. */
function parsed<T>(text: string, status: number): T {
  if (isNoContent(text)) return undefined as T;
  try {
    const body: T = JSON.parse(text);

    return body;
  } catch {
    throw new ApiError(status, UNREADABLE);
  }
}

/** The answer's body, or forge's refusal as an ApiError. */
async function bodyOf<T>(response: Response, wait: Wait): Promise<T> {
  const text: string = await textOf(response, wait);
  if (response.ok) {
    const body: T = parsed<T>(text, response.status);

    return body;
  }

  const reason: string = describe(response.status, text);
  throw new ApiError(response.status, reason);
}

interface SendInit extends RequestInit {
  /** How long forge has to answer, body included. */
  timeoutMs?: number;
}

async function send<T>(
  path: string,
  { timeoutMs = REQUEST_TIMEOUT_MS, ...init }: SendInit = {},
): Promise<{ status: number; body: T }> {
  const user: string = toUserId(getPref('me'));
  // Every ticket request needs both headers. Reads work before you say who you are; writes do not.
  if (!user && init.method) throw new ApiError(0, 'Say who you are in Settings first.');
  const wait: Wait = { ms: timeoutMs, isWrite: !!init.method };
  const headers: Record<string, string> = {
    'X-Request-Id': crypto.randomUUID(),
    'X-User-Id': user || 'anonymous',
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
  };
  const signal: AbortSignal = signalOf(timeoutMs, init.signal);
  const response: Response = await fetchFrom(path, { ...init, signal, headers }, wait);
  const body: T = await bodyOf<T>(response, wait);
  const answer: { status: number; body: T } = { status: response.status, body };

  return answer;
}

const request = async <T>(path: string, init?: SendInit) => (await send<T>(path, init)).body;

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
    // NOTE: a cancel closes the ticket's pull requests on GitHub before forge answers.
    timeoutMs: isCancel(body) ? GITHUB_WRITE_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
  });

/** Decides an open gate, which moves its ticket on. A gate already decided is a 409. */
export const decideGate = (id: string, body: DecideGate) =>
  request<unknown>(`/v1/gates/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
    // NOTE: approving a code review merges its pull requests on GitHub before forge answers.
    timeoutMs: GITHUB_WRITE_TIMEOUT_MS,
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
