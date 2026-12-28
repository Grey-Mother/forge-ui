import type { Gate, GateKind, RunSummary, Station, Ticket } from '../api/types';
import { isAgentOn, isAgentRun, passCount, passNodes, type PassNode } from './passes';

/** The run an agent has now, or is about to take. One left open by a merge on GitHub is neither. */
export const runNow = (ticket: Ticket): RunSummary | undefined =>
  ticket.status === 'in_progress'
    ? ticket.runs.find((r) => isAgentRun(r) && isAgentOn(r.status))
    : undefined;

/** Never sent back, and no agent's run had to be tried again. */
export const isFirstTry = (ticket: Ticket): boolean =>
  passCount(passNodes({ ...ticket, runs: ticket.runs.filter(isAgentRun) })) === 1;

/** Runs that ended, each with whether its work was sent back; not one whose gate is still open. */
const endsOf = (ticket: Ticket): (PassNode & { isBack: boolean })[] => {
  const nodes: PassNode[] = passNodes(ticket);
  return nodes.flatMap((n, i) => {
    if (!n.run || isAgentOn(n.run.status) || n.state === 'waiting') return [];
    // NOTE: the way goes back after a reviewer that did not approve too, with no gate to say so.
    const isBack: boolean = n.state === 'rejected' || (nodes[i + 1]?.pass ?? n.pass) > n.pass;
    return [{ ...n, isBack: isBack && n.run.status === 'succeeded' }];
  });
};

export interface Outcome {
  station: Station;
  /** Went on to the next station. */
  passed: number;
  /** Worked, but a person or the reviewer sent the ticket back. */
  sentBack: number;
  failed: number;
}

/** How the runs of each station that has agents ended. */
export function outcomesOf(tickets: Ticket[]): Outcome[] {
  const ended = tickets.flatMap(endsOf);
  return (['plan', 'build', 'review'] as const).map((station) => {
    const at = ended.filter((n) => n.station === station);
    const failed = at.filter((n) => n.run!.status !== 'succeeded').length;
    const sentBack = at.filter((n) => n.isBack).length;
    return { station, failed, sentBack, passed: at.length - failed - sentBack };
  });
}

type Happened =
  | { what: 'opened'; by: string }
  | { what: 'shipped' }
  | { what: 'run'; station: Station; ok: boolean }
  | { what: 'gate'; kind: GateKind; decision: Gate['status']; by?: string };
export type FeedEvent = Happened & { id: string; at: string; ticket: Ticket };

/** What happened to one ticket: opened, its runs ended, people decided, shipped. */
function eventsOf(ticket: Ticket): FeedEvent[] {
  const { id, created, modified, status, user_id: by } = ticket;
  const events: FeedEvent[] = [{ what: 'opened', id: `${id}-opened`, at: created, by, ticket }];
  for (const run of ticket.runs) {
    const { station, finished: at } = run;
    const ok: boolean = run.status === 'succeeded';
    if (at) events.push({ what: 'run', id: run.id, at, station, ok, ticket });
  }
  for (const gate of ticket.gates ?? []) {
    const { kind, status: decision, decided: at, decided_by } = gate;
    if (at) events.push({ what: 'gate', id: gate.id, at, kind, decision, by: decided_by, ticket });
  }
  // NOTE: a done ticket takes only a new rank, which is no change: it shipped when it last changed.
  if (status === 'done')
    events.push({ what: 'shipped', id: `${id}-shipped`, at: modified, ticket });
  return events;
}

/** What happened to the tickets, the newest first. */
export const feedOf = (tickets: Ticket[]): FeedEvent[] =>
  tickets.flatMap(eventsOf).toSorted((a, b) => b.at.localeCompare(a.at));
