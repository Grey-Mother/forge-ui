import {
  type UseMutationResult,
  type MutationState,
  skipToken,
  useSuspenseQuery,
  useQueryClient,
  keepPreviousData,
  useIsMutating,
  useMutationState,
  type UseQueryResult,
  type QueryKey,
  MutationCache,
  QueryClient,
  QueryCache,
  useMutation,
  useQueries,
  useQuery,
} from '@tanstack/react-query';
import {
  isOver,
  moveOutcome,
  plainReason,
  startedAnyway,
  waitsForPlanApproval,
} from '../lib/board';
import { planDraftOf, settleArtifact, useDrafts, type ArtifactEdit } from '../lib/drafts';
import { NO_DRAFT, toUnsent, type PlanDraft, type Unsent } from '../lib/planComments';
import { pausedText } from '../lib/epics';
import { withSettings, type ModelChange } from '../lib/agentSettings';
import { useCallback, useMemo, useState } from 'react';
import type { ColumnId, TicketAction } from '../lib/board';
import { isAny } from '../lib/board';
import { RUN_LOG_POLL_MS, RUN_LOG_SETTLE_MS } from '../lib/constants';
import { namesByEmail } from '../lib/people';
import { leaveEverywhere } from '../lib/signIn';
import { askStartAnyway } from '../lib/startAnyway';
import { isAgentOn } from '../lib/passes';
import { toast } from '../lib/toast';
import * as api from './index';
import type {
  AiProvider,
  AnswerInteraction,
  Artifact,
  ArtifactSummary,
  ArtifactTicket,
  CreateTicket,
  CreateToken,
  DecideGate,
  InviteUser,
  LinkedTicket,
  CreateMcpServer,
  UpdateMcpServer,
  ListedArtifact,
  McpServer,
  Me,
  ModelList,
  Permission,
  Pipeline,
  CreatePlanComment,
  PlanComment,
  Run,
  RunEvent,
  RunEventList,
  RunSummary,
  Ticket,
  TicketSummary,
  UpdateArtifact,
  UpdateMe,
  UpdateTicket,
  UpdateUser,
} from './types';

// The orchestrator moves tickets on its own, so the board asks again every few seconds.
const POLL_MS = 5000;
const STATS_POLL_MS: number = 60_000;
const LIST_KEY = ['tickets'] as const;
const ME_KEY = ['me'] as const;
const USERS_KEY = ['users'] as const;
const TOKENS_KEY = ['tokens'] as const;
const AI_CREDENTIALS_KEY = ['ai-credentials'] as const;
/** How old what we know of the signed-in person may get before a page asks again. */
const ME_STALE_MS: number = 60_000;
/** How old the list of organizations may get before a new ticket or a return to the tab asks again. */
const ORGANIZATIONS_STALE_MS: number = 60_000;
/** How old the pipeline may get before the Agents page or a return to the tab asks again. */
const PIPELINE_STALE_MS: number = 60_000;
const MAX_RETRIES: number = 1;

const isSessionError = (error: unknown): boolean =>
  api.isSignedOut(error) || api.isForbidden(error);

/**
 * The app's query client. Any answer can say that the session is over, or that the person may not
 * do that any more, and both ask forge again who they are.
 */
export function createQueryClient(): QueryClient {
  const checkSession = (error: Error) => {
    if (isSessionError(error)) void client.invalidateQueries({ queryKey: ME_KEY });
  };

  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      // NOTE: not for that question itself, or a signed-out page would ask it without end.
      onError: (error, { queryKey }) => queryKey[0] !== ME_KEY[0] && checkSession(error),
    }),
    mutationCache: new MutationCache({ onError: checkSession }),
    defaultOptions: {
      queries: {
        staleTime: 2_000,
        retry: (failures, error) => failures < MAX_RETRIES && !isSessionError(error),
      },
    },
  });

  return client;
}

/**
 * Who is signed in. `data` stays after a session ends, with a 401 as `error`, so the page under
 * the sign-in keeps what was typed into it.
 */
export const useSession = () =>
  useQuery({
    queryKey: ME_KEY,
    queryFn: api.getMe,
    staleTime: ME_STALE_MS,
    // NOTE: always, however fresh: another person may have signed in from another tab since.
    // NOTE: not on the sign-in page, which has no data and would flash while it asks.
    refetchOnWindowFocus: ({ state }) => (state.data ? 'always' : false),
    // NOTE: the same, but a page that says forge does not answer tries again.
    refetchOnReconnect: ({ state }) =>
      state.data || !api.isSignedOut(state.error) ? 'always' : false,
  });

/** Asks forge every few seconds whether the person is back, while the sign-in is over their page. */
export const useWaitForSignIn = () =>
  useQuery({ queryKey: ME_KEY, queryFn: api.getMe, refetchInterval: POLL_MS });

export const useMe = (): Me | undefined => useSession().data;

/** Whether the signed-in person's role lets them do it. Forge checks it again on every request. */
export const useCan = (permission: Permission): boolean =>
  useMe()?.permissions.includes(permission) ?? false;

/** Every hook that changes a ticket carries this key, so the polls can tell one is in flight. */
const TICKET_MUTATION = ['tickets', 'change'] as const;
const NO_POLL = false;
const isLast = (count: number): boolean => count === 1;

export interface Refetching {
  refetchInterval: number | false;
  refetchOnWindowFocus: boolean;
  refetchOnReconnect: boolean;
}

/**
 * When to ask forge again. Not while a ticket change is in flight: a refetch that lands
 * mid-request, by the timer, a window focus or a reconnect, would undo the change the board shows.
 */
export function useRefetching(): Refetching {
  // NOTE: the hook re-renders its page when a change starts or ends, which is what resets the timer.
  // NOTE: a slow approve or cancel pauses polling for up to the write timeout (120 s).
  const inFlight: number = useIsMutating({ mutationKey: TICKET_MUTATION });
  const changing: boolean = isAny(inFlight);
  const refetching: Refetching = {
    refetchInterval: changing ? NO_POLL : POLL_MS,
    refetchOnWindowFocus: !changing,
    refetchOnReconnect: !changing,
  };

  return refetching;
}

