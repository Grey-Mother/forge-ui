import type {
  RunSummary,
  TicketSummary,
  TicketStatus,
  UpdateTicket,
  LinkedTicket,
  GateKind,
  OpenGate,
  Priority,
  Station,
  Ticket,
} from '../api/types';
import type { PullRequestKey, PullRequest, Gate } from '../api/types';
import { doingOf } from './pipeline';

export const COLUMNS = [
  {
    id: 'backlog',
    name: 'Backlog',
    color: 'var(--color-muted)',
    does: 'Waiting to start.',
  },
  {
    id: 'plan',
    name: 'Plan',
    color: 'var(--color-plan)',
    does: 'Agents write the plan.',
  },
  {
    id: 'build',
    name: 'Build',
    color: 'var(--color-ink)',
    does: 'Agents write the code.',
  },
  {
    id: 'review',
    name: 'Review',
    color: 'var(--color-warn)',
    does: 'Agents check the code.',
  },
  { id: 'done', name: 'Done', color: 'var(--color-ok)', does: 'Merged.' },
] as const;
export type ColumnId = (typeof COLUMNS)[number]['id'];

const STATION_COLUMN: Record<TicketSummary['station'], ColumnId> = {
  intake: 'backlog',
  plan: 'plan',
  build: 'build',
  review: 'review',
  deploy: 'done',
};

/** The board column a ticket sits in: forge's station and status, nothing of the UI's own. */
export const columnOf = (t: Pick<TicketSummary, 'station' | 'status'>): ColumnId =>
  // A finished ticket is Done wherever forge left its station.
  t.status === 'done' ? 'done' : STATION_COLUMN[t.station];

/** Forge waits for a person to act on the ticket. */
export const isWaiting = (t?: Pick<TicketSummary, 'status'>): boolean => t?.status === 'waiting';

/**
 * The build succeeded, and forge waits for the checks of its pull requests before the review. Read
 * without the runs, so it holds for a listed ticket too: forge clears `pending` when it asks for a
 * new build.
 */
export const isWaitingForChecks = (
  t: Pick<TicketSummary, 'station' | 'status' | 'pull_requests'>,
): boolean =>
  t.status === 'in_progress' &&
  t.station === 'build' &&
  !!t.pull_requests?.some((pr) => !pr.merged && pr.checks?.status === 'pending');

/** A ticket that was split into tasks. */
export const isEpic = (t: Pick<TicketSummary, 'parts_progress'>): boolean => !!t.parts_progress;

/** Its tasks are under way. Forge keeps it `in_progress` at plan, with no agent on it. */
export const isOpenEpic = (t: Pick<TicketSummary, 'status' | 'parts_progress'>): boolean =>
  isEpic(t) && !isOver(t);

type Workable = Parameters<typeof isWaitingForChecks>[0] & Pick<TicketSummary, 'parts_progress'>;

/** An agent, or forge itself, works on the ticket now: not while it waits for checks or its tasks. */
export const isWorking = (t: Workable): boolean =>
  t.status === 'in_progress' && !isWaitingForChecks(t) && !isOpenEpic(t);

/** Set by `withoutGate`: the ticket waits at a gate, which this person may not decide. */
interface Withheld {
  isGateWithheld?: boolean;
}

/** It stands still with no gate for a person to decide: only a new try moves it. */
export const isStopped = (t: Pick<TicketSummary, 'status' | 'gate'> & Withheld): boolean =>
  t.status === 'failed' || (isWaiting(t) && !t.gate && !t.isGateWithheld);

/** Where it stands, in a few words. */
export const standingOf = (
  t: Parameters<typeof doingOf>[0] & Pick<TicketSummary, 'waits_for' | 'start_by_hand'> & Withheld,
): string => {
  if (isStopped(t)) return 'Stopped';
  if (isStartedByHand(t)) return 'Start by hand';
  const standing: string = isReadyToStart(t) ? 'Ready to start' : doingOf(t);

  return standing;
};

