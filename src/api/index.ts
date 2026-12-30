// The Forge API client: every request the UI makes goes through `request`.
// The browser calls /api on its own origin; Vite (dev) or nginx (container) proxies it to forge.
import type * as Types from './types';

export const API_BASE = '/api';
const PAGE_SIZE = 50; // the contract's maximum
/** A request forge hasn't answered by then fails, so a hung write can't freeze the board's polling. */
const REQUEST_TIMEOUT_MS = 30_000;
/** A gate decision or a cancel waits on forge's GitHub calls: two of up to 30 s each per pull request. */
const GITHUB_WRITE_TIMEOUT_MS: number = 120_000;
const MS_PER_SECOND: number = 1000;
const UNREACHABLE = 'Forge is not reachable. Is it running?';
const UNREADABLE: string = "Forge's answer could not be read.";
const MAYBE_CHANGED: string = 'It may have gone through. Check before you try again.';

const isTimeout = (failure: unknown): boolean =>
  failure instanceof DOMException && failure.name === 'TimeoutError';

const isGatewayError = (status: number): boolean => status >= 502 && status <= 504;
const isNoContent = (text: string): boolean => text === '';
const isTicketList = (value: unknown): value is Types.LinkedTicket[] =>
  Array.isArray(value) && value.length > 0;

const isCancel = (body: Types.UpdateTicket): boolean => body.status === 'cancelled';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly unfinished?: Types.LinkedTicket[],
  ) {
    super(message);
  }
}

/**
 * Forge did not answer in time, or its answer to a write it took broke off. A write may still
 * have gone through.
 */
export class TimedOutError extends ApiError {}

/**
 * Forge answers `{ description }`; for a validation error the description is a JSON list. A proxy's
 * 502-504 to a write can come after forge took it, so it is no proof the change failed.
 */
function describe(status: number, body: string, isWrite: boolean): string {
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
  if (!isGatewayError(status)) return `Forge answered ${status}.`;
  const fallback: string = isWrite
    ? `Forge's proxy answered ${status}. ${MAYBE_CHANGED}`
    : UNREACHABLE;

  return fallback;
}

function unfinishedIn(body: string): Types.LinkedTicket[] | undefined {
  try {
    const { unfinished }: { unfinished?: unknown } = JSON.parse(body);
    const tickets: Types.LinkedTicket[] | undefined = isTicketList(unfinished)
      ? unfinished
      : undefined;

    return tickets;
  } catch {
    // NOTE: a proxy's error page is no JSON, and `describe` already says what it was.
    return undefined;
  }
}

/** How long a request may take, and whether it changes something. */
interface Wait {
  ms: number;
  isWrite: boolean;
}

/** What forge's silence means: nothing for a read; a write may still have gone through. */
function timedOut({ ms, isWrite }: Wait): TimedOutError {
  const waited: string = `Forge did not answer in ${ms / MS_PER_SECOND} seconds.`;
  const message: string = isWrite ? `${waited} ${MAYBE_CHANGED}` : waited;
  const error: TimedOutError = new TimedOutError(0, message);

  return error;
}

/** The error a request that never got an answer becomes: forge's silence, or forge out of reach. */
function brokeOff(failure: unknown, wait: Wait): ApiError {
  const error: ApiError = isTimeout(failure) ? timedOut(wait) : new ApiError(0, UNREACHABLE);

  return error;
}

/** A body cut off after the headers. A write forge took may have gone through, as after a timeout. */
function cutOff({ ok, status }: Response, { isWrite }: Wait): ApiError {
  const took: boolean = ok && isWrite;
  const error: ApiError = took
    ? new TimedOutError(status, `${UNREADABLE} ${MAYBE_CHANGED}`)
    : new ApiError(status, UNREADABLE);

  return error;
}

async function fetchFrom(path: string, init: RequestInit, wait: Wait): Promise<Response> {
  const url: string = API_BASE + path;
  try {
    const response: Response = await fetch(url, init);

    return response;
  } catch (failure) {
    throw brokeOff(failure, wait);
  }
}

