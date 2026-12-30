import type { GateKind, Station, Ticket, Payer, Gate } from '../api/types';
import type { FallbackReason, RunSummary, RunUsage } from '../api/types';
import { isUiCheck, type Step } from './pipeline';
import { STATIONS } from '../api/types';
import { tokens, money } from './format';
import { STATION_LABEL, STEP_LABEL, stationSteps, stepLabel, type StepState } from './pipeline';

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

/** A gate after a station; a budget gate is after none. */
export type StationGate = Exclude<GateKind, 'budget'>;

/** The gate a person decides after each of these stations. */
export const GATE_AFTER: Partial<Record<Station, StationGate>> = {
  plan: 'plan_approval',
  build: 'ui_check',
  review: 'code_review',
};

const PASS_LABEL: Record<PassState, string> = {
  ...STEP_LABEL,
  changes: 'changes requested',
  rejected: 'rejected',
};

type TokenField = Exclude<keyof RunUsage, 'model' | 'cost'>;

/** The kinds of tokens a run uses. None is counted in another. */
export const TOKEN_FIELDS: [TokenField, string][] = [
  ['input_tokens', 'input'],
  ['output_tokens', 'output'],
  ['reasoning_tokens', 'reasoning'],
  ['cache_read_tokens', 'cache read'],
  ['cache_write_tokens', 'cache write'],
];

/** A stop's state in words. */
export const passLabel = ({ station, state }: Pick<PassNode, 'station' | 'state'>): string =>
  state === 'changes' || state === 'rejected' ? PASS_LABEL[state] : stepLabel({ station, state });

/** An agent is at work on it. */
export const isRunning = (state: PassState): boolean => state === 'running';

/** An agent has it, or is about to. */
export const isAgentOn = (state: PassState): boolean =>
  state === 'requested' || state === 'running';

const STOPPED: Ticket['status'][] = ['cancelled', 'failed', 'rolled_back'];

const isCodeReview = (kind?: GateKind): boolean => kind === 'code_review';
const isBuild = ({ station }: Pick<PassNode, 'station'>): boolean => station === 'build';
const asksChanges = ({ status }: Gate): boolean => status === 'changes_requested';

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

/**
 * The gate at which a person sent a build back that no review ran on: Check the UI, or the review
 * gate, which forge opens itself when the checks still fail, do not finish, or a pull request was
 * closed.
 */
function sentBackAt(gates: Gate[], from: RunSummary, to: RunSummary): GateKind | undefined {
  const [start, end] = [Date.parse(from.created), Date.parse(to.created)];
  const sentBack: Gate | undefined = gates.find((gate) => {
    const at: number = Date.parse(gate.created);
    const isBetween: boolean = asksChanges(gate) && at >= start && at <= end;

    return isBetween;
  });

  const kind: GateKind | undefined = sentBack?.kind;

  return kind;
}

/**
 * Puts each gate after the run it was opened for: the latest run of its station created before it.
 * A review stop without a run counts from the build before it.
 */
function placeGates(nodes: PassNode[], gates: Gate[]): void {
  for (const [station, kind] of Object.entries(GATE_AFTER)) {
    const stops = nodes.filter((n) => n.station === station);
    const ran = stops.filter((n) => n.run || (n.state !== 'pending' && n.state !== 'skipped'));
    const at = (n: PassNode): number => {
      const { run } = nodes.slice(0, nodes.indexOf(n) + 1).findLast((m) => m.run) ?? {};
      return Date.parse(run?.created ?? '');
    };
    for (const gate of gates.filter((g) => g.kind === kind)) {
      const owner = stops.findLast((n) => at(n) <= Date.parse(gate.created));
      (owner ?? ran.at(-1))?.gates.push(gate);
    }
    // NOTE: sent back with no person asking, as when a review agent asks for changes itself.
    ran
      .filter(
        (n) => n.state === 'changes' && !n.gates.some((g) => g.status === 'changes_requested'),
      )
      .forEach((n) => (n.state = 'succeeded'));
  }
  // NOTE: a person let it through with no review.
  nodes
    .filter((n) => n.state === 'skipped' && n.gates.length)
    .forEach((n) => (n.state = 'succeeded'));
  const last = nodes.findLast((n) => n.run || n.gates.length);
  if (last?.gates.at(-1)?.status === 'rejected') last.state = 'rejected';
}

type AddStop = (station: Station, state: PassState, run?: RunSummary) => void;

function toNode(
  { runs }: Walked,
  { station, state, pass, run }: Pick<PassNode, 'station' | 'state' | 'pass' | 'run'>,
): PassNode {
  const same: RunSummary[] = runs.filter((r) => r.station === station);
  const nth: string = run && same.length > 1 ? ` #${same.indexOf(run) + 1}` : '';
  const key: string = run?.id ?? `${station}-${pass}`;
  const label: string = STATION_LABEL[station] + nth;
  const node: PassNode = { key, station, state, pass, run, label, gates: [] };

  return node;
}

