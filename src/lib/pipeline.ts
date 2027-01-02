import type {
  Gate,
  GateKind,
  RiskLevel,
  RunStatus,
  Station,
  RunSummary,
  Ticket,
  TicketStatus,
  TicketSummary,
} from '../api/types';
import { STATIONS } from '../api/types';
import { isOpenEpic, isWaitingForChecks } from './board';
import { progressText } from './epics';

export const isUiCheck = (kind?: GateKind): boolean => kind === 'ui_check';
export const asksChanges = ({ status }: Pick<Gate, 'status'>): boolean =>
  status === 'changes_requested';

export type StepState = 'pending' | 'skipped' | 'waiting' | 'cancelled' | RunStatus;

export interface Step {
  station: Station;
  state: StepState;
  attempt: number;
}

// The list returns tickets without their runs, so there the current station's state is read
// from the ticket's status alone. `requested` and `running` cannot be told apart that way.
const FROM_STATUS: Record<TicketStatus, StepState> = {
  ready: 'pending',
  in_progress: 'running',
  waiting: 'waiting',
  done: 'succeeded',
  cancelled: 'cancelled',
  failed: 'failed',
  rolled_back: 'failed',
};

/**
 * How each of the five stations looks for a ticket. With the ticket's runs (`runs`, from
 * GET /v1/tickets/{id}) each station shows its latest run; without them, a best reading of the
 * ticket's station and status.
 */
export function stationSteps(
  t: Pick<TicketSummary, 'station' | 'status' | 'pull_requests'> & { runs?: RunSummary[] },
): Step[] {
  const at = t.status === 'done' ? STATIONS.length - 1 : STATIONS.indexOf(t.station);
  return STATIONS.map((station, i) => {
    const run = t.runs?.findLast((r) => r.station === station);
    const attempt = run?.attempt ?? 1;
    // Intake never has a run, and deploy has one only when forge posts to Slack.
    const agentless = station === 'intake' || station === 'deploy';
    let state: StepState;
    if (i > at) state = 'pending';
    else if (i < at || t.status === 'done')
      state = t.runs && !run && !agentless ? 'skipped' : 'succeeded';
    else if (station === 'intake' && t.status === 'ready') state = 'succeeded';
    // NOTE: no agent works while forge waits for the checks: the build is done.
    else if (!run && isWaitingForChecks(t)) state = 'succeeded';
    // NOTE: a review's run is asked for as the ticket gets there; without one, forge is merging.
    else if (t.runs && !run && station === 'review' && t.status === 'in_progress')
      state = 'succeeded';
    else if (!run || t.status !== 'in_progress') state = FROM_STATUS[t.status];
    else state = run.status;
    return { station, state, attempt };
  });
}

/** The step of the station the ticket is at now. */
export const currentStep = (t: Parameters<typeof stationSteps>[0]) =>
  stationSteps(t)[t.status === 'done' ? STATIONS.length - 1 : STATIONS.indexOf(t.station)]!;

export const STEP_LABEL: Record<StepState, string> = {
  pending: 'not started',
  skipped: 'skipped',
  waiting: 'needs a person',
  cancelled: 'cancelled',
  requested: 'queued',
  running: 'agent working',
  succeeded: 'done',
  incomplete: 'incomplete',
  failed: 'failed',
};

/** A step's state in words. No agent works at deploy: forge posts to Slack there. */
export const stepLabel = ({ station, state }: Pick<Step, 'station' | 'state'>): string =>
  station === 'deploy' && state === 'running' ? 'posting to Slack' : STEP_LABEL[state];

export const STATUS_LABEL: Record<TicketStatus, string> = {
  ready: 'Ready',
  in_progress: 'In progress',
  waiting: 'Needs a person',
  done: 'Done',
  cancelled: 'Cancelled',
  failed: 'Failed',
  rolled_back: 'Rolled back',
};

/** In place of the status while `isWaitingForChecks`. */
export const WAITING_FOR_CHECKS = 'Waiting for checks';

export const GATE_LABEL: Record<GateKind, string> = {
  plan_approval: 'Plan approval',
  ui_check: 'Check the UI',
  code_review: 'Code review',
  budget: 'Budget',
};

// NOTE: for the middle of a sentence, where "check the UI" would read as an order.
export const GATE_NAME: Record<GateKind, string> = {
  plan_approval: 'plan approval',
  ui_check: 'UI check',
  code_review: 'code review',
  budget: 'budget',
};

export const STATION_LABEL: Record<Station, string> = {
  intake: 'Intake',
  plan: 'Plan',
  build: 'Build',
  review: 'Review',
  deploy: 'Deploy',
};

const WORKING: Record<Station, string> = {
  intake: 'Starting…',
  plan: 'Planning…',
  build: 'Building…',
  review: 'Reviewing…',
  deploy: 'Posting to Slack…',
};

const NEEDS: Record<GateKind, string> = {
  plan_approval: 'Needs approval',
  ui_check: 'Needs a look',
  code_review: 'Needs approval',
  budget: 'Needs budget',
};

/** A Slack channel as people read it: a name gets its #, an ID stays as it is. */
export const channelName = (channel: string): string =>
  /^[CG][A-Z0-9]{8,}$/.test(channel) ? channel : `#${channel}`;

/** What happens to the ticket now, in a word or two. */
export function doingOf(
  t: Pick<TicketSummary, 'station' | 'status' | 'gate' | 'pull_requests'> &
    Pick<Partial<Ticket>, 'gates' | 'parts_progress' | 'parts_paused'>,
): string {
  // NOTE: forge keeps an open epic in progress at plan, where no agent is on it.
  if (isOpenEpic(t)) {
    const progress: string = progressText(t);

    return progress;
  }

  if (isWaitingForChecks(t)) return WAITING_FOR_CHECKS;
  const wasSentBack: boolean = !!t.gates?.some(
    ({ kind, status }) => kind === 'plan_approval' && status === 'changes_requested',
  );
  if (t.status === 'in_progress')
    return t.station === 'plan' && wasSentBack ? 'Updating plan…' : WORKING[t.station];
  if (t.status === 'waiting' && t.gate) return NEEDS[t.gate.kind];

  return STATUS_LABEL[t.status];
}

/** Who has to approve what, by risk. Forge treats a ticket without a risk as the highest. */
export const RISK_MEANS: Record<RiskLevel, string> = {
  R0: 'No approval needed',
  R1: 'A person approves the code',
  R2: 'A person approves the plan and the code',
  R3: 'A person approves the plan and the code',
};
