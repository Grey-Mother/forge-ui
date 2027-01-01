// What the UI says of an epic and its tasks, which forge's API calls `parent` and `parts`.
import type { PartsProgress, TicketSummary } from '../api/types';
import { isEpic } from './board';

type Epic = Pick<TicketSummary, 'parts_progress' | 'parts_paused'>;

const NO_PROGRESS: PartsProgress = {
  total: 0,
  done: 0,
  cancelled: 0,
  running: 0,
  needs_person: 0,
  cost_usd: 0,
};

/** An epic's numbers, all 0 for a ticket that is none. */
export const progressOf = ({ parts_progress = NO_PROGRESS }: Epic): PartsProgress => parts_progress;

/** How far its tasks are, in words. */
export function progressText(t: Epic): string {
  const { done, total } = progressOf(t);
  const text: string = `${t.parts_paused ? 'Paused, ' : ''}${done} of ${total} tasks done`;

  return text;
}

/** "1/4", as an epic's numbers show where there is little room. */
export function shareText(t: Epic): string {
  const { done, total } = progressOf(t);
  const text: string = `${done}/${total}`;

  return text;
}

interface TaskPlace {
  /** The epic's key. */
  key: string;
  number: number;
  total: number;
}

/** Which task of which epic a ticket is, or nothing when it is no task. */
function placeIn({ parent, part_number }: TicketSummary): TaskPlace | undefined {
  if (!parent || !part_number) return undefined;

  return { key: parent.key, number: part_number, total: parent.parts_total };
}

/** "task 3 of 4 of epic GM-6", or nothing for a ticket that is no task. */
export function taskText(t: TicketSummary): string | undefined {
  const place: TaskPlace | undefined = placeIn(t);

  return place && `task ${place.number} of ${place.total} of epic ${place.key}`;
}

/** "GM-6 · 3/4", or nothing for a ticket that is no task. */
export function taskLabel(t: TicketSummary): string | undefined {
  const place: TaskPlace | undefined = placeIn(t);

  return place && `${place.key} · ${place.number}/${place.total}`;
}

/** What a card says of its epic: which task it is, or that it is an epic and how far. */
export function epicSaid(t: TicketSummary): string | undefined {
  const epic: string | undefined = isEpic(t) ? `epic, ${progressText(t)}` : undefined;

  return taskText(t) ?? epic;
}

/** How many epic colours `index.css` has; they repeat after that. */
const COLORS: number = 4;

/** An epic's colour: from its key, so it stays the same everywhere and always. */
export function epicColor(key: string): string {
  const number: number = Number(/\d+$/.exec(key)?.[0] ?? 0);
  const color: string = `var(--epic-${(number % COLORS) + 1})`;

  return color;
}
