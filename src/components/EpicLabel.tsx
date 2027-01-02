import { isEpic, isOpenEpic, isOnlyEpic, pickEpic } from '../lib/board';
import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { epicColor, shareText, taskLabel } from '../lib/epics';
import type { TicketSummary } from '../api/types';
import type { Filtering } from './BoardToolbar';
import { hold } from '../lib/cardPress';
import { cx } from '../lib/format';

const LABEL: string =
  'inline-flex h-[20px] flex-none items-center rounded-[5px] px-1.5 font-mono text-micro font-medium whitespace-nowrap';

function colorsOf(key: string): CSSProperties {
  const color: string = epicColor(key);
  const colors: CSSProperties = {
    color,
    background: `color-mix(in oklab, ${color} 11%, transparent)`,
  };

  return colors;
}

function PlainLabel({ epicKey, text }: { epicKey: string; text: string }): ReactNode {
  return (
    <span className={LABEL} style={colorsOf(epicKey)}>
      {text}
    </span>
  );
}

function LabelButton({
  parent,
  part_number,
  label,
  filter,
  onFilter,
}: Filtering & {
  parent: NonNullable<TicketSummary['parent']>;
  part_number?: number;
  label: string;
}): ReactNode {
  const { key, title, parts_total } = parent;
  const pick = (e: MouseEvent): void => {
    e.stopPropagation();
    onFilter((f) => pickEpic(f, key));
  };

  return (
    <button
      type="button"
      aria-pressed={isOnlyEpic(filter, key)}
      title={title}
      // NOTE: dnd-kit picks the card up on a press. Keys pass, as the card leaves those to what is in it.
      onMouseDown={hold}
      onTouchStart={hold}
      onClick={pick}
      className={cx(LABEL, 'hover:[box-shadow:inset_0_0_0_1px_currentColor]')}
      style={colorsOf(key)}
    >
      <span aria-hidden="true">{label}</span>
      {/* NOTE: text and no aria-label, so that a list row, named by what is in it, says it too. */}
      <span className="sr-only">
        {`${key}, task ${part_number} of ${parts_total}. Show only this epic`}
      </span>
    </button>
  );
}

export function EpicLabel({
  ticket,
  filter,
  onFilter,
}: Partial<Filtering> & { ticket: TicketSummary }): ReactNode {
  const { parent, part_number, key } = ticket;
  const label: string | undefined = taskLabel(ticket);
  if (isEpic(ticket) && !isOpenEpic(ticket))
    return <PlainLabel epicKey={key} text={`Epic · ${shareText(ticket)}`} />;

  if (!parent || !label) return null;
  if (!filter || !onFilter) return <PlainLabel epicKey={parent.key} text={label} />;

  return (
    <LabelButton
      parent={parent}
      part_number={part_number}
      label={label}
      filter={filter}
      onFilter={onFilter}
    />
  );
}
