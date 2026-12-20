import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PRIORITIES, RISK_LEVELS, type Priority, type TicketSummary } from '../api/types';
import * as Board from '../lib/board';
import { cx } from '../lib/format';
import { useShortcut } from '../lib/shortcut';
import { Avatar, Icon, PriorityTag, Tag } from './ui';

const SCOPE_LABEL: Record<Board.Scope, string> = {
  all: 'All',
  active: 'Active',
  waiting: 'Needs a person',
  mine: 'By me',
};

const FACET_LABEL: Record<Board.Facet, string> = {
  user: 'creator',
  tag: 'tag',
  priority: 'priority',
  risk: 'risk',
};

/** Changes the filter, given as it is at that moment. */
export type EditFilter = (edit: (filter: Board.TicketFilter) => Board.TicketFilter) => void;

interface Filtering {
  filter: Board.TicketFilter;
  onFilter: EditFilter;
}

/** The board's controls in one hairline bar: what to show, how to show it, and where it stands. */
export function BoardToolbar({
  tickets,
  shown,
  filter,
  onFilter,
  me,
  pipeline,
  onPipeline,
  onNew,
  counts,
}: Filtering & {
  tickets: TicketSummary[];
  /** How many tickets are left after the filter. */
  shown: number;
  me: string;
  pipeline: boolean;
  onPipeline: (on: boolean) => void;
  onNew: () => void;
  counts: Record<Board.ColumnId, number>;
}) {
  return (
    <div className="border-line border-b">
      <div className="flex flex-wrap items-center sm:relative gap-x-3 gap-y-2.5 px-3.5 py-3">
        <button type="button" className="btn btn-pri" onClick={onNew}>
          <Icon name="plus" />
          New ticket
          <kbd className="border-bg/30 text-bg/70 rounded border px-1 font-mono text-micro">N</kbd>
        </button>
        <span className="bg-line h-5 w-px" />
        <ScopeSwitch tickets={tickets} me={me} filter={filter} onFilter={onFilter} />
        <FilterMenu tickets={tickets} filter={filter} onFilter={onFilter} />
        <Search filter={filter} onFilter={onFilter} />
        <div className="ml-auto flex items-center gap-4 max-xl:ml-0">
          <Progress counts={counts} />
          <ViewSwitch pipeline={pipeline} onPipeline={onPipeline} />
        </div>
      </div>
      <FilterChips filter={filter} onFilter={onFilter} shown={shown} />
    </div>
  );
}

/** The white pill under a switch's pressed label. One name per switch, so it slides to the next one. */
const Pill = ({ name }: { name: string }) => (
  <i aria-hidden="true" className="views-pill" style={{ viewTransitionName: name }} />
);

/** A switch's label. Its own name keeps it in place, above the pill that slides under it. */
const PillLabel = ({ name, children }: { name: string; children: ReactNode }) => (
  <span
    className="relative inline-flex items-center [view-transition-class:pill-label]"
    style={{ viewTransitionName: name }}
  >
    {children}
  </span>
);

/** All, active, waiting for a person, or created by you. */
function ScopeSwitch({
  tickets,
  me,
  filter,
  onFilter,
}: Filtering & { tickets: TicketSummary[]; me: string }) {
  const waiting: number = tickets.filter(Board.isWaiting).length;
  return (
    <div role="group" aria-label="Show" className="views">
      {Board.SCOPES.map((scope) => {
        const on: boolean = filter.scope === scope;
        const nameless: boolean = scope === 'mine' && !me;
        return (
          <button
            key={scope}
            type="button"
            aria-pressed={on}
            disabled={nameless}
            title={nameless ? 'Set your name in Settings first' : undefined}
            onClick={() => onFilter((f) => ({ ...f, scope }))}
          >
            {on && <Pill name="scope-pill" />}
            <PillLabel name={`scope-${scope}`}>
              {SCOPE_LABEL[scope]}
              {scope === 'waiting' && waiting > 0 && (
                <span className="text-human ml-1.5 tabular-nums">{waiting}</span>
              )}
            </PillLabel>
          </button>
        );
      })}
    </div>
  );
}

const VIEWS = [
  { name: 'Board', icon: 'board', pipeline: false },
  { name: 'Pipeline', icon: 'pipeline', pipeline: true },
] as const;