/** Stopped as its review did not approve, not as a run went wrong. */
export const isRefused = (t: Pick<Ticket, 'status' | 'gate' | 'station' | 'runs'>): boolean => {
  const last: RunSummary | undefined = t.runs.at(-1);

  return (
    isStopped(t) &&
    t.station === 'review' &&
    last?.station === 'review' &&
    last.status === 'succeeded'
  );
};

/** Whether two reads of a ticket show the same open gate, so what one has belongs to the other. */
export const isAtSameGate = (
  a: Pick<TicketSummary, 'gate'>,
  b?: Pick<TicketSummary, 'gate'>,
): boolean => !!a.gate && a.gate.id === b?.gate?.id;

/** Cancelled and rolled back: out of the factory without shipping. */
export const isClosed = (t: Pick<TicketSummary, 'status'>) =>
  t.status === 'cancelled' || t.status === 'rolled_back';

/** A column's name, or nothing for an id that is no column's. */
export const columnNamed = (id: string): string | undefined =>
  COLUMNS.find((c) => c.id === id)?.name;

export const columnName = (id: ColumnId): string => columnNamed(id) ?? id;
export const isColumnId = (id: string): id is ColumnId => COLUMNS.some((c) => c.id === id);

// NOTE: only what forge can really do moves a ticket.

/** One request to forge that changes a ticket. */
export type TicketAction =
  { kind: 'update'; body: UpdateTicket } | { kind: 'approve'; gateId: string };

export interface Move {
  to: ColumnId;
  action: TicketAction;
  /** What the move does, to finish "Drop it on Plan to …". */
  does: string;
}

type Movable = Pick<
  TicketSummary,
  'station' | 'status' | 'gate' | 'pull_requests' | 'proposed_parts' | 'parent'
> &
  Withheld;

type Planned = Pick<TicketSummary, 'proposed_parts'>;

/** Whether its plan has tasks, so that approving it takes a choice: split it, or build it as one. */
export const hasTasks = (t: Planned): t is Required<Planned> => !!t.proposed_parts?.length;

export const isBacklog = (t: Pick<TicketSummary, 'station' | 'status'>): boolean =>
  t.station === 'intake' && t.status === 'ready';

/** A task in the backlog that forge never starts by itself. */
export const isStartedByHand = (
  t: Pick<TicketSummary, 'station' | 'status' | 'start_by_hand'>,
): boolean => isBacklog(t) && !!t.start_by_hand;

export const isDone = (t: Pick<TicketSummary, 'status'>): boolean => t.status === 'done';

/** Out of the factory, shipped or not. */
export const isOver = (t: Pick<TicketSummary, 'status'>): boolean => isDone(t) || isClosed(t);

export const isAny = (count: number): boolean => count > 0;

export const isOne = (count: number): boolean => count === 1;

/** How many tickets wait for a person, in words. */
export const needsPerson = (count: number): string =>
  `${count} ${isOne(count) ? 'needs' : 'need'} a person`;

type Waiter = Pick<TicketSummary, 'station' | 'status' | 'waits_for'>;

// NOTE: forge counts only `done`, so a cancelled ticket still holds up the ones that wait for it.
export const unfinishedWaits = ({ waits_for = [] }: Pick<Waiter, 'waits_for'>): LinkedTicket[] =>
  waits_for.filter((t) => !isDone(t));

export const isReadyToStart = (t: Waiter): boolean =>
  isBacklog(t) && !!t.waits_for?.length && !unfinishedWaits(t).length;

type AtGate = Movable & { gate: OpenGate };

const waitsAt = (t: Movable, station: Station, kind: GateKind): t is AtGate =>
  t.station === station && t.status === 'waiting' && t.gate?.kind === kind;

/** Forge starts a ticket at plan, R0 too: the build takes its repositories from the plan. */
const START: Move = {
  to: 'plan',
  action: { kind: 'update', body: { status: 'in_progress' } },
  does: 'start it',
};

/** Its epic has the plan already, so forge starts a task at build. */
const START_TASK: Move = { ...START, to: 'build' };

const isTask = (t: Pick<TicketSummary, 'parent'>): boolean => !!t.parent;

function approveMove(gate: OpenGate, to: ColumnId, does: string): Move {
  const approve: Move = { to, action: { kind: 'approve', gateId: gate.id }, does };

  return approve;
}

