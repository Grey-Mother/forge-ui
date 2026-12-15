import {
  keepPreviousData,
  useSuspenseQuery,
  useQueryClient,
  useIsMutating,
  type QueryClient,
  useMutation,
  useQuery,
} from '@tanstack/react-query';
import { moveOutcome, plainReason } from '../lib/board';
import type { ColumnId, TicketAction } from '../lib/board';
import { toast } from '../lib/toast';
import * as api from './index';
import type { Ticket, TicketSummary, UpdateTicket } from './types';

// The orchestrator moves tickets on its own, so the board asks again every few seconds.
const POLL_MS = 5000;

const LIST_KEY = ['tickets'] as const;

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

export function useCreateTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createTicket,
    onSuccess: () => qc.invalidateQueries({ queryKey: LIST_KEY }),
    onError: say,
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
    // NOTE: the gate is approved all the same, so a failed read must not look like a refusal.
    return undefined;
  }
}

/** Approves a gate. A timeout is no refusal: forge may have approved it and still be merging. */
async function approve(gateId: string): Promise<void> {
  try {
    await api.decideGate(gateId, { status: 'approved' });
  } catch (failure) {
    // NOTE: the move stays and the read below says where the ticket is; the board then refreshes.
    if (!(failure instanceof api.TimedOutError)) throw failure;
  }
}

async function sendChange({ ticket, action }: TicketChange): Promise<Ticket | undefined> {
  switch (action.kind) {
    case 'update': {
      const updated: Ticket = await api.updateTicket(ticket.id, action.body);

      return updated;
    }
    case 'approve': {
      await approve(action.gateId);
      // NOTE: the gate answers 200 even when the merge then fails, so read where the ticket really is.
      const decided: Ticket | undefined = await readDecided(ticket.id);

      return decided;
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

/** Says how a move went: from the ticket as it is now, or that it could not be read. */
function sayOutcome(decided: Ticket | undefined, { ticket, to }: TicketChange): void {
  if (!to) return;
  const outcome: string = decided
    ? moveOutcome(decided, to)
    : `${ticket.key} is approved; refreshing to see where it is.`;
  toast(outcome);
}

/**
 * A move, a new rank, a start or a cancel. The board shows the change before forge answers;
 * when forge refuses (a stale move is a 409) the ticket goes back and a toast says why.
 */
export function useTicketAction() {
  const qc = useQueryClient();
  return useMutation<Ticket | undefined, Error, TicketChange, TicketSummary | undefined>({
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

/** Saves an edit. The dialog shows forge's refusal itself, so there is no toast. */
export function useEditTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: TICKET_MUTATION,
    mutationFn: ({ id, body }: { id: string; body: UpdateTicket }) => api.updateTicket(id, body),
    onSettled: () => refreshAfterLast(qc),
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