/** The board's two looks: columns of cards, or one row per ticket along the stations. */
function ViewSwitch({
  pipeline,
  onPipeline,
}: {
  pipeline: boolean;
  onPipeline: (on: boolean) => void;
}) {
  return (
    <div role="group" aria-label="View" className="views">
      {VIEWS.map((view) => {
        const on: boolean = view.pipeline === pipeline;
        return (
          <button
            key={view.name}
            type="button"
            aria-pressed={on}
            title={`${view.name} (V switches)`}
            onClick={() => !on && onPipeline(view.pipeline)}
          >
            {on && <Pill name="view-pill" />}
            <PillLabel name={`view-${view.name}`}>
              <Icon name={view.icon} size={12} className="mr-1.5 shrink-0" />
              {view.name}
            </PillLabel>
          </button>
        );
      })}
    </div>
  );
}

/** The board's search. "/" jumps to it; Escape clears it, and leaves it once it is empty. */
function Search({ filter, onFilter }: Filtering) {
  const input = useRef<HTMLInputElement>(null);
  useShortcut('/', () => input.current?.focus());

  // NOTE: while you type the input leads, since the URL lags a key behind; otherwise it follows.
  useEffect(() => {
    const el: HTMLInputElement | null = input.current;
    if (el && el !== document.activeElement) el.value = filter.q;
  }, [filter.q]);

  const onEscape = (el: HTMLInputElement) => {
    if (!el.value) return el.blur();
    el.value = '';
    onFilter((f) => ({ ...f, q: '' }));
  };

  return (
    <label className="group bg-panel2 focus-within:bg-bg flex h-9 w-48 items-center gap-2 rounded-[9px] px-2.5 transition-[width,background-color,box-shadow] duration-160 [box-shadow:inset_0_0_0_1px_var(--color-line)] focus-within:w-64 focus-within:[box-shadow:inset_0_0_0_1px_var(--color-dim),var(--shadow-card)]">
      <Icon name="search" className="text-soft group-focus-within:text-ink shrink-0" />
      <input
        ref={input}
        defaultValue={filter.q}
        onChange={(e) => onFilter((f) => ({ ...f, q: e.target.value }))}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.preventDefault();
          onEscape(e.currentTarget);
        }}
        type="search"
        placeholder="Search the board"
        aria-label="Search the board"
        className="placeholder:text-soft text-body min-w-0 flex-1 bg-transparent outline-none"
      />
      <kbd className="border-line text-soft text-micro rounded border px-1 font-mono group-focus-within:hidden">
        /
      </kbd>
    </label>
  );
}

/** The picked filters, each a click from gone, and what is left of the board. */
function FilterChips({ filter, onFilter, shown }: Filtering & { shown: number }) {
  const chips = Board.FACETS.flatMap((facet) => filter[facet].map((value) => ({ facet, value })));
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 px-3.5 pb-3">
      {chips.map(({ facet, value }) => (
        <button
          key={`${facet}:${value}`}
          type="button"
          className="chip animate-pop group"
          aria-label={`Remove the ${FACET_LABEL[facet]} filter ${value}`}
          onClick={() => onFilter((f) => Board.toggleFacet(f, facet, value))}
        >
          <span className="opacity-60">{FACET_LABEL[facet]}</span>
          {value}
          <Icon name="close" size={10} className="opacity-50 group-hover:opacity-100" />
        </button>
      ))}
      <button
        type="button"
        className="label hover:text-ink ml-1 underline-offset-2 hover:underline"
        onClick={() => onFilter((f) => ({ ...f, user: [], tag: [], priority: [], risk: [] }))}
      >
        clear all
      </button>
      <span role="status" className="label ml-auto tabular-nums">
        {shown} {shown === 1 ? 'ticket' : 'tickets'}
      </span>
    </div>
  );
}

/** The column split as one thin bar; the columns themselves carry the numbers. */
function Progress({ counts }: { counts: Record<Board.ColumnId, number> }) {
  const said: string = Board.COLUMNS.map((c) => `${counts[c.id]} ${c.name.toLowerCase()}`).join(
    ' · ',
  );

  return (
    <div
      role="img"
      title={said}
      aria-label={said}
      className="bg-panel2 flex h-[5px] w-32 gap-0.5 overflow-hidden rounded-full max-2xl:hidden"
    >
      {Board.COLUMNS.map((c) => (
        <span
          key={c.id}
          style={{ flex: counts[c.id], background: c.color }}
          className="transition-[flex] duration-240"
        />
      ))}
    </div>
  );
}