/**
 * The one column a person can move the ticket to, and the forge action behind it. Every other
 * move has no action in forge, so the board offers no drop target for it.
 */
export function moveOf(t: Movable): Move | undefined {
  if (isBacklog(t)) {
    const start: Move = isTask(t) ? START_TASK : START;

    return start;
  }

  if (waitsAt(t, 'plan', 'plan_approval')) {
    // NOTE: a move cannot say whether to split the ticket, and forge refuses an approve without it.
    if (hasTasks(t)) return undefined;
    const approvePlan: Move = approveMove(t.gate, 'build', 'approve its plan');

    return approvePlan;
  }

  if (waitsAt(t, 'review', 'code_review')) {
    const does: string = 'approve its review, which merges it';
    const approveReview: Move = approveMove(t.gate, 'done', does);

    return approveReview;
  }

  return undefined;
}

const isDoneColumn = (column: ColumnId): boolean => column === 'done';

/** A move to Done approves the code review, and forge then merges the pull requests. */
export const mergesOnMove = (move: Pick<Move, 'to'>): boolean => isDoneColumn(move.to);

const START_DOES: string = 'Drop to start it';
const STARTED: string = 'This starts it';

const DROP_DOES: Partial<Record<ColumnId, string>> = {
  build: 'Drop to approve the plan',
  done: 'Drop to open it and merge',
};

const DROPPED: Partial<Record<ColumnId, string>> = {
  build: 'This approves its plan',
  done: 'It opens, to be merged from there',
};

const NOT_YET: Partial<Record<ColumnId, string>> = {
  plan: 'The plan isn’t ready yet',
  build: 'Forge moves it when the code is ready',
  review: 'The review is still running',
};

const placeOf = (column: ColumnId): number => COLUMNS.findIndex((c) => c.id === column);

/** The column after each, and what a ticket needs there before it goes further. */
const NEXT: Partial<Record<ColumnId, { column?: ColumnId; needs: string }>> = {
  backlog: { needs: 'It needs a plan first' },
  plan: { column: 'build', needs: 'It has to be built first' },
  build: { column: 'review', needs: 'It has to be reviewed first' },
};

const TASK_NEEDS: Partial<Record<ColumnId, string>> = {
  plan: 'Its epic already has the plan',
  review: 'It has to be built first',
  done: 'It has to be built first',
};

/** What the ticket would skip on its way to `column`. */
function skippedOf(from: ColumnId, column: ColumnId): string | undefined {
  const next = NEXT[from];

  return next?.column === column ? undefined : next?.needs;
}

/** It waits for a person to choose between its tasks and one build. */
const choosesTasks = (t: Movable): boolean => waitsForPlanApproval(t) && hasTasks(t);

/** Why the ticket stays in its column for now. */
function waitOf(t: Movable, from: ColumnId): string {
  if (t.gate?.kind === 'budget') return 'It reached its spending limit, so decide that first';
  if (choosesTasks(t)) return 'Its plan has tasks. Open it to choose how to build it';
  if (t.status === 'waiting') return 'It waits for a person who can approve it';
  if (isWaitingForChecks(t)) return 'Forge moves it when its checks finish';

  return NOT_YET[from] ?? 'Forge moves it by itself';
}

/** Why forge has no action that takes the ticket to `column`. */
function refusalOf(t: Movable, column: ColumnId): string {
  const from: ColumnId = columnOf(t);
  if (placeOf(column) < placeOf(from)) return 'Tickets don’t go back';
  if (t.status === 'done' || isClosed(t)) return 'This ticket is finished';
  if (isStopped(t)) return 'It stopped. Open it to try again';

  const needs: string | undefined = isBacklog(t) && isTask(t) ? TASK_NEEDS[column] : undefined;
  const refusal: string = needs ?? skippedOf(from, column) ?? waitOf(t, from);

  return refusal;
}

