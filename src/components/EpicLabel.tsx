import type { CSSProperties, ReactNode } from 'react';
import type { TicketSummary } from '../api/types';
import { epicColor, shareText, taskLabel } from '../lib/epics';
import { isEpic, isOpenEpic, isOnlyEpic, pickEpic } from '../lib/board';
import { hold } from '../lib/cardPress';
import { cx } from '../lib/format';
import type { Filtering } from './BoardToolbar';

const LABEL: string =
  'inline-flex h-[20px] flex-none items-center rounded-[5px] px-1.5 font-mono text-micro font-medium whitespace-nowrap';

/** The epic's colour on a little of itself. */
function colorsOf(key: string): CSSProperties {
  const color: string = epicColor(key);

  return { color, background: `color-mix(in oklab, ${color} 11%, transparent)` };
}

/** A task's epic and its number in it, or that a ticket is an epic that is over. */
export function EpicLabel({
  ticket,
  filter,
  onFilter,
}: Partial<Filtering> & { ticket: TicketSummary }): ReactNode {
  const { parent, part_number, key } = ticket;
  const label: string | undefined = taskLabel(ticket);
  if (isEpic(ticket) && !isOpenEpic(ticket))
    return (
      <span className={LABEL} style={colorsOf(key)}>
        Epic · {shareText(ticket)}
      </span>
    );
  if (!parent || !label) return null;
  if (!filter || !onFilter)
    return (
      <span className={LABEL} style={colorsOf(parent.key)}>
        {label}
      </span>
    );

  return (
    <button
      type="button"
      aria-pressed={isOnlyEpic(filter, parent.key)}
      title={parent.title}
      // NOTE: dnd-kit picks the card up on a press. Keys pass, as the card leaves those to what is in it.
      onMouseDown={hold}
      onTouchStart={hold}
      onClick={(e) => {
        e.stopPropagation();
        onFilter((f) => pickEpic(f, parent.key));
      }}
      className={cx(LABEL, 'hover:[box-shadow:inset_0_0_0_1px_currentColor]')}
      style={colorsOf(parent.key)}
    >
      <span aria-hidden="true">{label}</span>
      {/* NOTE: text and no aria-label, so that a list row, named by what is in it, says it too. */}
      <span className="sr-only">
        {`${parent.key}, task ${part_number} of ${parent.parts_total}. Show only this epic`}
      </span>
    </button>
  );
}
