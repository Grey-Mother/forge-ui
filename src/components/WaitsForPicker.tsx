import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import type { LinkedTicket, TicketSummary } from '../api/types';
import { useEffect, useId, useRef, useState } from 'react';
import { useTicketSearch } from '../api/queries';
import { WAITS_FOR_MAX } from '../lib/constants';
import { findToLink } from '../lib/links';
import { Icon, StatusBadge } from './ui';
import { cx } from '../lib/format';

interface Props {
  picked: LinkedTicket[];
  onChange: (next: LinkedTicket[]) => void;
  // NOTE: the id of the ticket that waits, as it cannot wait for itself.
  self?: string;
}

const LABEL: string = 'Waits for. Find a ticket by key or title';
const FULL: string = `A ticket can wait for at most ${WAITS_FOR_MAX} others`;
const STEP: Partial<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };
const isEnter = (e: KeyboardEvent): boolean => e.key === 'Enter';
const isEscape = (e: KeyboardEvent): boolean => e.key === 'Escape';
const isDown = (e: KeyboardEvent): boolean => e.key === 'ArrowDown';
const isFull = (picked: LinkedTicket[]): boolean => picked.length >= WAITS_FOR_MAX;

type TicketSearch = ReturnType<typeof useTicketSearch>;

interface Finder extends TicketSearch {
  q: string;
  isOpen: boolean;
  found: TicketSummary[];
  active?: TicketSummary;
  search: (text: string) => void;
  move: (step: number) => void;
  close: () => void;
  pick: (ticket: TicketSummary) => void;
  setActiveId: (id: string) => void;
}

function useFinder({ picked, onChange, self }: Props): Finder {
  const read: TicketSearch = useTicketSearch();
  const [q, setQ] = useState<string>('');
  const [isOpen, setIsOpen] = useState<boolean>(false);
  // NOTE: by id, as a poll can reorder the results under the person's keys.
  const [activeId, setActiveId] = useState<string>();
  const leftOut: string[] = [...picked.map((t) => t.id), ...(self ? [self] : [])];
  const found: TicketSummary[] = isOpen ? findToLink(read.tickets, q, leftOut) : [];
  const active: TicketSummary | undefined = found.find((t) => t.id === activeId) ?? found[0];
  const search = (text: string): void => {
    setQ(text);
    setIsOpen(true);
    setActiveId(undefined);
  };

  const move = (step: number): void => {
    const at: number = found.findIndex((t) => t.id === active?.id);
    const index: number = (at + step) % found.length;
    const next: TicketSummary | undefined = found.at(index);
    setActiveId(next?.id);
  };

  const close = (): void => setIsOpen(false);
  const pick = (ticket: TicketSummary): void => {
    setQ('');
    close();
    const next: LinkedTicket[] = [...picked, ticket];
    onChange(next);
  };

  return { ...read, q, isOpen, found, active, search, move, close, pick, setActiveId };
}

// NOTE: ⌘ Enter is the form's own, and an IME takes its keys itself.
const isForOthers = (e: KeyboardEvent): boolean =>
  e.nativeEvent.isComposing || e.metaKey || e.ctrlKey;

// NOTE: a key without an action goes on to the form and the page.
function actionOf(e: KeyboardEvent, finder: Finder, canOpen: boolean): (() => void) | undefined {
  const { q, isOpen, active, search, move, close, pick } = finder;
  const step: number | undefined = STEP[e.key];
  const onOpen = (): void => search(q);
  const onEnter = (): void => {
    if (active) pick(active);
  };

  if (isEnter(e) && (isOpen || q)) return onEnter;
  if (!isOpen) {
    const opening: (() => void) | undefined = canOpen && isDown(e) ? onOpen : undefined;

    return opening;
  }

  if (isEscape(e)) return close;
  if (!step) return undefined;
  const onStep = (): void => move(step);

  return onStep;
}

function saidOf({ isOpen, loading, failed, found }: Finder, picked: LinkedTicket[]): string {
  if (isFull(picked)) return FULL;
  if (!isOpen || failed || found.length) return '';
  const said: string = loading ? 'Loading tickets…' : 'No ticket matches';

  return said;
}

function PickedTickets({
  tickets,
  onRemove,
}: {
  tickets: LinkedTicket[];
  onRemove: (id: string) => void;
}): ReactNode {
  return (
    <ul aria-label="Waits for" className="grid gap-1">
      {tickets.map(({ id, key, title, status }) => (
        <li key={id} className="flex min-h-7 items-center gap-2 text-body">
          <span className="text-muted font-mono text-caption">{key}</span>
          <span title={title} className="mr-auto min-w-0 truncate">
            {title}
          </span>
          <StatusBadge status={status} />
          <button
            type="button"
            aria-label={`Stop waiting for ${key}`}
            onClick={() => onRemove(id)}
            className="tk-icon"
          >
            <Icon name="close" size={10} />
          </button>
        </li>
      ))}
    </ul>
  );
}