/** Reads `queryKey` again once forge has answered every change of `mutationKey` still in flight. */
function refreshAfterLast(
  qc: QueryClient,
  mutationKey: readonly string[] = TICKET_MUTATION,
  queryKey: readonly string[] = LIST_KEY,
): Promise<void> | undefined {
  // NOTE: this change still counts as in flight here; a refetch now would wipe another's patch.
  const inFlight: number = qc.isMutating({ mutationKey });
  if (!isLast(inFlight)) return undefined;
  const refreshed: Promise<void> = qc.invalidateQueries({ queryKey });

  return refreshed;
}

function useTicketsQuery() {
  const refetching: Refetching = useRefetching();
  return { queryKey: LIST_KEY, queryFn: api.listTickets, ...refetching };
}

export const useTickets = () => useSuspenseQuery(useTicketsQuery()).data;

/** For the shell: no suspense and no throw, so a forge outage never takes the navigation down. */
export const useTicketsQuietly = () => useQuery(useTicketsQuery()).data ?? [];

/** The tickets for the search: it says when they are not here yet, or cannot be read. */
export function useTicketSearch() {
  const { data, isPending, isError, refetch } = useQuery(useTicketsQuery());

  return {
    tickets: data ?? [],
    loading: isPending,
    failed: isError && !data,
    retry: () => void refetch(),
  };
}

/** Whether the last time the board asked, forge did not answer; what it shows is from `since`. */
export function useBoardTrouble() {
  const { isRefetchError, error, dataUpdatedAt, isFetching, refetch } = useQuery(useTicketsQuery());
  // NOTE: a session that ended has its own page (SessionGate).
  const down: boolean = isRefetchError && !isSessionError(error);

  return { down, since: dataUpdatedAt, trying: isFetching, retry: () => void refetch() };
}

// NOTE: admins change its models and efforts, and a rollout of forge all of it, so a return to the
// page or the tab asks again.
const PIPELINE = {
  queryKey: ['pipeline'],
  queryFn: api.getPipeline,
  staleTime: PIPELINE_STALE_MS,
};

const SETTINGS_MUTATION = ['pipeline', 'settings'] as const;

/** A choice of an agent's model, effort or both. */
interface AgentSave extends ModelChange {
  name: string;
}

type UnansweredSave = MutationState<unknown, Error, AgentSave>;

function usePipelineQuery(): typeof PIPELINE {
  const inFlight: number = useIsMutating({ mutationKey: SETTINGS_MUTATION });
  // NOTE: read again after the last save, so a read in between would only show older values.
  const fresh = isAny(inFlight) && { staleTime: Infinity };
  const query: typeof PIPELINE = { ...PIPELINE, ...fresh };

  return query;
}

/** The pipeline as forge has it, with the choices on it that forge has yet to answer. */
export function usePipeline(): Pipeline {
  const query: typeof PIPELINE = usePipelineQuery();
  const { data } = useSuspenseQuery(query);
  const unanswered: UnansweredSave[] = useMutationState<UnansweredSave>({
    filters: { mutationKey: SETTINGS_MUTATION, status: 'pending' },
  });

  const pipeline: Pipeline = useMemo(
    () =>
      unanswered.reduce(
        (shown, { variables }) =>
          variables ? withSettings(shown, variables.name, variables.body) : shown,
        data,
      ),
    [data, unanswered],
  );

  return pipeline;
}

/** Whether forge has answered, with the pipeline or an error: until then the page shows its skeleton. */
export const usePipelineSettled = (): boolean => !useQuery(usePipelineQuery()).isPending;

function sayDropped({ body, dropped }: AgentSave): void {
  if (!dropped) return;
  const text: string = `Effort is back to the default: ${body.model} does not support ${dropped}.`;
  toast(text);
}

/**
 * Saves an agent's model or effort. `usePipeline` shows the choice until forge answers, so a refused
 * one is gone by itself. Forge hears of them one after another, and is read again after the last.
 */
export function useSaveAgentSettings(): UseMutationResult<void, Error, AgentSave> {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: SETTINGS_MUTATION,
    scope: { id: 'agent-settings' },
    // NOTE: offline too: a save that waits for the network would show as if forge had it.
    networkMode: 'always',
    mutationFn: ({ name, body }: AgentSave) => api.saveAgentSettings(name, body),
    // NOTE: a read already on its way may be from before a save, and land after it.
    onMutate: () => qc.cancelQueries({ queryKey: PIPELINE.queryKey }),
    onSuccess: (_, save) => {
      qc.setQueryData<Pipeline>(
        PIPELINE.queryKey,
        (saved) => saved && withSettings(saved, save.name, save.body),
      );

      sayDropped(save);
    },
    onError: (refusal) => toast(refusal.message, { stays: true }),
    // NOTE: not returned: a refused choice would show until forge is read again.
    onSettled: () => void refreshAfterLast(qc, SETTINGS_MUTATION, PIPELINE.queryKey),
  });
}

const isOlderForge = (models?: ModelList | null): boolean => models === null;

/** A list that could not be asked for, as one forge cannot fetch: with the models read before. */
function unavailable(error: Error, last?: ModelList): ModelList {
  const list: ModelList = {
    metadata: {
      source: 'gateway',
      available: false,
      error: error.message,
      ...(last?.metadata.fetched && { fetched: last.metadata.fetched }),
    },
    data: last?.data ?? [],
  };

  return list;
}

/**
 * The models an agent can run on, read each time the page opens. `undefined` until forge has
 * answered, and `null` from a forge that is older than the choice.
 */
