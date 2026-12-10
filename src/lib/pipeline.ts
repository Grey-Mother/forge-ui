import type {
  ColumnId,
  Station,
  StationRecord,
  StoredTicket,
  Ticket,
  TicketStatus,
} from '../api/types';
import { STATIONS } from '../api/types';

/** The board column a station's work shows up in. */
export const COLUMN_STATION: Record<ColumnId, Station> = {
  ready: 'intake',
  plan: 'plan',
  doing: 'build',
  review: 'review',
  done: 'deploy',
};

// ponytail: until the Forge API owns the pipeline, a ticket's station, status and runs are
// worked out from its board fields. Delete this file's use in src/api when the API returns them.
function currentRun(t: StoredTicket): { status: StationRecord['status']; ticket: TicketStatus } {
  switch (t.col) {
    case 'ready':
      return { status: 'succeeded', ticket: 'ready' };
    case 'plan':
      if (t.planState === 'failed') return { status: 'failed', ticket: 'waiting' };
      if (t.planState === 'running') return { status: 'running', ticket: 'in_progress' };
      // A drafted plan waits for a person to approve it.
      return t.plan
        ? { status: 'succeeded', ticket: 'waiting' }
        : { status: 'requested', ticket: 'in_progress' };
    case 'doing':
      return t.claude || t.pr
        ? { status: 'running', ticket: 'in_progress' }
        : { status: 'requested', ticket: 'in_progress' };
    case 'review':
      // Review notes are in: a person decides. Otherwise the review agents are still reading.
      return t.review
        ? { status: 'succeeded', ticket: 'waiting' }
        : { status: 'running', ticket: 'in_progress' };
    case 'done':
      return { status: 'succeeded', ticket: 'done' };
  }
}

export function withPipeline(t: StoredTicket): Ticket {
  const station = COLUMN_STATION[t.col];
  const at = STATIONS.indexOf(station);
  const current = currentRun(t);
  const stations: StationRecord[] = [];
  // Intake runs no agent, so it has no run records.
  for (const name of STATIONS.slice(1, at + 1)) {
    // A ticket built without a plan skipped the plan station (R0 in the API).
    if (name === 'plan' && t.col !== 'plan' && !t.plan) continue;
    const retries = t.retries?.[name] ?? 0;
    for (let attempt = 1; attempt <= retries; attempt++)
      stations.push({ id: `${t.id}-${name}-${attempt}`, name, status: 'failed', attempt });
    stations.push({
      id: `${t.id}-${name}-${retries + 1}`,
      name,
      status: name === station ? current.status : 'succeeded',
      attempt: retries + 1,
    });
  }
  return { ...t, station, status: current.ticket, stations };
}

export type StepState = 'pending' | 'skipped' | 'waiting' | StationRecord['status'];

/** How each of the five stations looks for a ticket: the state of its latest run. */
export function stationSteps(t: Ticket): { station: Station; state: StepState; attempt: number }[] {
  const at = STATIONS.indexOf(t.station);
  return STATIONS.map((station, i) => {
    const run = t.stations.findLast((r) => r.name === station);
    let state: StepState;
    if (i > at) state = 'pending';
    else if (station === 'intake') state = 'succeeded';
    else if (!run) state = 'skipped';
    else if (i === at && t.status === 'waiting' && run.status === 'succeeded') state = 'waiting';
    else state = run.status;
    return { station, state, attempt: run?.attempt ?? 1 };
  });
}

export const STEP_LABEL: Record<StepState, string> = {
  pending: 'not started',
  skipped: 'skipped',
  waiting: 'waiting for a person',
  requested: 'queued',
  running: 'agent working',
  succeeded: 'done',
  incomplete: 'incomplete',
  failed: 'failed',
};

export const STATUS_LABEL: Record<TicketStatus, string> = {
  ready: 'Ready',
  in_progress: 'In progress',
  waiting: 'Needs you',
  done: 'Done',
  cancelled: 'Cancelled',
  failed: 'Failed',
  rolled_back: 'Rolled back',
};

export const STATION_LABEL: Record<Station, string> = {
  intake: 'Intake',
  plan: 'Plan',
  build: 'Build',
  review: 'Review',
  deploy: 'Deploy',
};
