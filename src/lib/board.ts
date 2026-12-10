import type { Priority, TicketSummary } from '../api/types';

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

/** The board column a ticket sits in. Forge moves it; nobody drags it. */
export const columnOf = (t: Pick<TicketSummary, 'station' | 'status'>): ColumnId =>
  // A finished ticket is Done wherever forge left its station.
  t.status === 'done' ? 'done' : STATION_COLUMN[t.station];

/** Cancelled, failed and rolled back: out of the factory without shipping. */
export const isClosed = (t: Pick<TicketSummary, 'status'>) =>
  t.status === 'cancelled' || t.status === 'failed' || t.status === 'rolled_back';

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
