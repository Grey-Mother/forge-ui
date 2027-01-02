import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNameOf } from '../api/queries';
import { PRIORITIES, RISK_LEVELS, type TicketSummary } from '../api/types';
import * as Board from '../lib/board';
import { useDismiss } from '../lib/dismiss';
import { capital, cx } from '../lib/format';
import { useShortcut } from '../lib/shortcut';
import { toast } from '../lib/toast';
import { Icon } from './ui';

const SCOPE_LABEL: Record<Board.Scope, string> = {
  all: 'All',
  active: 'Active',
  waiting: 'Needs approval',
  mine: 'Mine',
};

const FACET_LABEL: Record<Board.Facet, string> = {
  epic: 'epic',
  user: 'creator',
  tag: 'tag',
  priority: 'priority',
  risk: 'risk',
  org: 'organization',
};

/** Changes the filter, given as it is at that moment. */
export type EditFilter = (edit: (filter: Board.TicketFilter) => Board.TicketFilter) => void;

export interface Filtering {
  filter: Board.TicketFilter;
  onFilter: EditFilter;
}

interface Covered {
  /** Whether a plan is open over the board, so its keys must do nothing. */
  covered: boolean;
}

/** The board's header: how the tickets are spread, and what to show of them. */
export function BoardToolbar({
  tickets,
  epics,
  filter,
  onFilter,
  pipeline,
  onPipeline,
  onNew,
  counts,
  covered,
}: Filtering &
  Covered & {
    tickets: TicketSummary[];
    /** Every epic, for the titles of the picked ones. */
    epics: TicketSummary[];
    pipeline: boolean;
    onPipeline: (on: boolean) => void;
    /** Left out for someone who can only read. */
    onNew?: () => void;
    counts: Record<Board.ColumnId, number>;
  }) {
  return (
    <header className="flex flex-none flex-wrap items-end justify-between gap-x-5 gap-y-3.5">
      <div className="flex max-w-[560px] min-w-0 flex-auto flex-col gap-[9px]">
        <div className="flex min-w-0 items-center gap-3.5">
          <h1 className="text-display flex-none font-bold">Tickets</h1>
          <FilterChips epics={epics} filter={filter} onFilter={onFilter} />
        </div>
        <Spread counts={counts} />
      </div>
      <div className="flex max-w-full min-w-0 items-center gap-2 max-[1179px]:flex-wrap max-[699px]:flex-[1_1_100%]">
        <Search filter={filter} onFilter={onFilter} covered={covered} />
        {onNew && (
          <button
            type="button"
            className="tk-btn tk-pri group min-[700px]:order-4 min-[700px]:pr-2 min-[700px]:pl-[11px] max-[699px]:w-[34px] max-[699px]:px-0"
            onClick={onNew}
          >
            <Icon
              name="plus"
              size={12}
              strokeWidth="1.8"
              className="transition-transform duration-300 group-hover:rotate-90"
            />
            <span className="max-[699px]:sr-only">New ticket</span>
            <kbd aria-hidden="true" className="tk-kbd max-[699px]:hidden">
              N
            </kbd>
          </button>
        )}
        <ScopeSwitch tickets={tickets} filter={filter} onFilter={onFilter} />
        <div className="relative inline-flex gap-0.5">
          <FilterMenu tickets={tickets} filter={filter} onFilter={onFilter} covered={covered} />
          <button
            type="button"
            title={`Show the ${pipeline ? 'board' : 'pipeline'} (V)`}
            aria-label={pipeline ? 'Board' : 'Pipeline'}
            onClick={() => onPipeline(!pipeline)}
            className="tk-icon size-[34px]"
          >
            <Icon name={pipeline ? 'lanes' : 'rows'} size={15} strokeWidth="1.5" />
          </button>
        </div>
      </div>
    </header>
  );
}

/** How many tickets each column has, as one bar and in words. */
function Spread({ counts }: { counts: Record<Board.ColumnId, number> }) {
  const columns = Board.COLUMNS.filter((c) => counts[c.id] > 0);
  if (!columns.length) return null;
  return (
    <div className="flex flex-col gap-[7px] max-[699px]:hidden">
      <div aria-hidden="true" className="flex h-1 gap-0.5">
        {columns.map((c) => (
          <span
            key={c.id}
            style={{ flexGrow: counts[c.id], background: c.color }}
            className="min-w-1 basis-0 rounded-sm transition-[flex-grow] duration-600"
          />
        ))}
      </div>
      <div className="text-muted flex justify-between gap-3 text-caption whitespace-nowrap">
        {columns.map((c) => (
          <span key={c.id} className="inline-flex items-center gap-[5px]">
            <i className="size-1.5 rounded-full" style={{ background: c.color }} />
            {counts[c.id]} {c.name.toLowerCase()}
          </span>
        ))}
      </div>
    </div>
  );
}

