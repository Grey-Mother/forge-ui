import {
  keepPreviousData,
  useSuspenseQuery,
  useQueryClient,
  useIsMutating,
  MutationCache,
  QueryClient,
  QueryCache,
  useMutation,
  useQuery,
} from '@tanstack/react-query';
import { moveOutcome, plainReason } from '../lib/board';
import type { ColumnId, TicketAction } from '../lib/board';
import { NO_REASON, isTaken, type InviteOutcome } from '../lib/people';
import { leaveEverywhere } from '../lib/signIn';
import { toast } from '../lib/toast';
import * as api from './index';
import type {
  DecideGate,
  InviteUser,
  Me,
  Permission,
  Role,
  Ticket,
  TicketSummary,
  UpdateTicket,
  UpdateUser,
  User,
} from './types';

// The orchestrator moves tickets on its own, so the board asks again every few seconds.
const POLL_MS = 5000;
const LIST_KEY = ['tickets'] as const;
const ME_KEY = ['me'] as const;
const USERS_KEY = ['users'] as const;
/** How old what we know of the signed-in person may get before a page asks again. */
const ME_STALE_MS: number = 60_000;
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
const isAny = (count: number): boolean => count > 0;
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

/** Reads the list again once forge has answered every ticket change still in flight. */
function refreshAfterLast(qc: QueryClient): Promise<void> | undefined {
  // NOTE: this change still counts as in flight here; a refetch now would wipe another's patch.
  const inFlight: number = qc.isMutating({ mutationKey: TICKET_MUTATION });
  if (!isLast(inFlight)) return undefined;
  const refreshed: Promise<void> = qc.invalidateQueries({ queryKey: LIST_KEY });

  return refreshed;
}

function useTicketsQuery() {
  const refetching: Refetching = useRefetching();
  return { queryKey: LIST_KEY, queryFn: api.listTickets, ...refetching };
}

export const useTickets = () => useSuspenseQuery(useTicketsQuery()).data;

/** For the shell: no suspense and no throw, so a forge outage never takes the navigation down. */
export const useTicketsQuietly = () => useQuery(useTicketsQuery()).data ?? [];

export function useTicket(id: string) {
  const refetching: Refetching = useRefetching();
  return useSuspenseQuery({
    queryKey: ['tickets', id],
    queryFn: () => api.getTicket(id),
    ...refetching,
  }).data;
}

export const useHealth = () =>
  useQuery({
    queryKey: ['health'],
    queryFn: api.getHealth,
    refetchInterval: POLL_MS,
    retry: false,
  });

const say = (error: Error) => toast(error.message);

/** Creates a ticket. The dialog shows forge's refusal itself: a toast would sit behind it. */
export function useCreateTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createTicket,
    onSuccess: () => qc.invalidateQueries({ queryKey: LIST_KEY }),
  });
}

export function useDeleteTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteTicket,
    // Only the list: the deleted ticket's own page is about to close, and asking for it again is a 404.
    onSuccess: () => qc.invalidateQueries({ queryKey: LIST_KEY, exact: true }),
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

/**
 * A move, a new rank, a start or a cancel. The board shows the change before forge answers;
 * when forge refuses (a stale move is a 409) the ticket goes back and a toast says why.
 */
export function useTicketAction() {
  const qc = useQueryClient();
  return useMutation<Sent, Error, TicketChange, TicketSummary | undefined>({
    mutationKey: TICKET_MUTATION,
    mutationFn: sendChange,
    onMutate: (change) => showPatch(qc, change),
    onError: (error, { ticket }, before) => {
      // NOTE: only this ticket goes back, so another change still in flight keeps its place.
      const restore: ListUpdate | undefined = before && replaced(before);
      if (restore) qc.setQueryData<TicketSummary[]>(LIST_KEY, restore);
      const reason: string = plainReason(error.message, ticket);
      toast(reason);
    },
    onSuccess: sayOutcome,
    onSettled: () => refreshAfterLast(qc),
  });
}

/** Decides a ticket's open gate. The dialog shows forge's refusal itself, so there is no toast. */
export function useDecideGate() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: TICKET_MUTATION,
    mutationFn: ({ gateId, body }: { gateId: string; body: DecideGate }) =>
      api.decideGate(gateId, body),
    onSettled: () => refreshAfterLast(qc),
  });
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

/** Ends the session, then loads every tab anew: nothing one person read is left for the next. */
export const useSignOut = () =>
  useMutation({ mutationFn: api.signOut, onSuccess: leaveEverywhere });

export const useUsers = () => useQuery({ queryKey: USERS_KEY, queryFn: api.listUsers });

/** What forge's refusal of one address, or its silence, means for that address. */
function refusedInvite(email: string, error: unknown): InviteOutcome {
  const message: string = error instanceof Error ? error.message : NO_REASON;
  const refused: InviteOutcome = { email, kind: 'failed', message };
  if (api.isConflict(error)) return { ...refused, kind: 'taken' };
  if (api.mayHaveChanged(error)) return { ...refused, kind: 'unsure' };

  return refused;
}

async function inviteOne(invite: InviteUser): Promise<InviteOutcome> {
  const { email } = invite;
  try {
    const user: User = await api.inviteUser(invite);

    return { email, kind: 'invited', user };
  } catch (error) {
    // NOTE: these say something about who asks, not about the address, so the whole invite fails.
    if (isSessionError(error)) throw error;
    const outcome: InviteOutcome = refusedInvite(email, error);

    return outcome;
  }
}

async function knownUsers(): Promise<User[]> {
  try {
    const users: User[] = await api.listUsers();

    return users;
  } catch {
    // NOTE: the others still went as they went; the taken ones then say only that.
    return [];
  }
}

/**
 * Invites each address with the same role, and says how each one went. Forge refuses an address it
 * knows, also a removed person's, so those are looked up: what to do next depends on who it is.
 */
async function invitePeople({
  emails,
  role,
}: {
  emails: string[];
  role: Role;
}): Promise<InviteOutcome[]> {
  const outcomes: InviteOutcome[] = await Promise.all(
    emails.map((email) => inviteOne({ email, role })),
  );

  if (!outcomes.some(isTaken)) return outcomes;
  const users: User[] = await knownUsers();
  const known: InviteOutcome[] = outcomes.map((outcome) => ({
    ...outcome,
    user: outcome.user ?? users.find(({ email }) => email === outcome.email),
  }));

  return known;
}

/** The dialog shows how each address went, and any refusal, so there is no toast. */
export function useInvitePeople() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: invitePeople,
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

/** One page of artifacts. The last page stays on screen while the next one loads. */
export const useArtifacts = (query: api.ArtifactQuery) =>
  useQuery({
    queryKey: ['artifacts', query],
    queryFn: () => api.listArtifacts(query),
    placeholderData: keepPreviousData,
  });

export function useCreateArtifact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createArtifact,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['artifacts'] }),
    onError: say,
  });
}

export function useDeleteArtifact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteArtifact,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['artifacts'] }),
    onError: say,
  });
}
