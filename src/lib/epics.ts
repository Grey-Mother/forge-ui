// What the UI says of an epic and its tasks, which forge's API calls `parent` and `parts`.
import type { PartsProgress, TicketSummary } from '../api/types';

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
