// NOTE: forge's API calls an epic `parent` and its tasks `parts`.
import { FACET_VALUES, needsPerson, isOpenEpic, isClosed } from './board';
import type { PartsProgress, TicketSummary } from '../api/types';
import { EPIC_COLORS, NO_PARTS_PROGRESS } from './constants';
import { isEpic, isOver, isAny, isOne } from './board';
import type { TicketFilter } from './board';
import { plural } from './format';

type Epic = Pick<TicketSummary, 'parts_progress' | 'parts_paused'>;

export const progressOf = ({ parts_progress = NO_PARTS_PROGRESS }: Epic): PartsProgress =>
  parts_progress;

export function progressText(t: Epic): string {
  const { done, total } = progressOf(t);
  const text: string = `${t.parts_paused ? 'Paused, ' : ''}${done} of ${total} tasks done`;

  return text;
}

export function shareText(t: Epic): string {
  const { done, total } = progressOf(t);
  const text: string = `${done}/${total}`;

  return text;
}

interface TaskPlace {
  key: string;
  number: number;
  total: number;
}

function placeIn({ parent, part_number }: TicketSummary): TaskPlace | undefined {
  if (!parent || !part_number) return undefined;

  const place: TaskPlace = { key: parent.key, number: part_number, total: parent.parts_total };

  return place;
}

export function taskText(t: TicketSummary): string | undefined {
  const place: TaskPlace | undefined = placeIn(t);

  const text: string | undefined =
    place && `task ${place.number} of ${place.total} of epic ${place.key}`;

  return text;
}

export function taskLabel(t: TicketSummary): string | undefined {
  const place: TaskPlace | undefined = placeIn(t);

  const label: string | undefined = place && `${place.key} · ${place.number}/${place.total}`;

  return label;
}

export function epicSaid(t: TicketSummary): string | undefined {
  const epic: string | undefined = isEpic(t) ? `epic, ${progressText(t)}` : undefined;

  const said: string | undefined = taskText(t) ?? epic;

  return said;
}

// NOTE: from its key, so that an epic has the same colour everywhere and always.
export function epicColor(key: string): string {
  const digits: string = /\d+$/.exec(key)?.[0] ?? '0';
  const number: number = Number(digits);
  const color: string = `var(--epic-${(number % EPIC_COLORS) + 1})`;

  return color;
}

export function epicText(t: TicketSummary): string {
  const { needs_person } = progressOf(t);
  const needs: string = isAny(needs_person) ? `, ${needsPerson(needs_person)}` : '';
  const text: string = `${t.title}, ${progressText(t)}${needs}`;

  return text;
}

export function doneShare(t: Epic): number {
  const { done, total } = progressOf(t);

  const share: number = isAny(total) ? done / total : 0;

  return share;
}

export const byNeedThenDone = (a: TicketSummary, b: TicketSummary): number =>
  progressOf(b).needs_person - progressOf(a).needs_person ||
  doneShare(b) - doneShare(a) ||
  a.key.localeCompare(b.key, undefined, { numeric: true });

export interface EpicsShown {
  hasOpen: boolean;
  open: TicketSummary[];
  over: TicketSummary[];
}

// NOTE: a picked epic always stays, so that it can be dropped again.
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

  const result: EpicsShown = {
    hasOpen: epics.some(isOpenEpic),
    open: shown.filter(isOpenEpic),
    over: shown.filter(isOver),
  };

  return result;
}

export function pausedText(epic: TicketSummary): string {
  const { running } = progressOf(epic);
  const tasks: string = ` Its ${plural(running, 'running task')} ${isOne(running) ? 'goes' : 'go'} on.`;
  const text: string = `${epic.key} paused.${isAny(running) ? tasks : ''}`;

  return text;
}

// NOTE: forge cancels none of an epic's tasks with it.
export const runningText = (running: number): string =>
  isOne(running)
    ? '1 of its tasks is running. It goes on and costs money until you cancel it.'
    : `${running} of its tasks are running. They go on and cost money until you cancel each of them.`;
