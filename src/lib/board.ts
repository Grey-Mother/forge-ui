import type { GateKind, Priority, Station, TicketStatus } from '../api/types';
import type { TicketSummary, UpdateTicket } from '../api/types';

export const COLUMNS = [
  { id: 'backlog', name: 'Backlog', color: 'var(--color-soft)' },
  { id: 'plan', name: 'Plan', color: 'var(--color-plan)' },
  { id: 'build', name: 'Build', color: 'var(--color-ink)' },
  { id: 'review', name: 'Review', color: 'var(--color-human)' },
  { id: 'done', name: 'Done', color: 'var(--color-ok)' },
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

/** Cancelled, failed and rolled back: out of the factory without shipping. */
export const isClosed = (t: Pick<TicketSummary, 'status'>) =>
  t.status === 'cancelled' || t.status === 'failed' || t.status === 'rolled_back';

export const columnName = (id: ColumnId): string => COLUMNS.find((c) => c.id === id)!.name;

export const isColumnId = (id: string): id is ColumnId => COLUMNS.some((c) => c.id === id);

// ---- moving a ticket: only what forge can really do ----

/** One request to forge that changes a ticket. */
export type TicketAction =
  { kind: 'update'; body: UpdateTicket } | { kind: 'approve'; gateId: string };

export interface Move {
  to: ColumnId;
  action: TicketAction;
  /** What the move does, to finish "Drop it on Plan to …". */
  does: string;
}

type Movable = Pick<TicketSummary, 'station' | 'status' | 'gate' | 'risk'>;

const isBacklog = (t: Movable): boolean => t.station === 'intake' && t.status === 'ready';

const isR0 = (t: Movable): boolean => t.risk?.level === 'R0';

const waitsAt = (t: Movable, station: Station, kind: GateKind): boolean =>
  t.station === station && t.status === 'waiting' && t.gate?.kind === kind;

/**
 * The one column a person can move the ticket to, and the forge action behind it. Every other
 * move has no action in forge, so the board offers no drop target for it.
 */
export function moveOf(t: Movable): Move | undefined {
  if (isBacklog(t)) {
    // NOTE: forge sends an R0 ticket straight to build, with no plan.
    const to: ColumnId = isR0(t) ? 'build' : 'plan';
    const start: Move = {
      to,
      action: { kind: 'update', body: { status: 'in_progress' } },
      does: 'start it',
    };
    return start;
  }
  if (waitsAt(t, 'plan', 'plan_approval')) {
    const approvePlan: Move = {
      to: 'build',
      action: { kind: 'approve', gateId: t.gate!.id },
      does: 'approve its plan',
    };
    return approvePlan;
  }
  if (waitsAt(t, 'review', 'code_review')) {
    const approveReview: Move = {
      to: 'done',
      action: { kind: 'approve', gateId: t.gate!.id },
      does: 'approve its review, which merges it',
    };
    return approveReview;
  }
  return undefined;
}

const NO_MOVE: Record<TicketStatus, string> = {
  ready: 'forge has not started it',
  in_progress: 'forge moves it on when its agent finishes',
  waiting: 'it waits for a person, with no open gate to approve',
  done: 'it is done',
  cancelled: 'it was cancelled',
  failed: 'it failed',
  rolled_back: 'it was rolled back',
};

/** Where a ticket can go, in a sentence: shown when a drag starts and on a refused drop. */
export function moveHint(t: Movable & Pick<TicketSummary, 'key'>): string {
  const move: Move | undefined = moveOf(t);
  const hint: string = move
    ? `Drop ${t.key} on ${columnName(move.to)} to ${move.does}, or reorder it in its column.`
    : `${t.key} can only be reordered in its column: ${NO_MOVE[t.status]}.`;
  return hint;
}

/** Whether a ticket may be dropped in a column: its own, or the one its move leads to. */
export const canHold = (t: Movable, column: ColumnId): boolean =>
  column === columnOf(t) || column === moveOf(t)?.to;

const PLAIN: [string, string][] = [
  ['it cannot take created', 'it has already been started'],
  ['it cannot take cancelled', 'it cannot be cancelled'],
  ['in_progress', 'in progress'],
  ['rolled_back', 'rolled back'],
];

/** Forge's reason for refusing, with the ticket's key for its id and forge's inputs in plain words. */
export function plainReason(message: string, t: Pick<TicketSummary, 'id' | 'key'>): string {
  const named: string = message.replace(`Ticket '${t.id}'`, t.key);
  const plain: string = PLAIN.reduce((text, [from, to]) => text.replace(from, to), named);
  return plain;
}

// ---- order inside a column ----

export type ColumnMap = Record<ColumnId, string[]>;

type Ranked = Pick<TicketSummary, 'id' | 'station' | 'status' | 'rank'>;

/** Ticket ids per column, top to bottom: lowest rank first, ties by id, as forge sorts them. */
export function toColumns(tickets: Ranked[]): ColumnMap {
  const map: ColumnMap = { backlog: [], plan: [], build: [], review: [], done: [] };
  const sorted: Ranked[] = [...tickets].sort(
    (a, b) => a.rank - b.rank || (a.id < b.id ? -1 : Number(a.id > b.id)),
  );
  for (const t of sorted) map[columnOf(t)].push(t.id);
  return map;
}

export const columnIn = (map: ColumnMap, id: string): ColumnId | undefined =>
  COLUMNS.find((c) => map[c.id].includes(id))?.id;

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

const RANK_STEP = 1;

/**
 * A rank that sorts between two neighbours: their midpoint, one above the first at the top, one
 * below the last at the bottom. Undefined in an empty column, where any rank will do.
 */
// ponytail: midpoints run out of precision after ~50 drops between the same two tickets, and a
// drop between two equal ranks lands by id; rebalance the column in forge if it ever shows.
export function rankBetween(above?: number, below?: number): number | undefined {
  if (above !== undefined && below !== undefined) return (above + below) / 2;
  if (below !== undefined) return below - RANK_STEP;
  if (above !== undefined) return above + RANK_STEP;
  return undefined;
}

export interface Drop {
  action: TicketAction;
  /** What the ticket looks like if forge accepts, shown until forge answers. */
  patch: Partial<TicketSummary>;
}

const isDoneColumn = (column: ColumnId): boolean => column === 'done';

const isBuildColumn = (column: ColumnId): boolean => column === 'build';

/** The ticket after its move, as forge will most likely answer. */
function movedPatch(move: Move, rank: number): Partial<TicketSummary> {
  if (isDoneColumn(move.to)) return { station: 'deploy', status: 'done', gate: undefined, rank };
  const station: Station = isBuildColumn(move.to) ? 'build' : 'plan';
  return { station, status: 'in_progress', gate: undefined, rank };
}

const isUpdate = (action: TicketAction): action is Extract<TicketAction, { kind: 'update' }> =>
  action.kind === 'update';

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
  const ticket: TicketSummary | undefined = tickets.find((t) => t.id === id);
  const column: ColumnId | undefined = columnIn(after, id);
  if (!ticket || !column) return undefined;
  const ids: string[] = after[column];
  const i: number = ids.indexOf(id);
  const rankOf = (x?: string): number | undefined => tickets.find((t) => t.id === x)?.rank;
  const rank: number | undefined = rankBetween(rankOf(ids[i - 1]), rankOf(ids[i + 1]));

  if (column === columnIn(before, id)) {
    const was: string[] = before[column];
    const j: number = was.indexOf(id);
    const samePlace: boolean = was[j - 1] === ids[i - 1] && was[j + 1] === ids[i + 1];
    if (samePlace || rank === undefined) return undefined;
    const reorder: Drop = { action: { kind: 'update', body: { rank } }, patch: { rank } };
    return reorder;
  }

  const move: Move | undefined = moveOf(ticket);
  if (move?.to !== column) return undefined;
  // NOTE: a start can carry the rank it was dropped at; a gate decision cannot, and forge puts
  // a ticket that changes station on top (rank = -now).
  const placed: boolean = isUpdate(move.action) && rank !== undefined;
  const action: TicketAction =
    isUpdate(move.action) && placed
      ? { kind: 'update', body: { ...move.action.body, rank } }
      : move.action;
  const patch: Partial<TicketSummary> = movedPatch(move, placed ? rank! : -now);
  const drop: Drop = { action, patch };
  return drop;
}

/** Forge takes no edit and no cancel on a done or cancelled ticket; only its rank can change. */
export const isSettled = (t: Pick<TicketSummary, 'status'>): boolean =>
  t.status === 'done' || t.status === 'cancelled';

export const PRIORITY_LEVEL: Record<Priority, number> = { critical: 3, high: 3, medium: 2, low: 1 };

export interface TicketFilter {
  user?: string;
  tag?: string;
  q?: string;
}

export function matchesFilter(t: TicketSummary, f: TicketFilter) {
  if (f.user && t.user_id !== f.user) return false;
  if (f.tag && !t.tags.includes(f.tag)) return false;
  const q = f.q?.trim().toLowerCase();
  if (!q) return true;
  return [t.key, t.title, t.description, t.user_id, ...t.tags].some((s) =>
    s.toLowerCase().includes(q),
  );
}

/** The values of a field across tickets, most used first. */
export function countBy(tickets: TicketSummary[], pick: (t: TicketSummary) => string[]) {
  const counts = new Map<string, number>();
  for (const t of tickets) for (const v of pick(t)) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