/** What a drop on `column` does, or why it is refused; nothing for the ticket's own column. */
export function dropHint(t: Movable, column: ColumnId): string | undefined {
  if (column === columnOf(t)) return undefined;
  const does: string | undefined = isBacklog(t) ? START_DOES : DROP_DOES[column];
  const hint: string | undefined = dropsOn(t, column) ? does : refusalOf(t, column);

  return hint;
}

/** What a drop on `column` did, or why it did not, for who cannot see the card land. */
export function dropSaid(t: Movable, column: ColumnId): string | undefined {
  const did: string | undefined = isBacklog(t) ? STARTED : DROPPED[column];
  const said: string | undefined = dropsOn(t, column) ? did : dropHint(t, column);

  return said;
}

/** Whether dropping the ticket on `column` makes its move. */
export const dropsOn = (t: Movable, column: ColumnId): boolean => column === moveOf(t)?.to;

/** A ticket as someone who may not decide gates can act on it: it waits, but not for them. */
export const withoutGate = <T extends Pick<TicketSummary, 'gate'>>(t: T): T & Withheld => ({
  ...t,
  gate: undefined,
  isGateWithheld: !!t.gate,
});

/** Whether a ticket may be dropped in a column: its own, or one its move takes. */
export const canHold = (t: Movable, column: ColumnId): boolean =>
  column === columnOf(t) || dropsOn(t, column);

/** Whether the gate the ticket waits at is its plan's. */
export const waitsForPlanApproval = ({ gate }: Pick<TicketSummary, 'gate'>): boolean =>
  gate?.kind === 'plan_approval';

/** Whether a move of the ticket would approve its plan. */
export const approvesPlan = (
  ticket: Pick<TicketSummary, 'gate'>,
  { action }: Pick<Move, 'action'>,
): boolean => action.kind === 'approve' && waitsForPlanApproval(ticket);

type Outcome = Pick<Ticket, 'key' | 'station' | 'status' | 'pull_requests'>;

/** Forge is at work on the ticket: at review, that is the merge after an approve. */
const isInProgress = (t: Pick<Ticket, 'status'>): boolean => t.status === 'in_progress';

/** Why forge could not merge the ticket's pull requests; undefined when no merge failed. */
export const mergeErrorOf = ({
  pull_requests,
}: Pick<TicketSummary, 'pull_requests'>): string | undefined =>
  pull_requests?.find((pr) => pr.merge_error)?.merge_error;

/**
 * What to say after a move forge accepted, read from the ticket as it is now. An approved review
 * answers 200 even when the merge then fails or is still running, so "moved" is said only when
 * the ticket got there, and "merging" only while forge is at work on it.
 */
export function moveOutcome(t: Outcome, to: ColumnId): string {
  const arrived: boolean = columnOf(t) === to;
  const merging: boolean = isDoneColumn(to) && isInProgress(t);
  const mergeError: string | undefined = mergeErrorOf(t);
  if (arrived) return `${t.key} moved to ${columnName(to)}.`;
  if (mergeError) return `${t.key} was approved, but its merge failed: ${mergeError}`;
  if (merging) return `${t.key} is approved. Forge is still merging it.`;
  return `${t.key} did not move to ${columnName(to)}; it is ${t.status} at ${t.station}.`;
}

export const isSamePull = (a: PullRequestKey, b: PullRequestKey): boolean =>
  a.number === b.number && a.repository.toLowerCase() === b.repository.toLowerCase();

export const pullName = ({ repository, number }: PullRequestKey): string =>
  `${repository}#${number}`;

type Reviewed = Pick<TicketSummary, 'gate' | 'pull_requests'> &
  Pick<Partial<Ticket>, 'gates' | 'runs'>;

const isDecidedReview = ({ kind, status }: Gate): boolean =>
  kind === 'code_review' && status !== 'open';

const isApproved = ({ status }: Gate): boolean => status === 'approved';

/**
 * The pull requests the last merge was for; undefined for all of them. As in forge, a merge after
 * a newer run does not come from that approval, and takes them all. On the board the gates may be
 * read before the open gate was, and then do not tell what the last merge was for.
 */
