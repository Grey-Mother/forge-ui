// What goes wrong, for the floor to show: checks that failed, and work that takes far too long.
import type { Stats, Ticket, TicketSummary } from '../api/types';
import { isOpenEpic, isOver, isStopped, isWaitingForChecks } from '../lib/board';
import type { Room } from './cast';

const MINUTE = 60_000;
/** Below this nothing is late, however quick the department is as a rule. */
const LEAST_MS = { agent: 15 * MINUTE, person: 60 * MINUTE };
/** Late is this many times as long as a ticket usually takes there. */
const TIMES = 2;

/** Tickets whose pull request has a failed check, until a new build mends it. */
export const failedChecks = (tickets: TicketSummary[]): TicketSummary[] =>
  tickets.filter(
    (t) =>
      !isOver(t) && t.pull_requests?.some((pr) => !pr.merged && pr.checks?.status === 'failed'),
  );

export interface Late {
  ticket: TicketSummary;
  room: Room;
  forMs: number;
}

/** Tickets that take more than twice as long as usual where they are now, the latest first. */
export function lateOf(
  tickets: TicketSummary[],
  full: Ticket[],
  stats: Stats | undefined,
  now: number,
): Late[] {
  return tickets
    .flatMap((ticket): Late[] => {
      const { station: room, gate } = ticket;
      if (isOpenEpic(ticket)) return [];
      if (room === 'intake' || isOver(ticket) || isStopped(ticket) || isWaitingForChecks(ticket))
        return [];
      const usual = stats?.stations.find(({ station }) => station === room);
      const run = full
        .find(({ id }) => id === ticket.id)
        ?.runs.findLast(({ station }) => station === room);
      const since: string | undefined = gate?.created ?? run?.created;
      if (!since) return [];
      const forMs: number = now - Date.parse(since);
      const limit: number = gate
        ? Math.max(LEAST_MS.person, TIMES * (usual?.person_ms ?? 0))
        : Math.max(LEAST_MS.agent, TIMES * (usual?.agent_ms ?? 0));

      return forMs > limit ? [{ ticket, room, forMs }] : [];
    })
    .sort((a, b) => b.forMs - a.forMs);
}