export function useModels(): ModelList | null | undefined {
  const { data, error } = useQuery({
    queryKey: ['models'],
    queryFn: api.listModels,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  // NOTE: a session that ended has its own page (SessionGate).
  const isWorthSaying: boolean = !api.isSignedOut(error) && !isOlderForge(data);
  const models: ModelList | null | undefined =
    error && isWorthSaying ? unavailable(error, data ?? undefined) : data;

  return models;
}

// NOTE: they change only with a rollout of forge, but a tab open since before it must not miss a
// second one: its new tickets would go to the default organization for good.
const ORGANIZATIONS = {
  queryKey: ['organizations'],
  queryFn: api.listOrganizations,
  staleTime: ORGANIZATIONS_STALE_MS,
};

/** The GitHub organizations forge works with; `data` is undefined until forge has answered. */
export const useOrganizations = () => useQuery(ORGANIZATIONS);

/** Whether forge works with more than one organization, so a ticket's own is worth showing. */
export const useSeveralOrganizations = (): boolean => (useOrganizations().data?.length ?? 0) > 1;

export function useTicket(id: string) {
  const refetching: Refetching = useRefetching();
  return useSuspenseQuery({
    queryKey: ['tickets', id],
    queryFn: () => api.getTicket(id),
    ...refetching,
  }).data;
}

/** A ticket as last read, and why the newest read failed when it did. */
export interface TicketRead {
  ticket?: Ticket;
  error?: Error;
  /** Whether forge answered since the ticket was opened, and its newest answer was no error. */
  isFresh: boolean;
  trying: boolean;
  retry: () => void;
}

/** Why the last read of `id` failed, until one succeeds: a query with no data drops it on asking again. */
export function useLastError(
  id: string | undefined,
  error: Error | null,
  hasData: boolean,
): Error | undefined {
  const [last, setLast] = useState<{ id?: string; error: Error }>();
  if (hasData && last) setLast(undefined);
  if (!hasData && error && error !== last?.error) setLast({ id, error });
  const lastError: Error | undefined = last?.id === id ? last?.error : undefined;

  return lastError;
}

/** The same, beside the board: no suspense, and no ticket until forge has answered. */
export function useTicketQuietly(id?: string): TicketRead {
  const refetching: Refetching = useRefetching();
  const { data, error, isFetching, isFetchedAfterMount, refetch } = useQuery({
    queryKey: ['tickets', id],
    queryFn: id ? () => api.getTicket(id) : skipToken,
    // NOTE: read each time it is opened, however fresh, since a decision waits for that read.
    staleTime: 0,
    ...refetching,
  });

  const lastError: Error | undefined = useLastError(id, error, !!data);

  return {
    ticket: data,
    error: error ?? lastError,
    // NOTE: the query counts from when its key last changed, so also from one ticket to the next.
    isFresh: isFetchedAfterMount && !error,
    trying: isFetching,
    retry: () => void refetch(),
  };
}

// NOTE: under the ticket's own key, so whatever reads the ticket again reads its comments again too.
const planCommentsKey = (ticketId?: string): QueryKey => [...LIST_KEY, ticketId, 'plan-comments'];

/** The comments on a ticket's plans as last read. */
export interface PlanCommentsRead {
  comments: PlanComment[];
  /** Asked for, and forge has yet to answer. */
  isPending: boolean;
  /** Why the newest read failed. */
  error?: Error;
  trying: boolean;
  retry: () => void;
}

/** The comments on a ticket's plans, followed while the page is open; none are read without an id. */
export function usePlanComments(ticketId?: string): PlanCommentsRead {
  const refetching: Refetching = useRefetching();
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: planCommentsKey(ticketId),
    queryFn: ticketId ? () => api.listPlanComments(ticketId) : skipToken,
    ...refetching,
  });

  const lastError: Error | undefined = useLastError(ticketId, error, !!data);
  const failure: Error | undefined = error ?? lastError;
  const read: PlanCommentsRead = {
    comments: data ?? [],
    isPending: !!ticketId && !data && !failure,
    error: failure,
    trying: isFetching,
    retry: () => void refetch(),
  };

  return read;
}

/** What approving the plan of a ticket that waits for it would leave unsent. */
export function useUnsent({ id, gate }: Pick<TicketSummary, 'id' | 'gate'>): Unsent {
  const waits: boolean = waitsForPlanApproval({ gate });
  const read: PlanCommentsRead = usePlanComments(waits ? id : undefined);
  const { plans } = useDrafts();
  const draft: PlanDraft = (waits && plans[id]) || NO_DRAFT;
  const unsent: Unsent = toUnsent(read, draft);

  return unsent;
}

/** The same, asked for once and just now, for an approve that shows no comments. */
export async function readUnsent(ticketId: string): Promise<Unsent> {
  const draft: PlanDraft = planDraftOf(ticketId);
  try {
    const comments: PlanComment[] = await api.listPlanComments(ticketId, { sent: false });
    const unsent: Unsent = toUnsent({ comments }, draft);

    return unsent;
  } catch (failure) {
    // NOTE: not swallowed: who asked says that they could not be read, and does not approve.
    const error: Error = failure instanceof Error ? failure : new Error(String(failure));
    const unread: Unsent = toUnsent({ comments: [], error }, draft);

    return unread;
  }
}

type CommentsUpdate = (comments: PlanComment[]) => PlanComment[];

/** Shows a change forge took. */
async function showComments(
  qc: QueryClient,
  ticketId: string,
  update: CommentsUpdate,
): Promise<void> {
  const queryKey: QueryKey = planCommentsKey(ticketId);
  // NOTE: a poll already on its way may be from before the change.
  await qc.cancelQueries({ queryKey });
  qc.setQueryData<PlanComment[]>(queryKey, (comments) => comments && update(comments));
}

// NOTE: after a failure too: forge may have saved it and only the answer got lost.
// NOTE: not returned: the decision that follows a save must not wait for this read.
const refreshComments = (qc: QueryClient, ticketId: string): void =>
  void qc.invalidateQueries({ queryKey: planCommentsKey(ticketId) });

const planCommentMutation = (ticketId: string): string[] => ['plan-comments', ticketId];

/** Whether a comment on the ticket's plan is on its way, also one sent before the plan was closed. */
export const useIsSavingComment = (ticketId: string): boolean => {
  const count: number = useIsMutating({ mutationKey: planCommentMutation(ticketId) });
  const isSaving: boolean = isAny(count);

  return isSaving;
};

/** The same, asked for at a press: a render says it only after the press that follows at once. */
export function useIsSavingNow(ticketId: string): () => boolean {
  const qc: QueryClient = useQueryClient();
  const isSavingNow = (): boolean => {
    const count: number = qc.isMutating({ mutationKey: planCommentMutation(ticketId) });
    const isSaving: boolean = isAny(count);

    return isSaving;
  };

  return isSavingNow;
}