function lastChosen({ gate, gates = [], runs = [] }: Reviewed): PullRequestKey[] | undefined {
  const isCurrent: boolean = gates.some(({ id }) => id === gate?.id);
  const last: Gate | undefined = gates.findLast(isDecidedReview);
  if (!isCurrent || !last?.decided || !isApproved(last)) return undefined;
  const decided: number = Date.parse(last.decided);
  const hasRunSince: boolean = runs.some(({ created }) => Date.parse(created) >= decided);
  const chosen: PullRequestKey[] | undefined = hasRunSince ? undefined : last.pull_requests;

  return chosen;
}

/**
 * Why the last merge failed; undefined when it did not. An older error of a pull request that
 * merge was not for does not count.
 */
export function lastMergeErrorOf(t: Reviewed): string | undefined {
  const chosen: PullRequestKey[] | undefined = lastChosen(t);
  const tried: PullRequest[] | undefined = t.pull_requests?.filter(
    (pull) => !chosen || chosen.some((key) => isSamePull(key, pull)),
  );

  const mergeError: string | undefined = mergeErrorOf({ pull_requests: tried });

  return mergeError;
}

const isAllMerged = (pulls: PullRequest[]): boolean =>
  pulls.length > 0 && pulls.every(({ merged }) => merged);

/**
 * What to say after an approval of only some pull requests. It looks at those alone, as an old
 * merge error of one nobody chose says nothing about this approval.
 */
export function partialOutcome(t: Outcome, chosen: PullRequestKey[]): string {
  const pulls: PullRequest[] = t.pull_requests ?? [];
  const isChosen = (pull: PullRequest): boolean => chosen.some((key) => isSamePull(key, pull));
  const approved: PullRequest[] = pulls.filter(isChosen);
  const rest: PullRequest[] = pulls.filter((pull) => !isChosen(pull) && !pull.merged);
  const isMerged: boolean = isAllMerged(approved);
  const total: number = approved.length + rest.length;

  if (isMerged && rest.length)
    return `${t.key}: ${approved.length} of ${total} merged. It waits for a decision on the rest.`;

  const outcome: string = moveOutcome({ ...t, pull_requests: approved }, 'done');

  return outcome;
}

const PLAIN: [string, string][] = [
  ['it cannot take created', 'it has already been started'],
  ['it cannot take cancelled', 'it cannot be cancelled'],
  ['has no parts', 'has no tasks'],
  ['in_progress', 'in progress'],
  ['rolled_back', 'rolled back'],
];

/** Forge's reason for refusing, with the ticket's key for its id and forge's inputs in plain words. */
export function plainReason(message: string, t: Pick<TicketSummary, 'id' | 'key'>): string {
  const named: string = message.replace(`Ticket '${t.id}'`, t.key);
  const plain: string = PLAIN.reduce((text, [from, to]) => text.replace(from, to), named);

  return plain;
}

export type ColumnMap = Record<ColumnId, string[]>;

type Ranked = Pick<TicketSummary, 'id' | 'station' | 'status' | 'rank'>;

const byRankThenId = (a: Ranked, b: Ranked): number =>
  a.rank - b.rank || (a.id < b.id ? -1 : Number(a.id > b.id));

/** Ticket ids per column, top to bottom: lowest rank first, ties by id, as forge sorts them. */
export function toColumns(tickets: Ranked[]): ColumnMap {
  const sorted: Ranked[] = [...tickets].sort(byRankThenId);
  const idsIn = (column: ColumnId): string[] =>
    sorted.filter((t) => columnOf(t) === column).map((t) => t.id);

  const map: ColumnMap = {
    backlog: idsIn('backlog'),
    plan: idsIn('plan'),
    build: idsIn('build'),
    review: idsIn('review'),
    done: idsIn('done'),
  };

  return map;
}

export const columnIn = (map: ColumnMap, id: string): ColumnId | undefined =>
  COLUMNS.find((c) => map[c.id].includes(id))?.id;

/** The column a drag is over: `overId` is a column's id or the id of a card in one. */
export const columnAt = (map: ColumnMap, overId: string): ColumnId | undefined =>
  isColumnId(overId) ? overId : columnIn(map, overId);

