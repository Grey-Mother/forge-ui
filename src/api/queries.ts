import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import { moveOutcome, plainReason } from '../lib/board';
import type { ColumnId, TicketAction } from '../lib/board';
import { toast } from '../lib/toast';
import * as api from './index';
import type { Ticket, TicketSummary, UpdateTicket } from './types';

// The orchestrator moves tickets on its own, so the board asks again every few seconds.
const POLL_MS = 5000;

const LIST_KEY = ['tickets'] as const;

const ticketsQuery = { queryKey: LIST_KEY, queryFn: api.listTickets, refetchInterval: POLL_MS };

export const useTickets = () => useSuspenseQuery(ticketsQuery).data;

/** For the shell: no suspense and no throw, so a forge outage never takes the navigation down. */
export const useTicketsQuietly = () => useQuery(ticketsQuery).data ?? [];

export const useTicket = (id: string) =>
  useSuspenseQuery({
    queryKey: ['tickets', id],
    queryFn: () => api.getTicket(id),
    refetchInterval: POLL_MS,
  }).data;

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

async function sendChange({ ticket, action }: TicketChange): Promise<Ticket> {
  switch (action.kind) {
    case 'update': {
      const updated: Ticket = await api.updateTicket(ticket.id, action.body);

      return updated;
    }
    case 'approve': {
      await api.decideGate(action.gateId, { status: 'approved' });
      // NOTE: the gate answers 200 even when the merge then fails, so read where the ticket really is.
      const decided: Ticket = await api.getTicket(ticket.id);

      return decided;
    }
    default: {
      const unknown: never = action;

      throw new Error(`Forge has no action for ${JSON.stringify(unknown)}`);
    }
  }
}

/**
 * A move, a new rank, a start or a cancel. The board shows the change before forge answers;
 * when forge refuses (a stale move is a 409) the ticket goes back and a toast says why.
 */
export function useTicketAction() {
  const qc = useQueryClient();
  return useMutation<Ticket, Error, TicketChange, TicketSummary | undefined>({
    mutationFn: sendChange,
    onMutate: async ({ ticket, patch }) => {
      if (!patch) return undefined;
      // NOTE: a poll that lands mid-request would put the ticket back where it was.
      await qc.cancelQueries({ queryKey: LIST_KEY, exact: true });
      const list: TicketSummary[] | undefined = qc.getQueryData<TicketSummary[]>(LIST_KEY);
      const before: TicketSummary | undefined = list?.find((t) => t.id === ticket.id);
      qc.setQueryData<TicketSummary[]>(LIST_KEY, (now) =>
        now?.map((t) => (t.id === ticket.id ? { ...t, ...patch } : t)),
      );

      return before;
    },
    onError: (error, { ticket }, before) => {
      // NOTE: only this ticket goes back, so another change still in flight keeps its place.
      if (before)
        qc.setQueryData<TicketSummary[]>(LIST_KEY, (now) =>
          now?.map((t) => (t.id === before.id ? before : t)),
        );

      const reason: string = plainReason(error.message, ticket);
      toast(reason);
    },
    onSuccess: (ticket, { to }) => {
      if (!to) return;
      const outcome: string = moveOutcome(ticket, to);
      toast(outcome);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: LIST_KEY }),
  });
}

/** Saves an edit. The dialog shows forge's refusal itself, so there is no toast. */
export function useEditTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateTicket }) => api.updateTicket(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: LIST_KEY }),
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
