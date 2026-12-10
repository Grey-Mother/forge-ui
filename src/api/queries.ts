import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import { toast } from '../lib/toast';
import * as api from './index';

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