/** Move a ticket to `index` of `to`, counting positions without the ticket itself. */
export function moveInColumns(map: ColumnMap, id: string, to: ColumnId, index: number): ColumnMap {
  const without = (column: ColumnId): string[] => map[column].filter((x) => x !== id);
  const target: string[] = without(to);
  const at: number = Math.max(0, Math.min(index, target.length));
  const next: ColumnMap = {
    backlog: without('backlog'),
    plan: without('plan'),
    build: without('build'),
    review: without('review'),
    done: without('done'),
    [to]: [...target.slice(0, at), id, ...target.slice(at)],
  };

  return next;
}

const RANK_STEP: number = 1;

// NOTE: midpoints lose precision after ~50 drops in one gap, and equal ranks order by id; rebalance in forge if it shows.
/**
 * A rank that sorts between two neighbours: their midpoint, one above the first at the top, one
 * below the last at the bottom. Undefined in an empty column, where any rank will do.
 */
export function rankBetween(above?: number, below?: number): number | undefined {
  if (above !== undefined && below !== undefined) {
    const midpoint: number = (above + below) / 2;

    return midpoint;
  }

  // NOTE: one end is open, so step past the neighbour that is there; with neither, any rank will do.
  const top: number | undefined = below === undefined ? undefined : below - RANK_STEP;
  const bottom: number | undefined = above === undefined ? undefined : above + RANK_STEP;

  return top ?? bottom;
}

export interface Drop {
  action: TicketAction;
  /** What the ticket looks like if forge accepts, shown until forge answers. */
  patch: Partial<TicketSummary>;
  /** The column a move leads to; left out for a reorder. */
  to?: ColumnId;
}

const STATION_OF: Record<ColumnId, Station> = {
  backlog: 'intake',
  plan: 'plan',
  build: 'build',
  review: 'review',
  done: 'deploy',
};

const STATUS_OF: Record<ColumnId, TicketStatus> = {
  backlog: 'ready',
  plan: 'in_progress',
  build: 'in_progress',
  review: 'in_progress',
  done: 'done',
};

/** The ticket after its move, as forge will most likely answer. */
function movedPatch(to: ColumnId, rank: number): Partial<TicketSummary> {
  const patch: Partial<TicketSummary> = {
    station: STATION_OF[to],
    status: STATUS_OF[to],
    gate: undefined,
    rank,
  };

  return patch;
}

/** A new rank inside the ticket's own column, or nothing when it landed where it was. */
function reorderOf(was: string[], ids: string[], id: string, rank?: number): Drop | undefined {
  const i: number = ids.indexOf(id);
  const j: number = was.indexOf(id);
  const samePlace: boolean = was[j - 1] === ids[i - 1] && was[j + 1] === ids[i + 1];
  if (samePlace || rank === undefined) return undefined;
  const reorder: Drop = { action: { kind: 'update', body: { rank } }, patch: { rank } };

  return reorder;
}

type Update = Extract<TicketAction, { kind: 'update' }>;

const isUpdate = (action: TicketAction): action is Update => action.kind === 'update';

/** The same start, for a person who was told what it waits for. */
export function startedAnyway(action: TicketAction): TicketAction {
  if (!isUpdate(action)) return action;
  const started: TicketAction = { kind: 'update', body: { ...action.body, start_anyway: true } };

  return started;
}

/** The move with the rank it was dropped at. Only a start can carry one; a gate decision cannot. */
function placedAction(action: TicketAction, rank?: number): TicketAction | undefined {
  if (!isUpdate(action) || rank === undefined) return undefined;
  const placed: TicketAction = { kind: 'update', body: { ...action.body, rank } };

  return placed;
}

/** The ticket's move to `column`, or nothing when forge has no action that leads there. */
function moveDropOf(
  t: TicketSummary,
  column: ColumnId,
  now: number,
  rank?: number,
): Drop | undefined {
  const move: Move | undefined = moveOf(t);
  if (!move || !dropsOn(t, column)) return undefined;
  const placed: TicketAction | undefined = placedAction(move.action, rank);
  // NOTE: without a rank of its own, forge puts a ticket that changes station on top (-now).
  const landed: number = placed && rank !== undefined ? rank : -now;
  const patch: Partial<TicketSummary> = movedPatch(move.to, landed);
  const drop: Drop = { action: placed ?? move.action, patch, to: move.to };

  return drop;
}

