import type { LinkedTicket, TicketSummary } from '../api/types';
import { isDone, isOver, unfinishedWaits, wordsOf } from './board';

/** The most tickets forge lets one wait for. */
export const WAITS_MAX: number = 20;
const FOUND_MAX: number = 8;

export const keysOf = (tickets: LinkedTicket[]): string[] => tickets.map((t) => t.key);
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
  // NOTE: one that is done or cancelled waits for nothing any more.
  const waiters: LinkedTicket[] = (t.waited_for_by ?? []).filter((by) => !isOver(by));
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

/** Lower is higher in the list. */
function placeOf(t: TicketSummary, q: string): number {
  if (isNamed(t, q)) return 0;
  const place: number = isOver(t) ? 2 : 1;

  return place;
}

/** The tickets with every word of `q` in their key or title, but those whose id is in `leftOut`. */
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