/** Shows on the last stop, or on a review stop without a run, why the ticket went back to `run`. */
function markSentBack({ gates = [] }: Walked, last: PassNode, run: RunSummary, add: AddStop): void {
  const isRebuild: boolean = isBuild(last) && isBuild(run);
  const sentBack: GateKind | undefined = isRebuild ? sentBackAt(gates, last.run!, run) : undefined;
  if (isCodeReview(sentBack)) add('review', 'changes');
  else if (isUiCheck(sentBack)) last.state = 'changes';
  // NOTE: build after build, with no person between them, is a fix of its checks.
  else if (last.state === 'succeeded' && !isRebuild) last.state = 'changes';
}

function addAhead({ status }: Walked, steps: Step[], add: AddStop): void {
  steps.forEach(({ station, state }) => {
    // NOTE: a stopped ticket goes nowhere, so nothing is ahead of it.
    if (state === 'pending' && STOPPED.includes(status)) return;
    // NOTE: merged by hand before this pass's review ran: the older review's result is not this pass's.
    const skipped: boolean = status === 'done' && station !== 'deploy';
    add(station, skipped ? 'skipped' : state);
  });
}

/**
 * The ticket's way through the stations, in order. Going back to a station, or running one again,
 * starts a new pass. Forge does not say why it went back, but only three things do that: a run that
 * did not succeed is tried again, a build whose checks did not pass is fixed, and a person asks for
 * changes to a run that succeeded.
 */
export function passNodes(ticket: Walked): PassNode[] {
  const steps = stationSteps(ticket);
  const nodes: PassNode[] = [];
  let pass = 0;
  const add: AddStop = (station, state, run) => {
    const node: PassNode = toNode(ticket, { station, state, pass, run });
    nodes.push(node);
  };

  add('intake', steps[0]!.state);
  let at = 0;
  ticket.runs.forEach((run, i) => {
    const to = STATIONS.indexOf(run.station);
    if (to <= at) {
      markSentBack(ticket, nodes.at(-1)!, run, add);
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

  addAhead(ticket, steps.slice(at + 1), add);
  placeGates(nodes, ticket.gates ?? []);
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

/** All the tokens of a run, cached ones included; undefined when forge has no count of any kind. */
function tokenCount(usage: RunUsage = {}): number | undefined {
  const counts: number[] = TOKEN_FIELDS.flatMap(([field]) => usage[field] ?? []);
  const total: number | undefined = counts.length ? counts.reduce((a, b) => a + b, 0) : undefined;

  return total;
}

/** Not deploy's run: it is forge's own post to Slack, with no agent and nobody who pays. */
export const isAgentRun = ({ station }: Pick<RunSummary, 'station'>): boolean =>
  station !== 'deploy';

/** What a station's runs cost together; undefined while none has a cost. */
export function stationCost(runs: RunSummary[]): number | undefined {
  const costs = runs.filter(isAgentRun).flatMap((r) => r.cost_usd ?? []);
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

const PAYER_LABEL: Record<Payer, string> = { plan: 'Claude plan', gateway: 'LiteLLM' };
const NOBODY_PAID: string = 'The plan could not pay';
const REASON_LABEL: Record<FallbackReason, string> = {
  no_token: 'the ticket’s creator has no Claude token',
  refused: 'Claude refused the creator’s token',
  limit: 'the creator’s plan reached its limit',
};

export const isOnPlan = ({ paid_by }: RunSummary): boolean => paid_by === 'plan';

/** The run was on the plan and failed for it; the run after it is on LiteLLM. */
const couldNotPay = (run: RunSummary): boolean => isOnPlan(run) && !!run.fallback_reason;

/** Who paid for a run, and why its creator's plan did not. */
export interface Payment {
  payer: string;
  reason?: string;
}

/** Undefined for a run from before forge took AI plans. */
export function paymentOf(run: RunSummary): Payment | undefined {
  const { paid_by, fallback_reason }: RunSummary = run;
  const payer: string | undefined = couldNotPay(run)
    ? NOBODY_PAID
    : paid_by && PAYER_LABEL[paid_by];

  if (!payer) return undefined;
  const payment: Payment = {
    payer,
    ...(fallback_reason && { reason: REASON_LABEL[fallback_reason] }),
  };

  return payment;
}

/** What a run used up: the tokens of a run on a plan, which costs nothing here, or else its cost. */
export function spentOn(run: RunSummary, usage?: RunUsage): string | undefined {
  if (couldNotPay(run)) return undefined;
  const used: number | undefined = isOnPlan(run) ? tokenCount(usage) : run.cost_usd;
  if (used === undefined) return undefined;
  const spent: string = isOnPlan(run) ? tokens(used) : money(used);

  return spent;
}

/** What runs cost together, or that the plan paid for all of them. */
export function costLabel(cost: number | undefined, runs: RunSummary[]): string {
  const isPaidByPlan = (run: RunSummary): boolean => isOnPlan(run) && !couldNotPay(run);
  const paid: RunSummary[] = runs.filter(isAgentRun);
  const isAllOnPlan: boolean = !cost && paid.length > 0 && paid.every(isPaidByPlan);
  const label: string = isAllOnPlan ? PAYER_LABEL.plan : money(cost);

  return label;
}

/** How many runs ended without a cost they should have, so no total has them. */
export const uncosted = (runs: RunSummary[]): number =>
  runs.filter(
    (r) => isAgentRun(r) && !isAgentOn(r.status) && r.cost_usd === undefined && !isOnPlan(r),
  ).length;
