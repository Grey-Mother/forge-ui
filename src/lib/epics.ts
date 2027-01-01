// What the UI says of an epic and its tasks, which forge's API calls `parent` and `parts`.
import type { PartsProgress, TicketSummary } from '../api/types';
import { FACET_VALUES, isClosed, isEpic, isOne, isOpenEpic, isOver, needsPerson } from './board';
import type { TicketFilter } from './board';
import { plural } from './format';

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

/** What an epic is called, how far it is and how many of its tasks need a person, in words. */
export function epicText(t: TicketSummary): string {
  const { needs_person } = progressOf(t);
  const needs: string = needs_person > 0 ? `, ${needsPerson(needs_person)}` : '';
  const text: string = `${t.title}, ${progressText(t)}${needs}`;

  return text;
}

/** How much of an epic is done, from 0 to 1. */
export function doneShare(t: Epic): number {
  const { done, total } = progressOf(t);

  return total > 0 ? done / total : 0;
}

/** Epics with the most tasks that need a person first, then the furthest; equals go by their key. */
export const byNeedThenDone = (a: TicketSummary, b: TicketSummary): number =>
  progressOf(b).needs_person - progressOf(a).needs_person ||
  doneShare(b) - doneShare(a) ||
  a.key.localeCompare(b.key, undefined, { numeric: true });

export interface EpicsShown {
  /** Whether any epic is open, filter aside. */
  hasOpen: boolean;
  open: TicketSummary[];
  /** Done ones, and cancelled ones while closed tickets show. */
  over: TicketSummary[];
}

/**
 * The epics above the board: each that `matches`, or has a task that does. A picked one always stays,
 * so that it can be dropped again.
 */
export function epicsShown(
  tickets: TicketSummary[],
  matches: (t: TicketSummary) => boolean,
  { epic: picked, closed }: Pick<TicketFilter, 'epic' | 'closed'>,
): EpicsShown {
  const matching: string[] = tickets.filter(matches).flatMap(FACET_VALUES.epic);
  const kept: Set<string> = new Set(matching);
  const isKept = (t: TicketSummary): boolean =>
    picked.includes(t.key) || (kept.has(t.key) && (closed || !isClosed(t)));
  const epics: TicketSummary[] = tickets.filter(isEpic);
  const shown: TicketSummary[] = epics.filter(isKept).sort(byNeedThenDone);

  return {
    hasOpen: epics.some(isOpenEpic),
    open: shown.filter(isOpenEpic),
    over: shown.filter(isOver),
  };
}

/** What goes on when an epic is paused. */
export function pausedText(epic: TicketSummary): string {
  const { running } = progressOf(epic);
  const tasks: string = ` Its ${plural(running, 'running task')} ${isOne(running) ? 'goes' : 'go'} on.`;
  const text: string = `${epic.key} paused.${running > 0 ? tasks : ''}`;

  return text;
}

/** What goes on when an epic is cancelled, as forge cancels none of its tasks. */
export const runningText = (running: number): string =>
  isOne(running)
    ? '1 of its tasks is running. It goes on and costs money until you cancel it.'
    : `${running} of its tasks are running. They go on and cost money until you cancel each of them.`;
