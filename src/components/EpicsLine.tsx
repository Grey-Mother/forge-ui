import { doneShare, epicColor, epicText, progressOf, shareText } from '../lib/epics';
import { isAny, isClosed, isDone, pickEpic, toggleFacet } from '../lib/board';
import type { CSSProperties, ReactNode, RefObject } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { TicketSummary } from '../api/types';
import type { Filtering } from './BoardToolbar';
import type { EpicsShown } from '../lib/epics';
import { useDismiss } from '../lib/dismiss';
import { Icon, Waiting } from './ui';
import { Link } from 'react-router';
import { cx } from '../lib/format';

const KEY: string = 'flex-none font-mono text-micro font-medium';

export function EpicBar({
  epic,
  className,
}: {
  epic: TicketSummary;
  className: string;
}): ReactNode {
  return (
    <span
      aria-hidden="true"
      className={cx('block h-1 flex-none overflow-hidden rounded-full bg-(--tk-faint)', className)}
    >
      <i
        className="block h-full rounded-full"
        style={{ width: `${doneShare(epic) * 100}%`, background: epicColor(epic.key) }}
      />
    </span>
  );
}

function Notes({ epic }: { epic: TicketSummary }): ReactNode {
  const { needs_person } = progressOf(epic);

  return (
    <>
      {isAny(needs_person) && <Waiting count={needs_person} />}
      {epic.parts_paused && <span className="text-muted flex-none">Paused</span>}
    </>
  );
}

function useWhole(box: RefObject<HTMLDivElement | null>, chips: string): number {
  const [whole, setWhole]: [number, (count: number) => void] = useState(Infinity);
  useLayoutEffect(() => {
    const held: HTMLDivElement | null = box.current;
    if (!held) return;
    const all: HTMLElement[] = [...held.querySelectorAll<HTMLElement>('button')];
    const isOnFirst = (chip: HTMLElement): boolean => chip.offsetTop === all[0]?.offsetTop;
    const measure = (): void => {
      const count: number = all.filter(isOnFirst).length;
      setWhole(count);
    };

    measure();
    if (!globalThis.ResizeObserver) return;
    // NOTE: the chips too, as they grow when the font arrives or a number changes.
    const sizes: ResizeObserver = new ResizeObserver(measure);
    for (const sized of [held, ...all]) sizes.observe(sized);

    return () => sizes.disconnect();
  }, [box, chips]);

  return whole;
}

const RING: string = 'inset 0 0 0 1.5px';

function Chip({
  epic,
  filter,
  onFilter,
  hidden,
}: Filtering & { epic: TicketSummary; hidden: boolean }): ReactNode {
  const { key, title } = epic;
  const picked: boolean = filter.epic.includes(key);
  const color: string = epicColor(key);
  const ring: CSSProperties = picked ? { boxShadow: `${RING} ${color}` } : {};

  return (
    <button
      type="button"
      aria-pressed={picked}
      aria-label={`${key} ${epicText(epic)}`}
      title={title}
      onClick={() => onFilter((f) => pickEpic(f, key))}
      className={cx(
        'inline-flex h-[30px] max-w-full flex-none items-center gap-2 rounded-[7px] bg-(--tk-lane) px-2.5 text-[12.5px] whitespace-nowrap transition-opacity hover:bg-(--tk-hover)',
        isAny(filter.epic.length) && !picked && 'opacity-55',
        // NOTE: no focus and no voice, but still its size, so the next measure is right.
        hidden && 'invisible',
      )}
      style={ring}
    >
      <span className={KEY} style={{ color }}>
        {key}
      </span>
      <span className="max-w-[150px] min-w-0 truncate font-medium">{title}</span>
      <span className="text-muted font-mono text-caption">{shareText(epic)}</span>
      <Notes epic={epic} />
    </button>
  );
}

function Chips({ open, filter, onFilter }: Filtering & { open: TicketSummary[] }): ReactNode {
  const box: RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null);
  const keys: string = open.map(({ key }) => key).join();
  const whole: number = useWhole(box, keys);

  return (
    <div ref={box} className="flex min-w-0 flex-1 flex-wrap gap-1.5 overflow-hidden">
      {open.map((epic, i) => (
        <Chip key={epic.key} epic={epic} hidden={i >= whole} filter={filter} onFilter={onFilter} />
      ))}
    </div>
  );
}