/** Adds a comment. The card shows forge's refusal itself, so there is no toast. */
export function useAddPlanComment(
  ticketId: string,
): UseMutationResult<PlanComment, Error, CreatePlanComment> {
  const qc: QueryClient = useQueryClient();
  const add: UseMutationResult<PlanComment, Error, CreatePlanComment> = useMutation({
    mutationKey: planCommentMutation(ticketId),
    mutationFn: (body: CreatePlanComment) => api.createPlanComment(ticketId, body),
    onSuccess: (added) => showComments(qc, ticketId, (all) => [...all, added]),
    onSettled: () => refreshComments(qc, ticketId),
  });

  return add;
}

interface PlanCommentEdit {
  id: string;
  body: string;
}

/** Changes what a comment says. The card shows forge's refusal itself, so there is no toast. */
export function useEditPlanComment(
  ticketId: string,
): UseMutationResult<PlanComment, Error, PlanCommentEdit> {
  const qc: QueryClient = useQueryClient();
  const edit: UseMutationResult<PlanComment, Error, PlanCommentEdit> = useMutation({
    mutationKey: planCommentMutation(ticketId),
    mutationFn: ({ id, body }: PlanCommentEdit) => api.updatePlanComment(ticketId, id, { body }),
    onSuccess: (edited) =>
      showComments(qc, ticketId, (all) => all.map((c) => (c.id === edited.id ? edited : c))),
    onSettled: () => refreshComments(qc, ticketId),
  });

  return edit;
}

async function removePlanComment(ticketId: string, id: string): Promise<void> {
  try {
    await api.deletePlanComment(ticketId, id);
  } catch (error) {
    // NOTE: already deleted, in another tab perhaps, which is what was asked for.
    if (!api.isNotFound(error)) throw error;
  }
}

/** Deletes a comment. The card shows forge's refusal itself, so there is no toast. */
export function useDeletePlanComment(ticketId: string): UseMutationResult<void, Error, string> {
  const qc: QueryClient = useQueryClient();
  const remove: UseMutationResult<void, Error, string> = useMutation({
    mutationKey: planCommentMutation(ticketId),
    mutationFn: (id: string) => removePlanComment(ticketId, id),
    onSuccess: (_, id) => showComments(qc, ticketId, (all) => all.filter((c) => c.id !== id)),
    onSettled: () => refreshComments(qc, ticketId),
  });

  return remove;
}

/** What forge has on one run. `missing` when it serves no such run, as a forge up to 1.3.0. */
export interface RunRead {
  run?: Run;
  missing: boolean;
  error?: Error;
}

const isMissing = (error: Error | null): boolean =>
  error instanceof api.ApiError && error.status === 404;

/**
 * Runs of the ticket in full, by their id. A run is read again only when the ticket, which is
 * polled, shows that its status or its cost changed, or when the last read of it failed.
 */
export function useRuns(ticketId: string, runs: RunSummary[]): Map<string, RunRead> {
  const qc = useQueryClient();
  const reads = useQueries({
    queries: runs.map(({ id, status, cost_usd }) => ({
      queryKey: ['run', ticketId, id, status, cost_usd],
      queryFn: () => api.getRun(ticketId, id),
      staleTime: Infinity,
      // NOTE: what was read of the run before it changed stays up until the new read is in.
      placeholderData: () =>
        qc.getQueriesData<Run>({ queryKey: ['run', ticketId, id] }).findLast(([, run]) => run)?.[1],
      refetchInterval: ({ state: { error } }: { state: { error: Error | null } }) =>
        error && !isMissing(error) ? POLL_MS : NO_POLL,
      retry: (failures: number, error: Error) => !isMissing(error) && failures < 1,
    })),
  });

  return new Map(
    reads.map(({ data, error }, i) => [
      runs[i]!.id,
      { run: data, missing: isMissing(error), error: error ?? undefined },
    ]),
  );
}

/** A run's log as last read. `missing` from a forge that keeps none. */
export interface RunLogRead {
  log?: RunEventList;
  missing: boolean;
  error?: Error;
}

// ponytail: by the browser's clock; one that is 30 s ahead of forge can miss the last batch.
const isSettling = (finished: string): boolean =>
  Date.now() - Date.parse(finished) < RUN_LOG_SETTLE_MS;

const mayGrow = ({ status, finished }: RunSummary): boolean =>
  isAgentOn(status) || (!!finished && isSettling(finished));

/** `known` with what forge has had since. */
async function readOn(
  ticketId: string,
  runId: string,
  known: RunEvent[] = [],
): Promise<RunEventList> {
  const after: number = known.at(-1)?.seq ?? 0;
  const next: RunEventList = await api.listRunEvents(ticketId, runId, after);
  const list: RunEventList = { ...next, data: [...known, ...next.data] };

  return list;
}

/** What the run's agent did, followed while it works, closely while the log is open. */
export function useRunLog(ticketId: string, run: RunSummary, isOpen: boolean): RunLogRead {
  const queryKey: string[] = ['run-events', ticketId, run.id];
  const { data, error } = useQuery({
    queryKey,
    queryFn: ({ client }) => {
      const known: RunEventList | undefined = client.getQueryData<RunEventList>(queryKey);
      const list: Promise<RunEventList> = readOn(ticketId, run.id, known?.data);

      return list;
    },
    refetchInterval: ({ state }: { state: { error: Error | null } }) => {
      if (isMissing(state.error)) return NO_POLL;
      if (state.error) return POLL_MS;
      const pace: number = isOpen ? RUN_LOG_POLL_MS : POLL_MS;
      const interval: number | false = mayGrow(run) ? pace : NO_POLL;

      return interval;
    },
    retry: (failures: number, error: Error) =>
      !isMissing(error) && !isSessionError(error) && failures < MAX_RETRIES,
  });

  const hasData: boolean = !!data;
  const lastError: Error | undefined = useLastError(run.id, error, hasData);
  const shown: Error | undefined = error ?? lastError;
  const failure: Error | null = shown ?? null;
  const missing: boolean = isMissing(failure);
  const read: RunLogRead = { log: data, missing, error: shown };

  return read;
}

/** The numbers of the last days. They change when a run ends, so a slow poll is enough. */
export const useStats = () =>
  useQuery({ queryKey: ['stats'], queryFn: api.getStats, refetchInterval: STATS_POLL_MS });

const MOST_IN_FULL: number = 50;

