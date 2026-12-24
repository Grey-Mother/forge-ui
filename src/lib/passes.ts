import type { Gate, GateKind, Station, RunSummary, Ticket } from '../api/types';
import { STATIONS } from '../api/types';
import { STATION_LABEL, STEP_LABEL, stationSteps, type StepState } from './pipeline';

/** A station's state in a pass. `changes` and `rejected`: what a person decided on what it made. */
export type PassState = StepState | 'changes' | 'rejected';

/** One stop on the ticket's way: a run, or a station without one. */
export interface PassNode {
  key: string;
  station: Station;
  state: PassState;
  /** The pass it belongs to, from 0. */
  pass: number;
  /** Left out where no agent runs, at a skipped station and at one still ahead. */
  run?: RunSummary;
  /** `Build`, or `Build #2` once the station has more than one run. */
  label: string;
  /** The gates forge opened on what it made, the oldest first. A failed merge opens another. */
  gates: Gate[];
}

/** The gate a person decides after each of these stations. */
export const GATE_AFTER: Partial<Record<Station, GateKind>> = {
  plan: 'plan_approval',
  review: 'code_review',
};

export const PASS_LABEL: Record<PassState, string> = {
  ...STEP_LABEL,
  changes: 'changes requested',
  rejected: 'rejected',
};

/** An agent has it, or is about to. */
export const isAgentOn = (state: PassState): boolean =>
  state === 'requested' || state === 'running';

const STOPPED: Ticket['status'][] = ['cancelled', 'failed', 'rolled_back'];

type Walked = Pick<Ticket, 'station' | 'status' | 'runs' | 'gates'>;

/**
 * The latest run as the ticket has it: what it made may still wait for a person, or a person
 * rejected it. A run forge had asked for when the ticket was merged by hand never ran; forge fails
 * it after a while, and from then on it reads as failed.
 */
function latestState(run: RunSummary, { station, status }: Walked): PassState {
  const isHere: boolean = run.station === station;
  if (isHere && run.status === 'succeeded' && (status === 'waiting' || status === 'cancelled'))
    return status;
  return run.status === 'requested' && status === 'done' ? 'skipped' : run.status;
}

/** Whether a budget gate holds the ticket's next run, or was where the ticket was cancelled. */
function isHeld({ gates = [] }: Walked): boolean {
  const last: Gate | undefined = gates.at(-1);

  return last?.kind === 'budget' && (last.status === 'open' || last.status === 'rejected');
}

/** When a run was created, once its full read is in. */
export type CreatedOf = (runId: string) => string | undefined;

/**
 * Whether a person sent a build back that no review ran on: forge opens the review gate itself when
 * the checks still fail, do not finish, or a pull request was closed.
 */
function isSentBack(gates: Gate[], from: RunSummary, to: RunSummary, createdOf?: CreatedOf) {
  const start: number = Date.parse(createdOf?.(from.id) ?? '');
  const end: number = Date.parse(createdOf?.(to.id) ?? '');
  // NOTE: false while a time is missing, as NaN compares false.
  return gates.some(({ kind, status, created }) => {
    const at: number = Date.parse(created);
    return kind === 'code_review' && status === 'changes_requested' && at >= start && at <= end;
  });
}

/**
 * Puts each gate after the run it was opened for: the latest run of its station created before it.
 * A review stop without a run counts from the build before it.
 * Until the runs' times are in, it guesses: a gate that asked for changes is the last one of its
 * run, so the next gate of its kind is a later run's.
 */
function placeGates(nodes: PassNode[], gates: Gate[], createdOf?: CreatedOf): void {
  for (const [station, kind] of Object.entries(GATE_AFTER)) {
    const stops = nodes.filter((n) => n.station === station);
    const ran = stops.filter((n) => n.run || (n.state !== 'pending' && n.state !== 'skipped'));
    const at = (n: PassNode): number => {
      const { run } = nodes.slice(0, nodes.indexOf(n) + 1).findLast((m) => m.run) ?? {};
      return Date.parse((run && createdOf?.(run.id)) ?? '');
    };
    const timed: boolean = !!createdOf && stops.every((n) => !Number.isNaN(at(n)));
    const sentBack = ran.filter((n) => n.state === 'changes');
    const guess = [...sentBack];
    for (const gate of gates.filter((g) => g.kind === kind)) {
      const owner = timed ? stops.findLast((n) => at(n) <= Date.parse(gate.created)) : guess[0];
      (owner ?? ran.at(-1))?.gates.push(gate);
      if (gate.status === 'changes_requested') guess.shift();
    }
    // NOTE: sent back with no person asking, as when a review agent asks for changes itself.
    if (timed)
      sentBack
        .filter((n) => !n.gates.some((g) => g.status === 'changes_requested'))
        .forEach((n) => (n.state = 'succeeded'));
  }
  // NOTE: a person let it through with no review.
  nodes
    .filter((n) => n.state === 'skipped' && n.gates.length)
    .forEach((n) => (n.state = 'succeeded'));
  const last = nodes.findLast((n) => n.run || n.gates.length);
  if (last?.gates.at(-1)?.status === 'rejected') last.state = 'rejected';
}