/** All, active, waiting for a person, or created by you. */
function ScopeSwitch({ tickets, filter, onFilter }: Filtering & { tickets: TicketSummary[] }) {
  const waiting: number = tickets.filter(Board.isWaiting).length;
  return (
    <div
      role="group"
      aria-label="Show"
      className="bg-panel2 inline-flex max-w-full gap-[3px] overflow-x-auto rounded-[7px] p-[3px] [scrollbar-width:none]"
    >
      {Board.SCOPES.map((scope) => (
        <button
          key={scope}
          type="button"
          aria-pressed={filter.scope === scope}
          onClick={() => onFilter((f) => ({ ...f, scope }))}
          className="text-muted hover:text-ink aria-pressed:bg-bg aria-pressed:text-ink h-7 flex-none rounded-[5px] px-2.5 text-[12.5px] font-medium whitespace-nowrap transition-colors duration-160 aria-pressed:[box-shadow:0_1px_2px_rgb(0_0_0/0.1)] dark:aria-pressed:bg-[#34343a]"
        >
          {SCOPE_LABEL[scope]}
          {scope === 'waiting' && waiting > 0 && (
            <span className="ml-1.5 font-mono text-(--tk-ask)">{waiting}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/** The board's search. "/" jumps to it; Escape clears it, and leaves it once it is empty. */
function Search({ filter, onFilter, covered }: Filtering & Covered) {
  const input = useRef<HTMLInputElement>(null);
  useShortcut('/', () => !covered && input.current?.focus());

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
    <label className="bg-panel2 text-muted flex h-[34px] w-[180px] flex-none items-center gap-2 rounded-[7px] pr-2 pl-2.5 max-[699px]:w-auto max-[699px]:flex-[1_1_200px]">
      <Icon name="search" size={13} />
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
        placeholder="Search"
        aria-label="Search tickets"
        className="placeholder:text-muted text-ink min-w-0 flex-1 bg-transparent outline-none"
      />
      <kbd aria-hidden="true" className="tk-kbd bg-bg! max-[699px]:hidden">
        /
      </kbd>
    </label>
  );
}

function useFacetText(): (facet: Board.Facet, value: string) => string {
  const nameOf = useNameOf();
  return (facet, value) => {
    if (facet === 'user') return nameOf(value);
    if (facet === 'priority') return capital(value);

    return value;
  };
}

interface Picked {
  facet: Board.Facet;
  value: string;
  /** What the value stands for, where the value alone does not say it. */
  title?: string;
}

/** What one picked value says. */
function ChipText({ facet, value, title }: Picked): ReactNode {
  const textOf = useFacetText();
  const text: string = textOf(facet, value);

  return (
    <>
      {facet === 'user' && 'By '}
      {text}
      {title && <span className="max-w-[150px] truncate">{title}</span>}
      {facet === 'priority' && ' priority'}
    </>
  );
}

/** The picked filters, each a click from gone. */
function FilterChips({ epics, filter, onFilter }: Filtering & { epics: TicketSummary[] }) {
  const textOf = useFacetText();
  const entries: [string, string][] = epics.map((t) => [t.key, t.title]);
  const titles: Map<string, string> = new Map(entries);
  const picked: Picked[] = Board.FACETS.flatMap((facet) =>
    filter[facet].map((value) => ({
      facet,
      value,
      ...(Board.isEpicFacet(facet) && { title: titles.get(value) }),
    })),
  );

  if (!picked.length && !filter.closed) return null;
  const chip: string =
    'bg-panel2 hover:text-ink inline-flex h-[26px] flex-none items-center gap-[7px] rounded-md pr-2 pl-2.5 text-[12.5px] font-medium whitespace-nowrap';

  return (
    <div className="flex h-[26px] w-0 min-w-0 flex-auto items-center gap-1.5">
      <div className="-m-1 flex min-w-0 gap-1.5 overflow-x-auto p-1 [scrollbar-width:none]">
        {picked.map(({ facet, value, title }) => (
          <button
            key={`${facet}:${value}`}
            type="button"
            className={chip}
            aria-label={`Remove the ${FACET_LABEL[facet]} filter ${[textOf(facet, value), title].filter(Boolean).join(' ')}`}
            title={title ?? value}
            onClick={() => onFilter((f) => Board.toggleFacet(f, facet, value))}
          >
            <ChipText facet={facet} value={value} title={title} />
            <Icon name="close" size={9} className="text-muted" />
          </button>
        ))}
        {filter.closed && (
          <button
            type="button"
            className={chip}
            aria-label="Hide closed tickets"
            onClick={() => onFilter((f) => ({ ...f, closed: false }))}
          >
            With closed
            <Icon name="close" size={9} className="text-muted" />
          </button>
        )}
      </div>
      <button
        type="button"
        className="text-muted hover:text-ink h-[26px] flex-none px-2 text-[12.5px]"
        onClick={() => onFilter(() => Board.NO_FILTER)}
      >
        Clear
      </button>
    </div>
  );
}

async function copyView(): Promise<void> {
  try {
    await navigator.clipboard.writeText(window.location.href);
    toast('Link copied.');
  } catch {
    toast('The browser did not let the link be copied. Copy the address instead.');
  }
}

/** Creator, tag, priority, risk, organization and closed tickets, in a popover that F opens too. */
function FilterMenu({
  tickets,
  filter,
  onFilter,
  covered,
}: Filtering & Covered & { tickets: TicketSummary[] }) {
  const [open, setOpen] = useState(false);
  const [close] = useState(() => () => setOpen(false));
  const box = useDismiss(open, close);
  const isOn: boolean = Board.filterCount(filter) > 0 || filter.closed;
  useShortcut('f', () => !covered && setOpen(!open));

  return (
    <div ref={box}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Filter"
        title="Filter (F)"
        onClick={() => setOpen(!open)}
        className={cx('tk-icon size-[34px]', (open || isOn) && 'bg-panel2 text-ink')}
      >
        <Icon name="narrow" size={15} strokeWidth="1.5" />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Filter the board"
          className="tk-pop animate-pop absolute top-full right-0 z-30 mt-2 flex max-h-[60dvh] w-[400px] max-w-[calc(100vw-32px)] flex-col gap-2 overflow-y-auto rounded-xl p-3 max-[699px]:right-auto max-[699px]:left-0"
        >
          {Board.MENU_FACETS.map((facet) => (
            <FacetGroup
              key={facet}
              facet={facet}
              tickets={tickets.filter((t) => filter.closed || !Board.isClosed(t))}
              filter={filter}
              onFilter={onFilter}
            />
          ))}
          <div className="border-line flex items-center gap-2 border-t pt-2">
            <button
              type="button"
              role="switch"
              aria-checked={filter.closed}
              onClick={() => onFilter((f) => ({ ...f, closed: !f.closed }))}
              className="inline-flex items-center gap-[9px] font-medium"
            >
              <span
                className={cx(
                  'flex h-4 w-7 rounded-full p-0.5 transition-colors duration-160',
                  filter.closed ? 'bg-ok justify-end' : 'bg-(--tk-faint)',
                )}
              >
                <i className="size-3 rounded-full bg-white" />
              </span>
              Show closed
            </button>
            <button
              type="button"
              onClick={() => void copyView()}
              className="tk-btn text-muted ml-auto h-7 px-2 text-[12.5px] font-normal"
            >
              Copy link to this view
            </button>
          </div>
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

/** One facet's values; any number can be picked. */
function FacetGroup({
  facet,
  tickets,
  filter,
  onFilter,
}: Filtering & { facet: Board.Facet; tickets: TicketSummary[] }) {
  const textOf = useFacetText();
  const counted: [string, number][] = Board.countBy(tickets, Board.FACET_VALUES[facet]);
  const counts: Map<string, number> = new Map(counted);
  const options: readonly string[] = FACET_OPTIONS[facet] ?? counted.map(([value]) => value);
  // NOTE: one organization narrows nothing, so it is offered only once the tickets have two.
  const isPointless: boolean = facet === 'org' && options.length < 2 && !filter.org.length;
  if (!options.length || isPointless) return null;
  return (
    <div
      role="group"
      aria-label={FACET_LABEL[facet]}
      className="grid grid-cols-[88px_minmax(0,1fr)] items-start"
    >
      <span className="text-muted leading-[26px] first-letter:uppercase">{FACET_LABEL[facet]}</span>
      <span className="flex flex-wrap gap-0.5">
        {options.map((value) => (
          <button
            key={value}
            type="button"
            title={facet === 'user' ? value : undefined}
            aria-pressed={filter[facet].includes(value)}
            onClick={() => onFilter((f) => Board.toggleFacet(f, facet, value))}
            className="bg-panel2 aria-pressed:bg-ink aria-pressed:text-bg inline-flex h-[26px] items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium transition-colors duration-160 hover:bg-(--tk-hover)"
          >
            {textOf(facet, value)}
            <span className="font-mono text-micro opacity-65">{counts.get(value) ?? 0}</span>
          </button>
        ))}
      </span>
    </div>
  );
}