function Result({
  id,
  ticket: { key, title, status },
  isActive,
  onPoint,
  onPick,
}: {
  id: string;
  ticket: TicketSummary;
  isActive: boolean;
  onPoint: () => void;
  onPick: () => void;
}): ReactNode {
  return (
    // NOTE: the keys work from the field, which keeps the focus.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events
    <div
      id={id}
      role="option"
      aria-selected={isActive}
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      // NOTE: a list that moves under a still pointer must not take the highlight.
      onPointerMove={(e) => (e.movementX || e.movementY) && onPoint()}
      onClick={onPick}
      className={cx(
        'flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-body',
        isActive && 'bg-panel2',
      )}
    >
      <span className="text-muted font-mono text-caption">{key}</span>
      <span className="mr-auto min-w-0 truncate">{title}</span>
      <StatusBadge status={status} />
    </div>
  );
}

function Results({ id, finder }: { id: string; finder: Finder }): ReactNode {
  const { found, active, setActiveId, pick } = finder;
  const list: RefObject<HTMLDivElement | null> = useRef(null);
  useEffect(() => {
    // NOTE: the form around it scrolls, so the active one can be out of view.
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView?.({ block: 'nearest' });
  }, [active?.id]);

  return (
    <div ref={list} id={id} role="listbox" aria-label="Tickets found" className="mt-1">
      {found.map((ticket) => (
        <Result
          key={ticket.id}
          id={`${id}-${ticket.id}`}
          ticket={ticket}
          isActive={ticket.id === active?.id}
          onPoint={() => setActiveId(ticket.id)}
          onPick={() => pick(ticket)}
        />
      ))}
    </div>
  );
}

function ReadFailed({ onRetry }: { onRetry: () => void }): ReactNode {
  return (
    <div role="alert" className="mt-1 flex items-center gap-3 text-body">
      <span className="flex-1">Can’t show tickets right now</span>
      <button
        type="button"
        className="btn btn-sm"
        // NOTE: Safari gives a pressed button no focus, and the list closes when the field loses it.
        onMouseDown={(e) => e.preventDefault()}
        onClick={onRetry}
      >
        Try again
      </button>
    </div>
  );
}

interface SearchProps {
  finder: Finder;
  picked: LinkedTicket[];
  field: RefObject<HTMLInputElement | null>;
}

function SearchField({ id, finder, picked, field }: SearchProps & { id: string }): ReactNode {
  const { q, found, active, search } = finder;
  const canOpen: boolean = !isFull(picked);
  const hasResults: boolean = !!found.length;
  const onKeyDown = (e: KeyboardEvent): void => {
    const run: (() => void) | undefined = isForOthers(e) ? undefined : actionOf(e, finder, canOpen);
    if (run) e.preventDefault();
    run?.();
  };

  return (
    <input
      ref={field}
      value={q}
      readOnly={!canOpen}
      onChange={(e) => search(e.target.value)}
      onKeyDown={onKeyDown}
      role="combobox"
      aria-expanded={hasResults}
      aria-controls={hasResults ? `${id}-list` : undefined}
      aria-activedescendant={active && `${id}-list-${active.id}`}
      aria-describedby={`${id}-said`}
      aria-label={LABEL}
      placeholder="Find a ticket by key or title"
      autoComplete="off"
      spellCheck={false}
      className="field w-full"
    />
  );
}

function Search({ finder, picked, field }: SearchProps): ReactNode {
  const { isOpen, failed, found, close, retry } = finder;
  const id: string = useId();
  const onRetry = (): void => {
    field.current?.focus();
    retry();
  };

  return (
    <div onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && close()}>
      <SearchField id={id} finder={finder} picked={picked} field={field} />
      {!!found.length && <Results id={`${id}-list`} finder={finder} />}
      {isOpen && failed && <ReadFailed onRetry={onRetry} />}
      <p id={`${id}-said`} role="status" className="text-muted mt-1 text-caption empty:mt-0">
        {saidOf(finder, picked)}
      </p>
    </div>
  );
}

export function WaitsForPicker(props: Props): ReactNode {
  const { picked, onChange } = props;
  const finder: Finder = useFinder(props);
  const field: RefObject<HTMLInputElement | null> = useRef(null);
  // NOTE: a draft can be old, and forge knows how its tickets are doing by now.
  const current: LinkedTicket[] = picked.map(
    (t) => finder.tickets.find(({ id }) => id === t.id) ?? t,
  );

  const remove = (id: string): void => {
    const next: LinkedTicket[] = picked.filter((t) => t.id !== id);
    onChange(next);
    field.current?.focus();
  };

  return (
    <div className="grid gap-1.5">
      {!!picked.length && <PickedTickets tickets={current} onRemove={remove} />}
      <Search finder={finder} picked={picked} field={field} />
    </div>
  );
}