/**
 * The tickets with their runs and gates, the last changed first. One is asked for
 * again while an agent has it, and when the list says it changed.
 * ponytail: a request a ticket, so only the last 50. Have forge add these up once there are more.
 */
export function useTicketsInFull(list: TicketSummary[]) {
  const { refetchInterval } = useRefetching();
  const last = list.toSorted((a, b) => b.modified.localeCompare(a.modified)).slice(0, MOST_IN_FULL);
  const reads = useQueries({
    queries: last.map((t) => ({
      queryKey: ['tickets', t.id],
      queryFn: () => api.getTicket(t.id),
      refetchInterval: ({ state }: { state: { data?: Ticket } }) =>
        t.status === 'in_progress' || state.data?.modified !== t.modified
          ? refetchInterval
          : NO_POLL,
    })),
  });

  // NOTE: a read that failed is pending again each time it is retried, and must not count as new.
  const isReading: boolean = reads.some((r) => r.isPending && !r.errorUpdateCount);
  // NOTE: once all were read, a ticket added later must not take the others away.
  const [wasRead, setWasRead] = useState(false);
  if (!isReading && !wasRead) setWasRead(true);

  return {
    tickets: reads.flatMap((r) => r.data ?? []),
    isPending: isReading && !wasRead,
    failed: reads.filter((r) => !r.data && r.errorUpdateCount > 0).length,
  };
}

const HISTORY_MOST = 200;
const HISTORY_AT_ONCE = 4;
const HOUR_MS = 3_600_000;

/**
 * Every ticket that moved since `since`, or is not over yet, with all its runs and gates. Reads a
 * ticket again only once it changed.
 */
export function useHistory(tickets: TicketSummary[], since: number, isOn: boolean) {
  const qc: QueryClient = useQueryClient();
  const wanted = tickets
    .filter((t) => !isOver(t) || Date.parse(t.modified) >= since)
    .toSorted((a, b) => b.modified.localeCompare(a.modified))
    .slice(0, HISTORY_MOST);
  const read = async ({ id, modified }: TicketSummary): Promise<Ticket> => {
    const queryKey = ['tickets', id];
    const known: Ticket | undefined = qc.getQueryData(queryKey);
    if (known && known.modified >= modified) return known;

    // NOTE: the copy is known to be old, so it must not be given back for having been read just now.
    return qc.fetchQuery({
      queryKey,
      queryFn: () => api.getTicket(id),
      staleTime: 0,
      gcTime: HOUR_MS,
    });
  };

  return useQuery({
    queryKey: ['history', wanted.map(({ id, modified }) => `${id}${modified}`).join()],
    enabled: isOn,
    staleTime: Infinity,
    gcTime: 0,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const answers: PromiseSettledResult<Ticket>[] = [];
      // A few at a time: forge has other things to do.
      for (let i = 0; i < wanted.length; i += HISTORY_AT_ONCE)
        answers.push(...(await Promise.allSettled(wanted.slice(i, i + HISTORY_AT_ONCE).map(read))));
      const full: Ticket[] = answers.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
      const [first] = answers;
      // One that can't be read is left out; none at all is an error.
      if (!full.length && first?.status === 'rejected') throw first.reason;

      return full;
    },
  });
}

const say = (error: Error) => toast(error.message);

/**
 * What to do once forge has answered. It runs also when what asked is no longer on the page, where
 * `mutate`'s own callbacks do not, so what it does must fit whatever the page shows by then.
 */
export interface OnAnswer<Answer, Sent = unknown> {
  onSuccess?: (answer: Answer, sent: Sent) => void;
  onError?: (refusal: Error, sent: Sent) => void;
}

const CREATE_MUTATION = ['create-ticket'] as const;

/** Whether a new ticket is on its way, also one sent before the person left the board. */
export const useIsCreating = (): boolean => isAny(useIsMutating({ mutationKey: CREATE_MUTATION }));

/** Creates a ticket. The dialog shows forge's refusal itself: a toast would sit behind it. */
export function useCreateTicket({ onSuccess, onError }: OnAnswer<Ticket, CreateTicket> = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: CREATE_MUTATION,
    mutationFn: api.createTicket,
    onSuccess: (ticket, body) => {
      onSuccess?.(ticket, body);

      return qc.invalidateQueries({ queryKey: LIST_KEY });
    },
    onError,
  });
}

export function useDeleteTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteTicket,
    onSuccess: async () => {
      // NOTE: marked, not awaited: nothing here shows them.
      void qc.invalidateQueries({ queryKey: ARTIFACTS_KEY });
      // Only the list: the deleted ticket's own page is about to close, and asking for it again is a 404.
      await qc.invalidateQueries({ queryKey: LIST_KEY, exact: true });
    },
    onError: say,
  });
}

export interface TicketChange {
  ticket: Pick<TicketSummary, 'id' | 'key'>;
  action: TicketAction;
  /** Shown on the board at once, and taken back when forge refuses. */
  patch?: Partial<TicketSummary>;
  /** The column a move should reach. A toast then says whether the ticket got there. */
  to?: ColumnId;
}

/** Where the ticket is after an approve, or nothing when forge cannot be read just then. */
async function readDecided(id: string): Promise<Ticket | undefined> {
  try {
    const decided: Ticket = await api.getTicket(id);

    return decided;
  } catch {
    // NOTE: forge took the approve, or may have, so a failed read must not look like a refusal.
    return undefined;
  }
}

/**
 * Approves a gate, and returns forge's silence when it did not answer: no refusal, since forge may
 * have approved it and still be merging.
 */
async function approve(gateId: string): Promise<api.TimedOutError | undefined> {
  try {
    await api.decideGate(gateId, { status: 'approved' });

    return undefined;
  } catch (failure) {
    // NOTE: the move stays and the read after it says where the ticket is; the board then refreshes.
    if (!(failure instanceof api.TimedOutError)) throw failure;

    return failure;
  }
}

/** What a change came back with: the ticket as forge has it now, and forge's silence on an approve. */
interface Sent {
  decided: Ticket | undefined;
  timeout: api.TimedOutError | undefined;
}

