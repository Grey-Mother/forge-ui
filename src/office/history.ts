// What happened before now, out of what forge keeps of each ticket: every run and every decision, with
// its times. Nothing is guessed: a ticket is shown where forge had it at that moment.
import type { Gate, OpenGate, RunSummary, Station, Ticket, TicketSummary } from '../api/types';
import { isDone, isOver } from '../lib/board';

type MomentKind =
  'came' | 'started' | 'asked' | 'approved' | 'sentBack' | 'rejected' | 'failed' | 'shipped';

export interface Moment {
  at: number;
  kind: MomentKind;
  ticket: Ticket;
  station: Station;
  /** What a person said with their decision. */
  comment?: string;
}

const GATE_AT: Record<OpenGate['kind'], Station | undefined> = {
  plan_approval: 'plan',
  ui_check: 'build',
  code_review: 'review',
  budget: undefined,
};
/** So soon after a failed run, the next one is forge's own retry, not a stop. */
const RETRY_MS = 60_000;

const ms = (time?: string): number => (time ? Date.parse(time) : Infinity);
const didFail = ({ status }: RunSummary): boolean => status === 'failed' || status === 'incomplete';

/** When the last of its pull requests was merged. A later edit of the ticket does not count. */
export function shippedAt(t: Pick<TicketSummary, 'pull_requests' | 'modified'>): number {
  const merged: number[] = (t.pull_requests ?? []).flatMap((pr) =>
    pr.merged ? ms(pr.merged) : [],
  );

  return merged.length ? Math.max(...merged) : ms(t.modified);
}

const overAt = (t: Ticket): number =>
  isDone(t) ? shippedAt(t) : isOver(t) ? ms(t.modified) : Infinity;

const stationOf = (gate: Gate, runs: RunSummary[]): Station =>
  GATE_AT[gate.kind] ?? runs.findLast((r) => ms(r.created) <= ms(gate.created))?.station ?? 'plan';

/** The ticket as it was at a moment, or nothing before it came. */
export function asOf(ticket: Ticket, at: number): TicketSummary | undefined {
  if (at < ms(ticket.created)) return undefined;
  const { runs, gates = [] } = ticket;
  const rest: TicketSummary = { ...ticket, gate: undefined };
  if (at >= overAt(ticket)) return rest;
  const was = (station: Station, status: TicketSummary['status']): TicketSummary => ({
    ...rest,
    station,
    status,
    pull_requests: undefined,
    // NOTE: until its plan is approved it is no epic yet, and someone plans it.
    parts_progress: undefined,
  });

  const gate: Gate | undefined = gates.findLast((g) => ms(g.created) <= at);
  if (gate && ms(gate.decided) > at) {
    const { id, kind, created } = gate;

    return { ...was(stationOf(gate, runs), 'waiting'), gate: { id, kind, created } };
  }
  const index: number = runs.findLastIndex((r) => ms(r.created) <= at);
  const run: RunSummary | undefined = runs[index];
  if (!run) return was('intake', 'ready');
  const now: TicketSummary = was(run.station, 'in_progress');
  if (ms(run.finished) > at) return now;
  const isRetried: boolean = ms(runs[index + 1]?.created) - ms(run.finished) < RETRY_MS;
  if (didFail(run)) return isRetried ? now : was(run.station, 'failed');
  if (run.station !== 'build') return { ...now, parts_progress: ticket.parts_progress };
  // Built, and the review has not begun: it waits for its checks.
  const checks = { status: 'pending' as const, failed: [] };

  return {
    ...now,
    pull_requests: ticket.pull_requests?.map((pr) => ({ ...pr, merged: undefined, checks })),
  };
}

const KIND_OF = {
  approved: 'approved',
  changes_requested: 'sentBack',
  rejected: 'rejected',
} as const;

/** All that happened, the oldest first. */
export function momentsOf(tickets: Ticket[], from = 0, to = Infinity): Moment[] {
  return tickets
    .flatMap((ticket): Moment[] => {
      const { runs, gates = [] } = ticket;
      const all: Moment[] = [{ at: ms(ticket.created), kind: 'came', ticket, station: 'intake' }];
      for (const run of runs) {
        const { station } = run;
        all.push({ at: ms(run.created), kind: 'started', ticket, station });
        if (didFail(run)) all.push({ at: ms(run.finished), kind: 'failed', ticket, station });
      }
      for (const gate of gates) {
        const station: Station = stationOf(gate, runs);
        all.push({ at: ms(gate.created), kind: 'asked', ticket, station });
        if (gate.status !== 'open') {
          const { comment } = gate;
          all.push({ at: ms(gate.decided), kind: KIND_OF[gate.status], ticket, station, comment });
        }
      }
      if (isDone(ticket))
        all.push({ at: shippedAt(ticket), kind: 'shipped', ticket, station: 'deploy' });

      return all;
    })
    .filter(({ at }) => at >= from && at <= to)
    .sort((a, b) => a.at - b.at);
}

const DOES: Partial<Record<Station, string>> = {
  plan: 'is being planned',
  build: 'is being built',
  review: 'is being reviewed',
};

export function saysMoment({ kind, ticket: { key }, station }: Moment): string {
  const what: string = station === 'plan' ? 'plan' : 'code';
  const says: Record<MomentKind, string> = {
    came: 'came in',
    started: DOES[station] ?? 'moved on',
    asked: `waits for a decision on its ${what}`,
    approved: `got its ${what} approved`,
    sentBack: `was sent back with changes to its ${what}`,
    rejected: 'was rejected',
    failed: `had a failed run at ${station}`,
    shipped: 'shipped',
  };

  return `${key} ${says[kind]}`;
}

/** A stretch of time played in a set number of seconds, with the quiet hours cut short. */
interface Timeline {
  length: number;
  at: (seconds: number) => number;
  secondsAt: (time: number) => number;
}

/** No stretch without news takes more than this share of the whole. */
const QUIET_SHARE = 1 / 200;

export function timelineOf(times: number[], from: number, to: number, length: number): Timeline {
  const marks: number[] = [from, ...times.filter((t) => t > from && t < to), to];
  const most: number = Math.max(1, (to - from) * QUIET_SHARE);
  const sums: number[] = [0];
  for (let i = 1; i < marks.length; i += 1)
    sums.push(sums[i - 1]! + Math.min(most, marks[i]! - marks[i - 1]!));
  const total: number = sums.at(-1)! || 1;
  /** Finds the stretch in one list, and gives the same place in the other. */
  const carry = (value: number, a: number[], b: number[]): number => {
    const i: number = Math.max(
      1,
      a.findIndex((v) => v >= value),
    );
    const [a0, a1, b0, b1] = [a[i - 1]!, a[i]!, b[i - 1]!, b[i]!];

    return b0 + (a1 > a0 ? (value - a0) / (a1 - a0) : 1) * (b1 - b0);
  };

  return {
    length,
    at: (seconds) =>
      seconds >= length ? to : carry((Math.max(0, seconds) / length) * total, sums, marks),
    secondsAt: (time) => (carry(Math.min(to, Math.max(from, time)), marks, sums) / total) * length,
  };
}