/**
 * What to ask forge after a ticket was dragged from its place in `before` to its place in
 * `after`: a new rank inside its column, or its move to the next one. Undefined when it landed
 * where it was, or where forge has no action for it.
 */
export function dropOf(
  tickets: TicketSummary[],
  before: ColumnMap,
  after: ColumnMap,
  id: string,
  now: number = Date.now(),
): Drop | undefined {
  const byId: Map<string, TicketSummary> = new Map(tickets.map((t) => [t.id, t]));
  const ticket: TicketSummary | undefined = byId.get(id);
  const column: ColumnId | undefined = columnIn(after, id);
  if (!ticket || !column) return undefined;
  const ids: string[] = after[column];
  const i: number = ids.indexOf(id);
  const above: number | undefined = byId.get(ids[i - 1] ?? '')?.rank;
  const below: number | undefined = byId.get(ids[i + 1] ?? '')?.rank;
  const rank: number | undefined = rankBetween(above, below);
  const stayed: boolean = column === columnIn(before, id);
  const drop: Drop | undefined = stayed
    ? reorderOf(before[column], ids, id, rank)
    : moveDropOf(ticket, column, now, rank);

  return drop;
}

/** Forge takes no edit and no cancel on a done or cancelled ticket; only its rank can change. */
export const isSettled = (t: Pick<TicketSummary, 'status'>): boolean =>
  t.status === 'done' || t.status === 'cancelled';

export const PRIORITY_LEVEL: Record<Priority, number> = { critical: 3, high: 3, medium: 2, low: 1 };

/** All tickets, those forge or a person is on now, those waiting for a person, or created by you. */
export const SCOPES = ['all', 'active', 'waiting', 'mine'] as const;
export type Scope = (typeof SCOPES)[number];
const isScope = (value: string | null): value is Scope => SCOPES.some((s) => s === value);

/** What a filter can narrow. Values of one facet add up; different facets narrow each other. */
export const FACETS = ['epic', 'user', 'tag', 'priority', 'risk', 'org'] as const;
export type Facet = (typeof FACETS)[number];

export const isEpicFacet = (facet: Facet): boolean => facet === 'epic';

/** What the filter menu offers. Epics have a list of their own, above the board. */
export const MENU_FACETS: readonly Facet[] = FACETS.filter((facet) => !isEpicFacet(facet));

export interface TicketFilter extends Record<Facet, string[]> {
  q: string;
  scope: Scope;
  /** Whether cancelled and rolled back tickets show. */
  closed: boolean;
}

/** The epic a ticket belongs to: its parent, or itself. */
function epicKeysOf(t: TicketSummary): string[] {
  if (t.parent) return [t.parent.key];

  const keys: string[] = isEpic(t) ? [t.key] : [];

  return keys;
}

/** A ticket's values of each facet. Forge counts a ticket without a risk as the highest level. */
export const FACET_VALUES: Record<Facet, (t: TicketSummary) => string[]> = {
  epic: epicKeysOf,
  user: (t) => [t.user_id],
  tag: (t) => t.tags,
  priority: (t) => (t.priority ? [t.priority] : []),
  risk: (t) => [t.risk?.level ?? 'R3'],
  // NOTE: a forge that works with one organization names none, and then there is nothing to pick.
  org: (t) => (t.organization ? [t.organization] : []),
};

/** The board's filter as the URL has it, so a filtered board can be shared and survives Back. */
export function readFilter(params: URLSearchParams): TicketFilter {
  const scope: string | null = params.get('scope');
  const filter: TicketFilter = {
    q: params.get('q') ?? '',
    scope: isScope(scope) ? scope : 'all',
    closed: params.has('closed'),
    epic: params.getAll('epic'),
    user: params.getAll('user'),
    tag: params.getAll('tag'),
    priority: params.getAll('priority'),
    risk: params.getAll('risk'),
    org: params.getAll('org'),
  };

  return filter;
}

