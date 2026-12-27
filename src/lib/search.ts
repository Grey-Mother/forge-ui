import type { TicketSummary } from '../api/types';
import { isClosed, isStopped, isWaiting } from './board';

export const wordsOf = (q: string): string[] => q.toLowerCase().split(/\s+/).filter(Boolean);

/** Whether a word of the name starts with `word`: "co" finds Maya Cohen, "ohen" does not. */
const nameHas = (name: string, word: string): boolean =>
  name
    .toLowerCase()
    .split(/[\s@.]+/)
    .some((part) => part.startsWith(word));

export interface Hit {
  ticket: TicketSummary;
  /** Only the person who created it explains why it was found. */
  byCreator: boolean;
}

/** Lower is higher in the list. */
function placeOf(t: TicketSummary, q: string, words: string[]): number {
  if (t.key.toLowerCase() === q.trim().toLowerCase()) return 0;
  if (t.status === 'done' || isClosed(t)) return 5;
  if (isWaiting(t) && t.gate) return 1;
  if (isStopped(t)) return 2;

  return words.every((word) => t.title.toLowerCase().includes(word)) ? 3 : 4;
}

/**
 * The tickets that hold every word of `q`, in their key, title, description, tags or creator. The
 * one with that very key leads, then those that need a person, and finished ones come last.
 */
export function searchTickets(
  tickets: TicketSummary[],
  q: string,
  nameOf: (email: string) => string = String,
): Hit[] {
  const words: string[] = wordsOf(q);
  if (!words.length) return [];
  const hits: (Hit & { place: number })[] = tickets.flatMap((ticket) => {
    const text: string = [ticket.key, ticket.title, ticket.description, ...ticket.tags]
      .join('\n')
      .toLowerCase();
    const creator: string = `${nameOf(ticket.user_id)} ${ticket.user_id}`;
    const left: string[] = words.filter((word) => !text.includes(word));
    if (!left.every((word) => nameHas(creator, word))) return [];

    return [{ ticket, byCreator: left.length > 0, place: placeOf(ticket, q, words) }];
  });

  // NOTE: the sort is stable, so equals keep the order of the list.
  return hits.sort((a, b) => a.place - b.place);
}

/** `text` cut where the words are in it, for marking them: every second part is a match. */
export function partsOf(text: string, words: string[]): string[] {
  if (!words.length) return [text];
  const escaped: string[] = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

  return text.split(new RegExp(`(${escaped.join('|')})`, 'gi'));
}