async function sendChange({ ticket, action }: TicketChange): Promise<Sent> {
  switch (action.kind) {
    case 'update': {
      const decided: Ticket = await api.updateTicket(ticket.id, action.body);
      const updated: Sent = { decided, timeout: undefined };

      return updated;
    }
    case 'approve': {
      const timeout: api.TimedOutError | undefined = await approve(action.gateId);
      // NOTE: the gate answers 200 even when the merge then fails, so read where the ticket really is.
      const decided: Ticket | undefined = await readDecided(ticket.id);
      const approved: Sent = { decided, timeout };

      return approved;
    }
    default: {
      const unknown: never = action;

      throw new Error(`Forge has no action for ${JSON.stringify(unknown)}`);
    }
  }
}

type ListUpdate = (list?: TicketSummary[]) => TicketSummary[] | undefined;

const replaced =
  (ticket: TicketSummary): ListUpdate =>
  (list) =>
    list?.map((t) => (t.id === ticket.id ? ticket : t));

/** Shows the change on the board before forge answers, and returns the ticket as it was. */
async function showPatch(
  qc: QueryClient,
  { ticket, patch }: TicketChange,
): Promise<TicketSummary | undefined> {
  if (!patch) return undefined;
  // NOTE: a poll already on its way would put the ticket back where it was.
  await qc.cancelQueries({ queryKey: LIST_KEY, exact: true });
  const list: TicketSummary[] | undefined = qc.getQueryData<TicketSummary[]>(LIST_KEY);
  const before: TicketSummary | undefined = list?.find((t) => t.id === ticket.id);
  const patched: ListUpdate | undefined = before && replaced({ ...before, ...patch });
  if (patched) qc.setQueryData<TicketSummary[]>(LIST_KEY, patched);

  return before;
}

/** The ticket still waits at the gate the approve was for: forge has not decided it. */
const waitsAtGate = (t: Ticket, { action }: TicketChange): boolean =>
  action.kind === 'approve' && t.gate?.id === action.gateId;

/**
 * How a move went, from the ticket as it is now. After forge's silence it is "approved" only when
 * the ticket shows it: a ticket still at its gate, or one that cannot be read, may not be.
 */
function outcomeOf({ decided, timeout }: Sent, change: TicketChange, to: ColumnId): string {
  const { key } = change.ticket;
  if (!decided && timeout) return `${key}: ${timeout.message}`;
  if (!decided) return `${key} is approved; refreshing to see where it is.`;
  if (timeout && waitsAtGate(decided, change))
    return `${key} is still waiting at ${decided.station}. ${timeout.message}`;

  const outcome: string = moveOutcome(decided, to);

  return outcome;
}

function sayOutcome(sent: Sent, change: TicketChange): void {
  if (!change.to) return;
  const outcome: string = outcomeOf(sent, change, change.to);
  toast(outcome);
}

/** Forge's reason in a toast, or for a start that comes too early the question whether to go ahead. */
function sayRefusal(
  error: Error,
  change: TicketChange,
  send: (change: TicketChange) => void,
): void {
  const { ticket, action } = change;
  const unfinished: LinkedTicket[] | undefined = api.unfinishedOf(error);
  if (unfinished) {
    const again: TicketChange = { ...change, action: startedAnyway(action) };
    const start = (): void => send(again);
    askStartAnyway({ what: ticket.key, unfinished, start });

    return;
  }

  const reason: string = plainReason(error.message, ticket);
  toast(reason);
}

/**
 * A move, a new rank, a start or a cancel. The board shows the change before forge answers;
 * when forge refuses (a stale move is a 409) the ticket goes back and a toast says why, or for a
 * start that comes too early a dialog asks whether to start it anyway.
 */
export function useTicketAction({
  onSuccess,
}: Pick<OnAnswer<Sent, TicketChange>, 'onSuccess'> = {}) {
  const qc = useQueryClient();
  const act: UseMutationResult<Sent, Error, TicketChange, TicketSummary | undefined> = useMutation({
    mutationKey: TICKET_MUTATION,
    mutationFn: sendChange,
    onMutate: (change) => showPatch(qc, change),
    onError: (error, change, before) => {
      // NOTE: only this ticket goes back, so another change still in flight keeps its place.
      const restore: ListUpdate | undefined = before && replaced(before);
      if (restore) qc.setQueryData<TicketSummary[]>(LIST_KEY, restore);
      sayRefusal(error, change, act.mutate);
    },
    onSuccess: (sent, change) => {
      sayOutcome(sent, change);
      onSuccess?.(sent, change);
    },
    onSettled: () => refreshAfterLast(qc),
  });

  return act;
}

export interface PauseEpic {
  set: (parts_paused: boolean, onSettled?: () => void) => void;
  isSending: boolean;
}

/** Pauses an epic, so that forge starts no other task of it, or lets it go on. */
export function usePauseEpic(epic: Ticket): PauseEpic {
  const act: ReturnType<typeof useTicketAction> = useTicketAction();
  const { key } = epic;
  const set: PauseEpic['set'] = (parts_paused, onSettled) => {
    const said: string = parts_paused ? pausedText(epic) : `${key} resumed.`;
    const patch: { parts_paused: boolean } = { parts_paused };
    act.mutate(
      { ticket: epic, action: { kind: 'update', body: patch }, patch },
      { onSuccess: () => toast(said), onSettled },
    );
  };

  const pause: PauseEpic = { set, isSending: act.isPending };

  return pause;
}

/** `ticketId` when the caller wants the ticket read once it is decided. */
type GateDecided = { ticketId?: string; gateId: string; body: DecideGate };

const GATE_MUTATION = [...TICKET_MUTATION, 'gate'] as const;

/**
 * Decides a ticket's open gate, and answers the ticket as it is then, when asked for and when it
 * can be read. The dialog shows forge's refusal itself, so there is no toast.
 */
export function useDecideGate({
  onSuccess,
  onError,
}: OnAnswer<Ticket | undefined, GateDecided> = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: GATE_MUTATION,
    mutationFn: async ({ ticketId, gateId, body }: GateDecided): Promise<Ticket | undefined> => {
      await api.decideGate(gateId, body);

      return ticketId ? readDecided(ticketId) : undefined;
    },
    onSuccess,
    onError,
    onSettled: () => refreshAfterLast(qc),
  });
}

