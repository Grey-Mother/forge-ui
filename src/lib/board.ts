import type { ColumnId, PlanComment, Priority, StoredTicket, Ticket } from '../api/types';
import { COLUMN_IDS } from '../api/types';

export const COLUMNS: { id: ColumnId; name: string; color: string }[] = [
  { id: 'ready', name: 'Backlog', color: 'var(--color-soft)' },
  { id: 'plan', name: 'Plan', color: 'var(--color-plan)' },
  { id: 'doing', name: 'Build', color: 'var(--color-ink)' },
  { id: 'review', name: 'Review', color: 'var(--color-human)' },
  { id: 'done', name: 'Done', color: 'var(--color-ok)' },
];
export const columnName = (id: ColumnId) => COLUMNS.find((c) => c.id === id)!.name;

export const BASE_PARTS: Record<string, string> = {
  'Forge Controller': '#5b8def',
  'Pod Agent': '#3fb58f',
  'Forge Backend': '#d08748',
  UI: '#d9619a',
};
export const PART_PALETTE = [
  '#2aa198',
  '#d0683e',
  '#7c7cf0',
  '#c456cf',
  '#84b53a',
  '#e25577',
  '#3a9bd6',
  '#c2a03a',
];

export const PRIORITY_LEVEL: Record<Priority, number> = { high: 3, medium: 2, low: 1 };

/** GM-012 for num 12. Older tickets may have no number. */
export const ticketKey = (t: { num?: number }) =>
  Number.isInteger(t.num) && t.num! > 0 ? `GM-${String(t.num).padStart(3, '0')}` : '';

export const httpsUrl = (u: unknown) =>
  typeof u === 'string' && /^https:\/\/\S+$/.test(u) ? u : '';
export const prNumber = (pr?: string) => pr?.match(/\/pull\/(\d+)/)?.[1];
export const refsOf = (t: { refs?: string[] }) =>
  Array.isArray(t.refs) ? t.refs.filter(httpsUrl) : [];

export function urlPath(u: string) {
  try {
    const x = new URL(u);
    return decodeURIComponent(x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, ''));
  } catch {
    return u;
  }
}

export function refLabel(u: string) {
  let host: string;
  try {
    host = new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return 'Link';
  }
  if (/(^|\.)claude\.ai$/.test(host)) return 'Design';
  if (/(^|\.)figma\.com$/.test(host)) return 'Figma';
  if (/(^|\.)github\.com$/.test(host)) return 'GitHub';
  return host.split('.').slice(-2, -1)[0] || host;
}

// ---- columns and ordering ----

export type ColumnMap = Record<ColumnId, string[]>;

/** Ticket ids per column, top to bottom. */
export function toColumns(tickets: Pick<StoredTicket, 'id' | 'col' | 'order'>[]): ColumnMap {
  const map = Object.fromEntries(COLUMN_IDS.map((c) => [c, [] as string[]])) as ColumnMap;
  for (const t of [...tickets].sort((a, b) => a.order - b.order)) map[t.col].push(t.id);
  return map;
}

export const columnOf = (map: ColumnMap, id: string) => COLUMN_IDS.find((c) => map[c].includes(id));

/** Move a ticket to `index` of `to`, counting positions without the ticket itself. */
export function moveInColumns(map: ColumnMap, id: string, to: ColumnId, index: number): ColumnMap {
  const next = Object.fromEntries(
    COLUMN_IDS.map((c) => [c, map[c].filter((x) => x !== id)]),
  ) as ColumnMap;
  next[to].splice(Math.max(0, Math.min(index, next[to].length)), 0, id);
  return next;
}

/** An order that sorts between two neighbours; either may be missing at the ends. */
export function orderBetween(before?: number, after?: number) {
  if (before !== undefined && after !== undefined) return (before + after) / 2;
  if (before !== undefined) return before + 1;
  if (after !== undefined) return after - 1;
  return 0;
}

export interface TicketPatch {
  id: string;
  patch: Pick<StoredTicket, 'col' | 'order'> & { claude?: false };
}