// NOTE: the timeout also covers the body, so a stall after the headers is forge's silence too.
async function textOf(response: Response, wait: Wait): Promise<string> {
  try {
    const text: string = await response.text();

    return text;
  } catch (failure) {
    const error: ApiError = isTimeout(failure) ? timedOut(wait) : cutOff(response, wait);
    throw error;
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

  const reason: string = describe(response.status, text, wait.isWrite);
  const unfinished: Types.LinkedTicket[] | undefined = unfinishedIn(text);
  throw new ApiError(response.status, reason, unfinished);
}

interface SendInit extends RequestInit {
  /** How long forge has to answer, body included. */
  timeoutMs?: number;
}

async function send<T>(
  path: string,
  { timeoutMs = REQUEST_TIMEOUT_MS, ...init }: SendInit = {},
): Promise<{ status: number; body: T }> {
  const wait: Wait = { ms: timeoutMs, isWrite: !!init.method };
  const headers: Record<string, string> = {
    'X-Request-Id': crypto.randomUUID(),
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
  };

  const signal: AbortSignal = AbortSignal.timeout(timeoutMs);
  const response: Response = await fetchFrom(path, { ...init, signal, headers }, wait);
  const body: T = await bodyOf<T>(response, wait);
  const answer: { status: number; body: T } = { status: response.status, body };

  return answer;
}

const request = async <T>(path: string, init?: SendInit) => (await send<T>(path, init)).body;

/** The pages of a list in forge, one after the other, as one list. */
async function listAll<T>(path: string, query: Record<string, string> = {}): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; ; page++) {
    const params: URLSearchParams = new URLSearchParams({
      ...query,
      limit: String(PAGE_SIZE),
      page: String(page),
    });

    const { data, metadata } = await request<Types.Page<T>>(`${path}?${params}`);
    all.push(...data);
    if (!data.length || all.length >= metadata.total) return all;
  }
}

/** Every ticket in the board's shared order, lowest rank first. Pages of 50, without the runs. */
export const listTickets = (): Promise<Types.TicketSummary[]> =>
  listAll<Types.TicketSummary>('/v1/tickets', { sort: 'rank' });

type OldRun = Omit<Types.RunSummary, 'station'> & { name: Types.Station };

/** A ticket as an older forge sends it, its runs under `stations`, each naming its station `name`. */
type SentTicket = Types.Ticket | (Omit<Types.Ticket, 'runs'> & { stations: OldRun[] });

const toRun = <T extends { name: Types.Station }>({ name, ...run }: T) => ({
  ...run,
  station: name,
});

// ponytail: lets the UI be released before the forge that sends `runs`; drop it once no older one is left.
const toTicket = (sent: SentTicket): Types.Ticket => {
  if (!('stations' in sent)) return sent;
  const { stations, ...ticket } = sent;
  const runs: Types.RunSummary[] = stations.map(toRun);
  return { ...ticket, runs };
};

const requestTicket = async (path: string, init?: SendInit): Promise<Types.Ticket> =>
  toTicket(await request<SentTicket>(path, init));

export const getTicket = (id: string) => requestTicket(`/v1/tickets/${encodeURIComponent(id)}`);

/** One run of the ticket, with its result, usage, cost and times. A forge up to 1.3.0 has none: 404. */
export const getRun = async (ticketId: string, runId: string): Promise<Types.Run> => {
  const sent = await request<Types.Run | (Omit<Types.Run, 'station'> & { name: Types.Station })>(
    `/v1/tickets/${encodeURIComponent(ticketId)}/runs/${encodeURIComponent(runId)}`,
  );
  return 'name' in sent ? toRun(sent) : sent;
};