/** How the last decision sent for a gate stands. */
export interface SentDecision {
  pending: boolean;
  refusal?: Error;
}

const isForGate = (variables: unknown, gateId?: string): boolean =>
  typeof variables === 'object' &&
  variables !== null &&
  'gateId' in variables &&
  variables.gateId === gateId;

/** Read from the client, not from who sent it: its ticket may have been closed and opened since. */
export function useSentDecision(gateId?: string): SentDecision {
  const sent = useMutationState({
    filters: {
      mutationKey: GATE_MUTATION,
      predicate: ({ state }) => isForGate(state.variables, gateId),
    },
    select: ({ state }) => state,
  }).at(-1);

  return { pending: sent?.status === 'pending', refusal: sent?.error ?? undefined };
}

/** Saves an edit. The dialog shows forge's refusal itself, so there is no toast. */
export function useEditTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: TICKET_MUTATION,
    mutationFn: ({ id, body }: { id: string; body: UpdateTicket }) => api.updateTicket(id, body),
    onSettled: () => refreshAfterLast(qc),
  });
}

const ARTIFACTS_KEY = ['artifacts'] as const;
const LINK_MUTATION = [...ARTIFACTS_KEY, 'link'] as const;

/** Every artifact, with the tickets that have it. */
export function useArtifacts() {
  const inFlight: number = useIsMutating({ mutationKey: LINK_MUTATION });
  // NOTE: a refetch in the middle of a series of changes would undo the ones forge has yet to hear of.
  const fresh = isAny(inFlight) && { staleTime: Infinity };
  return useQuery({ queryKey: ARTIFACTS_KEY, queryFn: api.listArtifacts, ...fresh });
}

export interface ArtifactLinkChange {
  artifactId: string;
  ticket: ArtifactTicket;
  /** Attach it, or detach it. */
  on: boolean;
}

/**
 * Attaches an artifact to a ticket or detaches it. Shown at once; forge hears of the changes one
 * after another, and what it has is read again after the last.
 */
export function useLinkArtifact() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: LINK_MUTATION,
    scope: { id: 'artifact-links' },
    mutationFn: ({ artifactId, ticket, on }: ArtifactLinkChange): Promise<unknown> =>
      on ? api.attachArtifact(ticket.id, artifactId) : api.detachArtifact(ticket.id, artifactId),
    onMutate: async ({ artifactId, ticket, on }) => {
      await qc.cancelQueries({ queryKey: ARTIFACTS_KEY });
      qc.setQueryData<ListedArtifact[]>(ARTIFACTS_KEY, (all) =>
        all?.map((artifact) => {
          if (artifact.id !== artifactId) return artifact;
          const others: ArtifactTicket[] = artifact.tickets.filter(({ id }) => id !== ticket.id);
          return { ...artifact, tickets: on ? [...others, ticket] : others };
        }),
      );
    },
    onError: say,
    onSuccess: (_, { ticket }) => qc.invalidateQueries({ queryKey: ['tickets', ticket.id] }),
    onSettled: () => refreshAfterLast(qc, LINK_MUTATION, ARTIFACTS_KEY),
  });
}

/** Ends the session, then loads every tab anew: nothing one person read is left for the next. */
export const useSignOut = () =>
  useMutation({ mutationFn: api.signOut, onSuccess: leaveEverywhere });

export const useUsers = () => useQuery({ queryKey: USERS_KEY, queryFn: api.listUsers });

/**
 * What to call the person behind the email forge saved. What belongs to nobody forge knows stays as
 * it is: an agent's `*`, a name from before sign-in, and every email until the people are here.
 */
export function useNameOf(): (email: string) => string {
  const { data } = useQuery({
    queryKey: USERS_KEY,
    queryFn: api.listUsers,
    staleTime: ME_STALE_MS,
    select: namesByEmail,
  });

  return useCallback((email) => data?.get(email) ?? email, [data]);
}

/** Changes the signed-in person's nickname. */
export function useUpdateMe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateMe) => api.updateMe(body),
    // NOTE: after a failure too: forge may have saved it and only the answer got lost.
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ME_KEY }),
        qc.invalidateQueries({ queryKey: USERS_KEY }),
      ]),
  });
}

/** A 409, such as from forge without sign-in, is an answer: asking again changes nothing. */
const retryUnlessOff = (failures: number, error: Error): boolean =>
  failures < MAX_RETRIES && !api.isConflict(error) && !isSessionError(error);

/** The signed-in person's tokens. */
export const useTokens = () =>
  useQuery({ queryKey: TOKENS_KEY, queryFn: api.listTokens, retry: retryUnlessOff });

export function useCreateToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateToken) => api.createToken(body),
    // NOTE: the answer has the secret, so it goes as soon as nothing on the page shows it.
    gcTime: 0,
    // NOTE: not returned: the secret, shown only once, must not wait for the list to load again.
    onSettled: () => void qc.invalidateQueries({ queryKey: TOKENS_KEY }),
  });
}

export function useRevokeToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      try {
        await api.revokeToken(id);
      } catch (error) {
        // NOTE: already revoked, in another tab perhaps, which is what was asked for.
        if (!api.isNotFound(error)) throw error;
      }
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: TOKENS_KEY }),
  });
}

/** What an AI client asks for. It never changes, and once answered it is gone, so it is asked for once. */
export const useInteraction = (uid: string) =>
  useQuery({
    queryKey: ['interaction', uid],
    queryFn: () => api.getInteraction(uid),
    staleTime: Infinity,
    retry: (failures, error) => !api.isNotFound(error) && retryUnlessOff(failures, error),
  });

export const useAnswerInteraction = (uid: string) =>
  useMutation({
    mutationFn: (body: AnswerInteraction) => api.answerInteraction(uid, body),
    onSuccess: ({ url }) => window.location.replace(url),
  });

export const useMyAiCredentials = () =>
  useQuery({
    queryKey: AI_CREDENTIALS_KEY,
    queryFn: api.listMyAiCredentials,
    retry: retryUnlessOff,
  });

// NOTE: the list of people says who has a plan.
function refreshPlans(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: AI_CREDENTIALS_KEY });
  void qc.invalidateQueries({ queryKey: USERS_KEY });
}