function PageLink({ id, epicKey }: { id: string; epicKey: string }): ReactNode {
  return (
    <Link
      to={`/tickets/${id}`}
      aria-label={`Open the page of ${epicKey}`}
      title="Open the epic’s page"
      className={cx(KEY, 'underline-offset-2 hover:underline')}
      style={{ color: epicColor(epicKey) }}
    >
      {epicKey}
    </Link>
  );
}

function PickButton({
  epic,
  picked,
  onFilter,
}: Pick<Filtering, 'onFilter'> & { epic: TicketSummary; picked: boolean }): ReactNode {
  const { key, title } = epic;

  return (
    <button
      type="button"
      aria-pressed={picked}
      aria-label={epicText(epic)}
      title={title}
      onClick={() => onFilter((f) => toggleFacet(f, 'epic', key))}
      className="flex h-full min-w-0 flex-1 items-center gap-2.5 text-left text-[12.5px]"
    >
      <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
      <Notes epic={epic} />
      <EpicBar epic={epic} className="w-16" />
      <span className="text-muted min-w-7 text-right font-mono text-caption">
        {shareText(epic)}
      </span>
    </button>
  );
}

function Row({ epic, filter, onFilter }: Filtering & { epic: TicketSummary }): ReactNode {
  const { id, key } = epic;
  const picked: boolean = filter.epic.includes(key);

  return (
    <div
      className={cx(
        'hover:bg-panel2 flex h-9 w-full items-center gap-2.5 rounded-md px-2',
        picked && 'bg-panel2',
      )}
    >
      <span className="w-3 flex-none">{picked && <Icon name="check" size={12} />}</span>
      <PageLink id={id} epicKey={key} />
      <PickButton epic={epic} picked={picked} onFilter={onFilter} />
    </div>
  );
}

function Group({
  name,
  epics,
  ...filtering
}: Filtering & { name: string; epics: TicketSummary[] }): ReactNode {
  if (!epics.length) return null;

  return (
    <div role="group" aria-label={name}>
      <p className="text-muted px-2 pt-2 pb-1 text-caption">{name}</p>
      {epics.map((epic) => (
        <Row key={epic.key} epic={epic} {...filtering} />
      ))}
    </div>
  );
}

function EpicsList({
  open,
  over,
  ...filtering
}: Filtering & Omit<EpicsShown, 'hasOpen'>): ReactNode {
  return (
    <div
      role="dialog"
      aria-label="Epics"
      className="tk-pop animate-pop absolute top-full left-0 z-30 mt-1.5 max-h-[60dvh] w-[460px] max-w-[calc(100vw-32px)] overflow-y-auto rounded-xl p-1.5"
    >
      <Group name="Open" epics={open} {...filtering} />
      <Group name="Done" epics={over.filter(isDone)} {...filtering} />
      <Group name="Cancelled" epics={over.filter(isClosed)} {...filtering} />
      {!open.length && !over.length && <p className="text-muted p-2">No epics match</p>}
    </div>
  );
}

function EpicsMenu({
  open,
  over,
  ...filtering
}: Filtering & Omit<EpicsShown, 'hasOpen'>): ReactNode {
  const [isOpen, setIsOpen]: [boolean, (on: boolean) => void] = useState(false);
  const [close]: [() => void, unknown] = useState(() => () => setIsOpen(false));
  const box: RefObject<HTMLDivElement | null> = useDismiss(isOpen, close);
  const toggle = (): void => {
    const next: boolean = !isOpen;
    setIsOpen(next);
  };

  return (
    <div ref={box} className="flex-none">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        onClick={toggle}
        className="aria-expanded:bg-panel2 inline-flex h-[30px] items-center gap-1.5 rounded-[7px] px-2 text-[12.5px] font-medium hover:bg-(--tk-hover)"
      >
        Epics <span className="text-muted font-mono text-caption">{open.length}</span>
        <Icon name="chevron" size={10} className="text-muted rotate-90" />
      </button>
      {isOpen && <EpicsList open={open} over={over} {...filtering} />}
    </div>
  );
}

export function EpicsLine({
  hasOpen,
  open,
  over,
  ...filtering
}: Filtering & EpicsShown): ReactNode {
  if (!hasOpen) return null;

  return (
    <section
      aria-label="Epics"
      // NOTE: raised only for its list, as the ticket beside the board lies over the line.
      className="relative mb-2.5 flex h-[30px] flex-none gap-1.5 has-[[aria-expanded=true]]:z-20"
    >
      <EpicsMenu open={open} over={over} {...filtering} />
      <Chips open={open} {...filtering} />
    </section>
  );
}