/** What a run's agent did after event `after`. A forge from before run logs answers 404. */
export const listRunEvents = (
  ticketId: string,
  runId: string,
  after: number,
): Promise<Types.RunEventList> => {
  const run: string = `/v1/tickets/${encodeURIComponent(ticketId)}/runs/${encodeURIComponent(runId)}`;
  const path: string = `${run}/events?after=${after}`;
  const list: Promise<Types.RunEventList> = request<Types.RunEventList>(path);

  return list;
};

/** Submits a ticket, with or without a name. Forge starts it at once, unless its status is `ready`. */
export const createTicket = (ticket: Types.CreateTicket) =>
  requestTicket('/v1/tickets', {
    method: 'POST',
    body: JSON.stringify(ticket),
  });

/** Edits, reorders, starts or cancels a ticket. Forge answers with the whole ticket. */
export async function updateTicket(id: string, body: Types.UpdateTicket): Promise<Types.Ticket> {
  // NOTE: a cancel closes the ticket's pull requests on GitHub before forge answers.
  const timeoutMs: number = isCancel(body) ? GITHUB_WRITE_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
  const path: string = `/v1/tickets/${encodeURIComponent(id)}`;
  const updated: Types.Ticket = await requestTicket(path, {
    method: 'PATCH',
    body: JSON.stringify(body),
    timeoutMs,
  });

  return updated;
}