/**
 * The changes to save after a ticket was dragged from its place in `before` to its place in
 * `after`. Empty when it landed where it already was. Usually one change; when its new
 * neighbours share an order there is no number between them, so the column is renumbered.
 */
export function dropPatches(
  tickets: Pick<StoredTicket, 'id' | 'col' | 'order'>[],
  before: ColumnMap,
  after: ColumnMap,
  id: string,
): TicketPatch[] {
  const ticket = tickets.find((t) => t.id === id);
  const col = columnOf(after, id);
  if (!ticket || !col) return [];
  const ids = after[col];
  const i = ids.indexOf(id);
  const was = before[col];
  const j = was.indexOf(id);
  if (j >= 0 && was[j - 1] === ids[i - 1] && was[j + 1] === ids[i + 1]) return [];

  // A person moving it to another column ends Claude's turn.
  const moved = ticket.col !== col && { claude: false as const };
  const orderOf = (x?: string) => tickets.find((t) => t.id === x)?.order;
  const above = orderOf(ids[i - 1]);
  const below = orderOf(ids[i + 1]);
  if (above === undefined || below === undefined || above < below)
    return [{ id, patch: { col, order: orderBetween(above, below), ...moved } }];
  return ids
    .map((x, n) => ({ id: x, patch: { col, order: n, ...(x === id && moved) } }))
    .filter((p) => p.id === id || orderOf(p.id) !== p.patch.order);
}

/** The order that puts a ticket at the top of a column. */
export function topOrder(tickets: Pick<StoredTicket, 'col' | 'order'>[], col: ColumnId) {
  const orders = tickets.filter((t) => t.col === col).map((t) => t.order);
  return orders.length ? Math.min(...orders) - 1 : 0;
}

export const nextTicketNumber = (tickets: { num?: number }[]) =>
  Math.max(0, ...tickets.map((t) => (Number.isInteger(t.num) ? t.num! : 0))) + 1;

// ---- filters ----

export interface TicketFilter {
  who?: string;
  part?: string;
  q?: string;
}

export function matchesFilter(t: StoredTicket, f: TicketFilter) {
  if (f.who && t.who !== f.who) return false;
  if (f.part && t.part !== f.part) return false;
  const q = f.q?.trim().toLowerCase();
  if (!q) return true;
  return [ticketKey(t), t.title, t.desc, t.part, t.who].some((s) => s?.toLowerCase().includes(q));
}

// ---- plan state shown on a card ----

export type PlanChip =
  | { kind: 'planning' }
  | { kind: 'ready'; comments: number }
  | { kind: 'failed' }
  | { kind: 'queued' }
  | { kind: 'design-pending' }
  | { kind: 'plan'; comments: number };

export function planChip(t: Ticket, comments: PlanComment[]): PlanChip | null {
  const open = comments.filter((c) => c.ticket === t.id && !c.resolved).length;
  if (t.planState === 'running') return { kind: 'planning' };
  if (t.col === 'plan') {
    if (t.plan) return { kind: 'ready', comments: open };
    return t.planState === 'failed' ? { kind: 'failed' } : null;
  }
  if (t.col === 'doing' && t.approved && !t.claude && !httpsUrl(t.pr)) return { kind: 'queued' };
  if (t.designUpdate && !t.designApplied && (t.col === 'review' || t.col === 'done'))
    return { kind: 'design-pending' };
  return t.plan ? { kind: 'plan', comments: open } : null;
}

/** The plan-cost check's total, e.g. "$10-$20", read from the "Total: ≈ $X-$Y" line its prompt asks for. */
export function planCost(t: Pick<StoredTicket, 'planChecks'>) {
  const notes = t.planChecks?.find((c) => /cost/i.test(c.name))?.notes ?? '';
  return notes.match(/total[^$\n]*(\$\d(?:[\d,.]*\d)?k?(?:\s*[-–]\s*\$\d(?:[\d,.]*\d)?k?)?)/i)?.[1];
}
