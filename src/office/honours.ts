// The trophies: what the factory earned, and how far it is from the next one.
import type { Ticket, TicketSummary } from '../api/types';
import { isDone } from '../lib/board';
import { duration, plural } from '../lib/format';
import { momentsOf, shippedAt } from './history';

export interface Honour {
  title: string;
  note: string;
  isEarned: boolean;
}

const CUPS = [1, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000] as const;
const DAY = 86_400_000;
export const CLEAN_DAYS = 7;

/** `history` has the last week in full; left out until it is read. */
export function honoursOf(
  tickets: TicketSummary[],
  history: Ticket[] | undefined,
  now: number,
): [shipped: Honour, fastest: Honour, clean: Honour] {
  const shipped: TicketSummary[] = tickets.filter(isDone);
  const count: number = shipped.length;
  const cup: number | undefined = CUPS.findLast((each) => each <= count);
  const next: number | undefined = CUPS.find((each) => each > count);
  const took = (t: TicketSummary): number => shippedAt(t) - Date.parse(t.created);
  const [fastest] = shipped.toSorted((a, b) => took(a) - took(b));

  return [
    {
      title: cup ? `${cup} shipped` : 'First to ship',
      note: next ? `${count} so far, next cup at ${next}` : `${count} so far`,
      isEarned: !!cup,
    },
    fastest
      ? { title: `Fastest: ${duration(took(fastest))}`, note: fastest.key, isEarned: true }
      : { title: 'Fastest ticket', note: 'Nothing shipped yet', isEarned: false },
    cleanOf(tickets, history, now),
  ];
}

function cleanOf(tickets: TicketSummary[], history: Ticket[] | undefined, now: number): Honour {
  if (!history) return { title: 'A week without failures', note: 'Counting…', isEarned: false };
  const first: number = Math.min(now, ...tickets.map(({ created }) => Date.parse(created)));
  const failed = momentsOf(history).findLast(({ kind }) => kind === 'failed');
  const days: number = Math.floor((now - Math.max(first, failed?.at ?? 0)) / DAY);
  if (days >= CLEAN_DAYS)
    return { title: 'A week without failures', note: 'No run failed', isEarned: true };

  return {
    title: `${plural(days, 'day')} without failures`,
    note: failed ? `${failed.ticket.key} was the last to fail` : `The cup is for ${CLEAN_DAYS}`,
    isEarned: false,
  };
}