/** Decides an open gate, which moves its ticket on. A gate already decided is a 409. */
export const decideGate = (id: string, body: Types.DecideGate) =>
  request<unknown>(`/v1/gates/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
    // NOTE: approving a code review merges its pull requests on GitHub before forge answers.
    timeoutMs: GITHUB_WRITE_TIMEOUT_MS,
  });

const planCommentsPath = (ticketId: string): string =>
  `/v1/tickets/${encodeURIComponent(ticketId)}/plan-comments`;

const planCommentPath = (ticketId: string, id: string): string =>
  `${planCommentsPath(ticketId)}/${encodeURIComponent(id)}`;

/** The comments on a ticket's plans, the oldest first; with `sent`, only those that were or were not. */
export async function listPlanComments(
  ticketId: string,
  { sent }: { sent?: boolean } = {},
): Promise<Types.PlanComment[]> {
  const query: string = sent === undefined ? '' : `?sent=${sent}`;
  const path: string = `${planCommentsPath(ticketId)}${query}`;
  const { data }: Types.PlanCommentList = await request(path);

  return data;
}

export const createPlanComment = (
  ticketId: string,
  body: Types.CreatePlanComment,
): Promise<Types.PlanComment> => {
  const path: string = planCommentsPath(ticketId);
  const init: SendInit = { method: 'POST', body: JSON.stringify(body) };
  const created: Promise<Types.PlanComment> = request(path, init);

  return created;
};

export const updatePlanComment = (
  ticketId: string,
  id: string,
  body: Types.UpdatePlanComment,
): Promise<Types.PlanComment> => {
  const path: string = planCommentPath(ticketId, id);
  const init: SendInit = { method: 'PATCH', body: JSON.stringify(body) };
  const updated: Promise<Types.PlanComment> = request(path, init);

  return updated;
};

export const deletePlanComment = (ticketId: string, id: string): Promise<void> => {
  const path: string = planCommentPath(ticketId, id);
  const deleted: Promise<void> = request(path, { method: 'DELETE' });

  return deleted;
};

export const deleteTicket = (id: string) =>
  request<void>(`/v1/tickets/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const getStats = () => request<Types.Stats>('/v1/stats');

export const getPipeline = () => request<Types.Pipeline>('/v1/pipeline');

/** The models an agent can run on. `null` from a forge that is older than the choice of one: 404. */
export async function listModels(): Promise<Types.ModelList | null> {
  try {
    const models: Types.ModelList = await request<Types.ModelList>('/v1/models');

    return models;
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

/** Saves an agent's model, effort or both, for every run from the next one on. */
export async function saveAgentSettings(
  name: string,
  settings: Types.SaveAgentSettings,
): Promise<void> {
  const path: string = `/v1/pipeline/agents/${encodeURIComponent(name)}/settings`;
  const body: string = JSON.stringify(settings);
  await request<unknown>(path, { method: 'PUT', body });
}

/**
 * The GitHub organizations forge works with, ordered by login. A forge from before it had them
 * answers 404: it works with one organization, so there is none to choose and none to show.
 */
export async function listOrganizations(): Promise<Types.Organization[]> {
  try {
    const { data } = await request<{ data?: Types.Organization[] }>('/v1/organizations');
    const organizations: Types.Organization[] = Array.isArray(data) ? data : [];

    return organizations;
  } catch (error) {
    if (isNotFound(error)) return [];
    throw error;
  }
}

// ---- people ----

/** Where the browser goes to sign in. Forge sends it to the provider, and then back to this app. */
export const SIGN_IN_URL: string = `${API_BASE}/v1/auth/login`;

const BAD_REQUEST: number = 400;
const UNAUTHORIZED: number = 401;
const FORBIDDEN: number = 403;
const NOT_FOUND: number = 404;
const CONFLICT: number = 409;

/** Forge does not know who is asking: nobody signed in, or the session is over. */
export const isSignedOut = (error: unknown): boolean =>
  error instanceof ApiError && error.status === UNAUTHORIZED;

/** The person may not do that, so what this app knows of their role may be old. */
export const isForbidden = (error: unknown): boolean =>
  error instanceof ApiError && error.status === FORBIDDEN;

/** Forge's contract does not take what was sent. */
export const isInvalidRequest = (error: unknown): boolean =>
  error instanceof ApiError && error.status === BAD_REQUEST;

/** Forge has no such thing, or not any more. */
export const isNotFound = (error: unknown): boolean =>
  error instanceof ApiError && error.status === NOT_FOUND;

/** What forge has does not allow it: an email that is taken, or an admin it is deployed with. */
export const isConflict = (error: unknown): boolean =>
  error instanceof ApiError && error.status === CONFLICT;

export const unfinishedOf = (error: unknown): Types.LinkedTicket[] | undefined =>
  error instanceof ApiError ? error.unfinished : undefined;

/** Who is signed in. Fails with a 401 when nobody is. */
export const getMe = (): Promise<Types.Me> => request<Types.Me>('/v1/users/me');

/** Changes what the signed-in person is called. */
export const updateMe = (body: Types.UpdateMe) =>
  request<Types.Me>('/v1/users/me', { method: 'PATCH', body: JSON.stringify(body) });

const TOKENS_PATH: string = '/v1/users/me/tokens';

/** The signed-in person's tokens, the newest first. A 409 when forge runs without sign-in. */
export const listTokens = async (): Promise<Types.Token[]> =>
  (await request<{ data: Types.Token[] }>(TOKENS_PATH)).data;

export const createToken = (body: Types.CreateToken) =>
  request<Types.CreatedToken>(TOKENS_PATH, { method: 'POST', body: JSON.stringify(body) });

/** Stops a token from working at once. */
export const revokeToken = (id: string) =>
  request<void>(`${TOKENS_PATH}/${encodeURIComponent(id)}`, { method: 'DELETE' });

const interactionPath = (uid: string): string =>
  `/v1/oauth/interactions/${encodeURIComponent(uid)}`;

/** What an AI client asks this person for. A 404 when that sign-in is over. */
export const getInteraction = (uid: string) =>
  request<Types.OauthInteraction>(interactionPath(uid));

/** Answers it, and says where the browser goes next. */
export const answerInteraction = (uid: string, body: Types.AnswerInteraction) =>
  request<{ url: string }>(interactionPath(uid), { method: 'POST', body: JSON.stringify(body) });

const MY_AI_CREDENTIALS_PATH: string = '/v1/users/me/ai-credentials';

/** The signed-in person's AI plans, without their tokens. A 409 when forge takes none. */
export const listMyAiCredentials = (): Promise<Types.AiCredential[]> =>
  listAll<Types.AiCredential>(MY_AI_CREDENTIALS_PATH);

/** Saves the token of one of the signed-in person's AI plans, in place of the last one. */
export const saveMyAiCredential = (provider: Types.AiProvider, body: Types.SaveAiCredential) =>
  request<Types.AiCredential>(`${MY_AI_CREDENTIALS_PATH}/${provider}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });

export const deleteMyAiCredential = (provider: Types.AiProvider) =>
  request<void>(`${MY_AI_CREDENTIALS_PATH}/${provider}`, { method: 'DELETE' });

export const deleteAiCredential = (userId: string, provider: Types.AiProvider) =>
  request<void>(`/v1/users/${encodeURIComponent(userId)}/ai-credentials/${provider}`, {
    method: 'DELETE',
  });

export const signOut = (): Promise<void> => request<void>('/v1/auth/session', { method: 'DELETE' });

/** Everyone with a place here, removed people included, by email. */
export const listUsers = (): Promise<Types.User[]> => listAll<Types.User>('/v1/users');

/** Lets a person sign in with that email. Forge sends nothing: telling them is up to you. */
export const inviteUser = (invite: Types.InviteUser) =>
  request<Types.User>('/v1/users', { method: 'POST', body: JSON.stringify(invite) });

/** Changes a person's role, or removes or restores them. A removed person is signed out at once. */
export const updateUser = (id: string, body: Types.UpdateUser) =>
  request<Types.User>(`/v1/users/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });

// ---- artifacts ----

/** Every artifact, newest first. All of them, since forge has no text search: the page has its own. */
export const listArtifacts = () =>
  listAll<Types.ListedArtifact>('/v1/artifacts', { sort: '-created' });

/** Puts an artifact on a ticket, which has at most 20. */
export const attachArtifact = (ticketId: string, id: string) =>
  request<unknown>(`/v1/tickets/${encodeURIComponent(ticketId)}/artifacts`, {
    method: 'POST',
    body: JSON.stringify({ id }),
  });

/** Takes an artifact off a ticket. The artifact stays. */
export const detachArtifact = (ticketId: string, id: string) =>
  request<void>(`/v1/tickets/${encodeURIComponent(ticketId)}/artifacts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

/** One artifact with its content, which lists and tickets leave out. */
export const getArtifact = (id: string) =>
  request<Types.Artifact>(`/v1/artifacts/${encodeURIComponent(id)}`);

export const createArtifact = (artifact: Types.CreateArtifact) =>
  request<Types.Artifact>('/v1/artifacts', { method: 'POST', body: JSON.stringify(artifact) });

export const updateArtifact = (id: string, body: Types.UpdateArtifact) =>
  request<Types.Artifact>(`/v1/artifacts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });

export const deleteArtifact = (id: string) =>
  request<void>(`/v1/artifacts/${encodeURIComponent(id)}`, { method: 'DELETE' });

export async function listMcpServers(): Promise<Types.McpServer[]> {
  const { data }: { data: Types.McpServer[] } = await request('/v1/mcp-servers');

  return data;
}

export const createMcpServer = (body: Types.CreateMcpServer): Promise<Types.McpServer> => {
  const init: SendInit = { method: 'POST', body: JSON.stringify(body) };
  const created: Promise<Types.McpServer> = request('/v1/mcp-servers', init);

  return created;
};

export const updateMcpServer = (
  id: string,
  body: Types.UpdateMcpServer,
): Promise<Types.McpServer> => {
  const path: string = `/v1/mcp-servers/${encodeURIComponent(id)}`;
  const init: SendInit = { method: 'PATCH', body: JSON.stringify(body) };
  const updated: Promise<Types.McpServer> = request(path, init);

  return updated;
};

export const deleteMcpServer = (id: string): Promise<void> => {
  const path: string = `/v1/mcp-servers/${encodeURIComponent(id)}`;
  const deleted: Promise<void> = request(path, { method: 'DELETE' });

  return deleted;
};