/** Closes what `box` holds on a press outside it or on Escape, while it is open. */
function useDismiss(open: boolean, close: () => void) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !box.current?.contains(e.target)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);

  return box;
}

/** One Filter button, also on F: creator, tag, priority, risk and closed tickets in a popover. */
function FilterMenu({ tickets, filter, onFilter }: Filtering & { tickets: TicketSummary[] }) {
  const [open, setOpen] = useState(false);
  const [close] = useState(() => () => setOpen(false));
  const box = useDismiss(open, close);
  const closed: number = tickets.filter(Board.isClosed).length;
  const n: number = Board.filterCount(filter) + Number(filter.closed);
  useShortcut('f', () => setOpen(!open));

  return (
    <div ref={box} className="@4xl:relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Filter (F)"
        onClick={() => setOpen(!open)}
        className="btn"
      >
        <Icon name="filter" className={n ? 'text-ink' : 'text-muted'} />
        Filter
        {n > 0 && (
          <span className="bg-ink text-bg text-micro grid h-4 min-w-4 place-items-center rounded-full px-1 font-mono">
            {n}
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Filter the board"
          className="bg-bg animate-pop absolute top-full left-0 z-30 mt-2 grid w-[400px] @max-4xl:left-3.5 @max-4xl:max-w-[calc(100%-1.75rem)] max-sm:top-36 max-sm:bottom-3.5 max-sm:mt-0 max-sm:content-start max-sm:overflow-y-auto gap-3.5 rounded-xl p-3.5 [box-shadow:var(--shadow-card),var(--shadow-lift-lg)] [view-transition-name:filter-menu]"
        >
          {Board.FACETS.map((facet) => (
            <FacetGroup
              key={facet}
              facet={facet}
              tickets={tickets}
              filter={filter}
              onFilter={onFilter}
            />
          ))}
          {closed > 0 && (
            <label className="border-line text-muted hover:text-ink text-body flex cursor-pointer items-center gap-2 border-t pt-3">
              <input
                type="checkbox"
                checked={filter.closed}
                onChange={(e) => onFilter((f) => ({ ...f, closed: e.target.checked }))}
                className="accent-ink"
              />
              Show {closed} closed ({closed === 1 ? 'it was' : 'they were'} cancelled, failed or
              rolled back)
            </label>
          )}
        </div>
      )}
    </div>
  );
}

/** The values a facet offers: a fixed list in its own order, or what the tickets have. */
const FACET_OPTIONS: Partial<Record<Board.Facet, readonly string[]>> = {
  priority: PRIORITIES,
  risk: RISK_LEVELS,
};

const isPriority = (value: string): value is Priority => PRIORITIES.some((p) => p === value);

function FacetValue({ facet, value }: { facet: Board.Facet; value: string }): ReactNode {
  if (facet === 'tag') return <Tag name={value} />;
  if (facet === 'priority' && isPriority(value)) return <PriorityTag prio={value} />;
  if (facet === 'user')
    return (
      <>
        <Avatar name={value} size={18} />
        {value}
      </>
    );

  return value;
}

/** One facet's values as chips; any number can be picked. */
function FacetGroup({
  facet,
  tickets,
  filter,
  onFilter,
}: Filtering & { facet: Board.Facet; tickets: TicketSummary[] }) {
  const counted: [string, number][] = Board.countBy(tickets, Board.FACET_VALUES[facet]);
  const counts: Map<string, number> = new Map(counted);
  const options: readonly string[] = FACET_OPTIONS[facet] ?? counted.map(([value]) => value);
  if (!options.length) return null;
  return (
    <fieldset>
      <legend className="label mb-1.5">{FACET_LABEL[facet]}</legend>
      <div className="-m-1 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto p-1">
        {options.map((value) => (
          <button
            key={value}
            type="button"
            className={cx('chip aria-pressed:[&_span]:text-inherit', facet === 'user' && 'pl-1')}
            aria-pressed={filter[facet].includes(value)}
            onClick={() => onFilter((f) => Board.toggleFacet(f, facet, value))}
          >
            <FacetValue facet={facet} value={value} />
            <span className="tabular-nums opacity-60">{counts.get(value) ?? 0}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
