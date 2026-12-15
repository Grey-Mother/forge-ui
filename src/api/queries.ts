import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import { plainReason, type TicketAction } from '../lib/board';
import { toast } from '../lib/toast';
import * as api from './index';
import type { Gate, Ticket, TicketSummary, UpdateTicket } from './types';

// The orchestrator moves tickets on its own, so the board asks again every few seconds.
const POLL_MS = 5000;

const ticketsQuery = { queryKey: ['tickets'], queryFn: api.listTickets, refetchInterval: POLL_MS };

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
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tickets'] }),
    onError: say,
  });
}

export function useDeleteTicket() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.deleteTicket,
    // Only the list: the deleted ticket's own page is about to close, and asking for it again is a 404.
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tickets'], exact: true }),
    onError: say,
  });
}

const LIST_KEY = ['tickets'] as const;

export interface TicketChange {
  ticket: Pick<TicketSummary, 'id' | 'key'>;
  action: TicketAction;
  /** Shown on the board at once, and taken back when forge refuses. */
  patch?: Partial<TicketSummary>;
}

const isApprove = (action: TicketAction): action is Extract<TicketAction, { kind: 'approve' }> =>
  action.kind === 'approve';

async function sendChange({ ticket, action }: TicketChange): Promise<Ticket | Gate> {
  if (isApprove(action)) {
    const gate: Gate = await api.decideGate(action.gateId, { status: 'approved' });
    return gate;
  }
  const updated: Ticket = await api.updateTicket(ticket.id, action.body);
  return updated;
}

/**
 * A move, a new rank, a start or a cancel. The board shows the change before forge answers;
 * when forge refuses (a stale move is a 409) the list goes back and a toast says why.
 */
export function useTicketAction() {
  const qc = useQueryClient();
  return useMutation<Ticket | Gate, Error, TicketChange, TicketSummary[] | undefined>({
    mutationFn: sendChange,
    onMutate: async ({ ticket, patch }) => {
      if (!patch) return undefined;
      // NOTE: a poll that lands mid-request would put the ticket back where it was.
      await qc.cancelQueries({ queryKey: LIST_KEY, exact: true });
      const before: TicketSummary[] | undefined = qc.getQueryData<TicketSummary[]>(LIST_KEY);
      qc.setQueryData<TicketSummary[]>(LIST_KEY, (list) =>
        list?.map((t) => (t.id === ticket.id ? { ...t, ...patch } : t)),
      );
      return before;
    },
    onError: (error, { ticket }, before) => {
      if (before) qc.setQueryData(LIST_KEY, before);
      toast(plainReason(error.message, ticket));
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