export function useSaveMyAiCredential() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ provider, token }: { provider: AiProvider; token: string }) =>
      api.saveMyAiCredential(provider, { token }),
    // NOTE: the variables have the token, so they go as soon as nothing on the page needs them.
    gcTime: 0,
    // NOTE: not returned: the new list unmounts the form, which first has to say that it is saved.
    onSettled: () => refreshPlans(qc),
  });
}

/** Removes the token of someone's AI plan, or without a `userId` the signed-in person's own. */
export function useRemoveAiCredential() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ provider, userId }: { provider: AiProvider; userId?: string }) => {
      try {
        await (userId
          ? api.deleteAiCredential(userId, provider)
          : api.deleteMyAiCredential(provider));
      } catch (error) {
        // NOTE: already removed, in another tab perhaps, which is what was asked for.
        if (!api.isNotFound(error)) throw error;
      }
    },
    onSettled: () => refreshPlans(qc),
  });
}

/** The page shows forge's refusal next to the address, so there is no toast. */
export function useInviteUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (invite: InviteUser) => api.inviteUser(invite),
    // NOTE: after a failure too: forge may have saved it and only the answer got lost.
    onSettled: () => qc.invalidateQueries({ queryKey: USERS_KEY }),
  });
}

export function useUpdateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateUser }) => api.updateUser(id, body),
    // NOTE: after a refusal too: someone else may have changed the person first.
    // NOTE: who asked shows the refusal: a toast would sit behind a dialog.
    onSettled: () => qc.invalidateQueries({ queryKey: USERS_KEY }),
  });
}

const artifactQuery = (id: string, modified?: string) => ({
  queryKey: ['artifact', id, modified],
  queryFn: () => api.getArtifact(id),
  staleTime: 60_000,
});

/**
 * One artifact with its content. Forge changes one only by an edit: with `modified`, as its ticket
 * was last read, an edited one is read again at once.
 */
export const useArtifact = (id: string, modified?: string) => useQuery(artifactQuery(id, modified));

/** The contents of a few artifacts, as far as they are read. */
export const useArtifactsInFull = (list: ArtifactSummary[]): Artifact[] =>
  useQueries({ queries: list.map(({ id, modified }) => artifactQuery(id, modified)) }).flatMap(
    ({ data }) => data ?? [],
  );

export function useCreateArtifact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createArtifact,
    onSuccess: () => qc.invalidateQueries({ queryKey: ARTIFACTS_KEY }),
    onError: say,
  });
}

interface ArtifactSave {
  id: string;
  body: UpdateArtifact;
  /** The edit the body came from. */
  edit: ArtifactEdit;
}

/**
 * Saves an artifact's edit, unless someone changed the artifact since the edit began.
 * NOTE: what follows a save is all here, as the editor may be closed by then.
 */
export function useUpdateArtifact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body, edit }: ArtifactSave) => {
      // ponytail: a change between this read and the save is still lost; forge would have to compare.
      const { name, modified } = await qc.fetchQuery({ ...artifactQuery(id), staleTime: 0 });
      if (modified !== edit.modified)
        throw new Error(`“${name}” changed since you started, so your edit is not saved yet.`);

      return api.updateArtifact(id, body);
    },
    onError: say,
    onSuccess: async ({ modified }, { id, edit }) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ARTIFACTS_KEY }),
        qc.invalidateQueries({ queryKey: ['artifact', id] }),
        // NOTE: a ticket shows its artifacts' names.
        qc.invalidateQueries({ queryKey: LIST_KEY }),
      ]);
      settleArtifact(id, edit, modified);
    },
  });
}

export function useDeleteArtifact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteArtifact,
    onSuccess: () => qc.invalidateQueries({ queryKey: ARTIFACTS_KEY }),
    onError: say,
  });
}

const MCP_SERVERS_KEY = ['mcp-servers'] as const;

/** A 404 is a forge from before MCP servers, and a 409 one that has no key to keep tokens with. */
const retryMcpServers = (failures: number, error: Error): boolean => {
  const isRetried: boolean = retryUnlessOff(failures, error) && !api.isNotFound(error);

  return isRetried;
};

export function useMcpServers(): UseQueryResult<McpServer[], Error> {
  const servers: UseQueryResult<McpServer[], Error> = useQuery({
    queryKey: MCP_SERVERS_KEY,
    queryFn: api.listMcpServers,
    retry: retryMcpServers,
  });

  return servers;
}

/** A change to the server `id`, or without one a new server. */
export type McpServerSave =
  { id: string; body: UpdateMcpServer } | { id?: undefined; body: CreateMcpServer };

const isAddition = (save: McpServerSave): save is { body: CreateMcpServer } =>
  save.id === undefined;

const saveMcpServer = (save: McpServerSave): Promise<McpServer> => {
  const saved: Promise<McpServer> = isAddition(save)
    ? api.createMcpServer(save.body)
    : api.updateMcpServer(save.id, save.body);

  return saved;
};

export function useSaveMcpServer(
  onError?: (error: Error) => void,
): UseMutationResult<McpServer, Error, McpServerSave> {
  const qc: QueryClient = useQueryClient();
  const save: UseMutationResult<McpServer, Error, McpServerSave> = useMutation({
    mutationFn: saveMcpServer,
    onError,
    // NOTE: the variables can have a token: not kept, and not held back until the network returns.
    gcTime: 0,
    networkMode: 'always',
    onSettled: () => qc.invalidateQueries({ queryKey: MCP_SERVERS_KEY }),
  });

  return save;
}

async function removeMcpServer(id: string): Promise<void> {
  try {
    await api.deleteMcpServer(id);
  } catch (error) {
    // NOTE: already removed, in another tab perhaps, which is what was asked for.
    if (!api.isNotFound(error)) throw error;
  }
}

export function useRemoveMcpServer(onRemoved: () => void): UseMutationResult<void, Error, string> {
  const qc: QueryClient = useQueryClient();
  const remove: UseMutationResult<void, Error, string> = useMutation({
    mutationFn: removeMcpServer,
    // NOTE: here and not on `mutate`: the row, and its callbacks, can be gone before the answer.
    onSuccess: onRemoved,
    onError: say,
    onSettled: () => qc.invalidateQueries({ queryKey: MCP_SERVERS_KEY }),
  });

  return remove;
}