/** `params` with `filter` written in; what shows everything is left out, and the rest is kept. */
export function writeFilter(params: URLSearchParams, filter: TicketFilter): URLSearchParams {
  const next: URLSearchParams = new URLSearchParams(params);
  for (const key of ['q', 'scope', 'closed', ...FACETS]) next.delete(key);
  if (filter.q) next.set('q', filter.q);
  if (filter.scope !== 'all') next.set('scope', filter.scope);
  if (filter.closed) next.set('closed', '1');
  for (const facet of FACETS) for (const value of filter[facet]) next.append(facet, value);

  return next;
}

export const NO_FILTER: TicketFilter = readFilter(new URLSearchParams());

/** `filter` with `value` of `facet` picked, or let go when it was. */
export function toggleFacet(filter: TicketFilter, facet: Facet, value: string): TicketFilter {
  const was: string[] = filter[facet];
  const values: string[] = was.includes(value) ? was.filter((v) => v !== value) : [...was, value];

  return { ...filter, [facet]: values };
}

/** Whether that epic is the only one picked. */
export const isOnlyEpic = ({ epic }: Pick<TicketFilter, 'epic'>, key: string): boolean =>
  epic.length === 1 && epic.includes(key);

/** `filter` with that epic alone, or with every epic again when it was. */
export const pickEpic = (filter: TicketFilter, key: string): TicketFilter => ({
  ...filter,
  epic: isOnlyEpic(filter, key) ? [] : [key],
});

/** Whether forge or a person is on the ticket right now. */
export const isActive = (t: Pick<TicketSummary, 'status'>): boolean =>
  t.status === 'in_progress' || t.status === 'waiting';

export function inScope(t: TicketSummary, scope: Scope, me: string): boolean {
  if (scope === 'active') return isActive(t);
  if (scope === 'waiting') return isWaiting(t);
  if (scope === 'mine') return t.user_id === me;
  return true;
}

/** How many values the filter menu's facets hold: search, scope, closed and epics left out. */
export const filterCount = (f: TicketFilter): number =>
  MENU_FACETS.reduce((n, facet) => n + f[facet].length, 0);

export const wordsOf = (q: string): string[] => q.toLowerCase().split(/\s+/).filter(Boolean);

/** Whether the name, or a word of it, starts with `word`: "co" finds Maya Cohen, "ohen" does not. */
const nameHas = (name: string, word: string): boolean =>
  [...name.toLowerCase().split(/\s+/), ...name.toLowerCase().split(/[\s@.]+/)].some((part) =>
    part.startsWith(word),
  );

/**
 * What holds every one of the words: the ticket's own text with its epic's key, or that and who
 * created it. The search
 * and the board both ask here, so what one counts the other shows.
 */
export function foundBy(
  t: TicketSummary,
  words: string[],
  nameOf: (email: string) => string = String,
): 'text' | 'creator' | undefined {
  const texts: string[] = [t.key, t.title, t.description, ...t.tags, t.parent?.key ?? ''];
  const text: string = texts.join('\n').toLowerCase();
  const left: string[] = words.filter((word) => !text.includes(word));
  if (!left.length) return 'text';
  const creator: string = `${nameOf(t.user_id)} ${t.user_id}`;

  return left.every((word) => nameHas(creator, word)) ? 'creator' : undefined;
}

/** `nameOf` finds a ticket by what its creator is called too, not only by their email. */
export function matchesFilter(
  t: TicketSummary,
  f: Partial<TicketFilter>,
  nameOf: (email: string) => string = String,
) {
  const matchesFacet = (facet: Facet): boolean =>
    !f[facet]?.length || FACET_VALUES[facet](t).some((value) => f[facet]!.includes(value));
  if (!FACETS.every(matchesFacet)) return false;

  return !!foundBy(t, wordsOf(f.q ?? ''), nameOf);
}

/** The values of a field across tickets, most used first. */
export function countBy(tickets: TicketSummary[], pick: (t: TicketSummary) => string[]) {
  const counts = new Map<string, number>();
  for (const t of tickets) for (const v of pick(t)) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
