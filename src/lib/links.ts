import { isDone, isOver, unfinishedWaits, waitsForPlanApproval, wordsOf } from './board';
import type { LinkedTicket, TicketSummary } from '../api/types';
import { FOUND_MAX, FOUND_PLACE } from './constants';

export const keysOf = (tickets: LinkedTicket[]): string[] => tickets.map((t) => t.key);

/** What the board's URL says to open what the ticket's gate asks about: its plan, or its decision. */
export function askOf(ticket: Pick<TicketSummary, 'id' | 'gate'>): Record<string, string> {
  const { id, gate } = ticket;
  if (!gate) return { ticket: id };
  const over: Record<string, string> = waitsForPlanApproval(ticket)
    ? { plan: '1' }
    : { gate: gate.id };

  return { ticket: id, ...over };
}

export const isSingle = (keys: string[]): boolean => keys.length === 1;

type Waiting = Pick<TicketSummary, 'status' | 'waits_for'>;
type WaitedFor = Pick<TicketSummary, 'status' | 'waited_for_by'>;

export function waitsText(t: Waiting): string | undefined {
  const unfinished: LinkedTicket[] = unfinishedWaits(t);
  if (isOver(t) || !unfinished.length) return undefined;
  const text: string = `Waits for ${keysOf(unfinished).join(', ')}`;

  return text;
}

export function waitedText(t: WaitedFor): string | undefined {
  const { waited_for_by = [] } = t;
  // NOTE: one that is done or cancelled waits for nothing any more.
  const waiters: LinkedTicket[] = waited_for_by.filter((by) => !isOver(by));
  const keys: string[] = keysOf(waiters);
  if (isDone(t) || !keys.length) return undefined;
  const text: string = `${keys.join(', ')} ${isSingle(keys) ? 'waits' : 'wait'} for it`;

  return text;
}

type Named = Pick<TicketSummary, 'key' | 'title'>;

const isNamed = ({ key }: Named, q: string): boolean => key.toLowerCase() === q;

const holdsAll = ({ key, title }: Named, words: string[]): boolean => {
  const text: string = `${key} ${title}`.toLowerCase();
  const holds: boolean = words.every((word) => text.includes(word));

  return holds;
};

function placeOf(t: TicketSummary, q: string): number {
  if (isNamed(t, q)) return FOUND_PLACE.named;
  const place: number = isOver(t) ? FOUND_PLACE.over : FOUND_PLACE.open;

  return place;
}

export function findToLink(
  tickets: TicketSummary[],
  q: string,
  leftOut: string[],
): TicketSummary[] {
  const words: string[] = wordsOf(q);
  const key: string = q.trim().toLowerCase();
  const found: TicketSummary[] = tickets
    .filter((t) => !leftOut.includes(t.id) && holdsAll(t, words))
    .toSorted((a, b) => placeOf(a, key) - placeOf(b, key))
    .slice(0, FOUND_MAX);

  return found;
}