/**
 * The ticket's way through the stations, in order. Going back to a station, or running one again,
 * starts a new pass. Forge does not say why it went back, but only three things do that: a run that
 * did not succeed is tried again, a build whose checks did not pass is fixed, and a person asks for
 * changes to a run that succeeded.
 */
export function passNodes(ticket: Walked, createdOf?: CreatedOf): PassNode[] {
  const steps = stationSteps(ticket);
  const nodes: PassNode[] = [];
  let pass = 0;
  const add = (station: Station, state: PassState, run?: RunSummary) => {
    const runs = ticket.runs.filter((r) => r.station === station);
    const nth = run && runs.length > 1 ? ` #${runs.indexOf(run) + 1}` : '';
    nodes.push({
      key: run?.id ?? `${station}-${pass}`,
      station,
      state,
      pass,
      run,
      label: STATION_LABEL[station] + nth,
      gates: [],
    });
  };

  add('intake', steps[0]!.state);
  let at = 0;
  ticket.runs.forEach((run, i) => {
    const to = STATIONS.indexOf(run.station);
    if (to <= at) {
      const last = nodes.at(-1)!;
      const isRebuild: boolean = last.station === 'build' && run.station === 'build';
      if (isRebuild && isSentBack(ticket.gates ?? [], last.run!, run, createdOf))
        add('review', 'changes');
      // NOTE: build after build, with no person between them, is a fix of its checks.
      else if (last.state === 'succeeded' && !isRebuild) last.state = 'changes';
      pass++;
    } else {
      STATIONS.slice(at + 1, to).forEach((s) => add(s, 'skipped'));
    }
    const isLatest: boolean = i === ticket.runs.length - 1;
    // NOTE: a budget gate is about the next run, so the last one stays as it ended.
    const waits: boolean = isLatest && !isHeld(ticket);
    add(run.station, waits ? latestState(run, ticket) : run.status, run);
    at = to;
  });

  steps.slice(at + 1).forEach(({ station, state }) => {
    // NOTE: a stopped ticket goes nowhere, so nothing is ahead of it.
    if (state === 'pending' && STOPPED.includes(ticket.status)) return;
    // NOTE: merged by hand before this pass's review ran: the older review's result is not this pass's.
    const skipped: boolean = ticket.status === 'done' && station !== 'deploy';
    add(station, skipped ? 'skipped' : state);
  });

  placeGates(nodes, ticket.gates ?? [], createdOf);
  return nodes;
}

/** Why the ticket went from `from` back to `to`, in a few words. */
export function loopReason(from: PassNode, to: PassNode, error?: string): string {
  if (from.state === 'changes') return `Changes requested, back to ${STATION_LABEL[to.station]}`;
  if (from.state === 'succeeded' && from.station === 'build')
    return 'Checks did not pass, back to Build';
  if (from.state === 'succeeded') return `Back to ${STATION_LABEL[to.station]}`;
  const ended = from.state === 'incomplete' ? 'Incomplete' : 'Failed';
  return `${ended}, tried again${error ? `: ${error}` : ''}`;
}

export const passCount = (nodes: PassNode[]): number => nodes.at(-1)!.pass + 1;

/** What a station's runs cost together; undefined while none has a cost. */
export function stationCost(runs: RunSummary[]): number | undefined {
  const costs = runs.flatMap((r) => r.cost_usd ?? []);
  return costs.length ? costs.reduce((a, b) => a + b, 0) : undefined;
}

/**
 * What the ticket cost so far. Forge answers 0 when no run sent a cost, which is not the same as
 * free, so that is undefined too.
 */
export function ticketCost({
  cost_usd,
  runs,
}: Pick<Ticket, 'cost_usd' | 'runs'>): number | undefined {
  const unknown: boolean = cost_usd === 0 && runs.length > 0 && stationCost(runs) === undefined;
  return unknown ? undefined : cost_usd;
}

/** How many runs ended without a cost, so no total has them. */
export const uncosted = (runs: RunSummary[]): number =>
  runs.filter((r) => !isAgentOn(r.status) && r.cost_usd === undefined).length;
