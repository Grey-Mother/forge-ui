import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useCan, useMe, useNameOf, useTicketSearch } from '../api/queries';
import type { Me } from '../api/types';
import type { TicketSummary } from '../api/types';
import * as Board from '../lib/board';
import { useBackdrop } from '../lib/dismiss';
import { editTicketDraft } from '../lib/drafts';
import { progressText } from '../lib/epics';
import { cx } from '../lib/format';
import { setPref, usePref } from '../lib/prefs';
import { partsOf, searchTickets } from '../lib/search';
import { MOD_KEY } from '../lib/shortcut';
import { ColumnIcon, Icon } from './ui';

interface Option {
  id: string;
  label: ReactNode;
  /** A second line, for what the label does not explain. */
  sub?: string;
  hint?: string;
  icon: ReactNode;
  run: () => void;
}

interface Group {
  name: string;
  count?: string;
  options: Option[];
}

const MAX_HITS: number = 8;
/** How many tickets show before anything is typed. */
const MAX_IDLE: number = 5;

/** The pages, each with other words people may look for it by. */
const PAGES = [
  { to: '/', name: 'Home', icon: 'home', also: 'cost time shipped' },
  { to: '/tickets', name: 'Board', icon: 'ticket', also: 'tickets kanban' },
  { to: '/tickets?view=pipeline', name: 'Pipeline', icon: 'pipeline', also: 'board view stations' },
  { to: '/artifacts', name: 'Artifacts', icon: 'artifact', also: 'designs plans files' },
  { to: '/agents', name: 'Agents', icon: 'agent', also: 'models prompts' },
  {
    to: '/members',
    name: 'Members',
    icon: 'people',
    also: 'people users roles invite',
    needs: 'users:manage',
  },
  {
    to: '/mcp-servers',
    name: 'MCP servers',
    icon: 'server',
    also: 'tools tokens agents',
    needs: 'mcp-servers:manage',
  },
  {
    to: '/settings',
    name: 'Settings',
    icon: 'settings',
    also: 'account name theme shortcuts token mcp',
  },
] as const;

const Marked = ({ text, words }: { text: string; words: string[] }) =>
  partsOf(text, words).map((part, i) =>
    i % 2 ? (
      <mark key={i} className="text-ink bg-transparent font-semibold">
        {part}
      </mark>
    ) : (
      part
    ),
  );

/** Every word is in the page's name, or starts one of its other words. */
const isPageFound = (name: string, also: string, words: string[]): boolean =>
  words.every(
    (word) =>
      name.toLowerCase().includes(word) || also.split(' ').some((other) => other.startsWith(word)),
  );

/** What the search offers for `q`, in groups; an option's place in them is its place for the keys. */
function useGroups(q: string): {
  groups: Group[];
  hits: number;
  read: ReturnType<typeof useTicketSearch>;
} {
  const read = useTicketSearch();
  const nameOf = useNameOf();
  const canWrite: boolean = useCan('tickets:write');
  const me: Me | undefined = useMe();
  const canDecide: boolean = useCan('gates:decide');
  const dark: boolean = usePref('theme') === 'dark';
  const navigate = useNavigate();
  const go = (to: string) => () => void navigate(to);
  const words: string[] = Board.wordsOf(q);
  const typed: string = q.trim();

  const ticketOption = (t: TicketSummary, byCreator: boolean = false): Option => {
    const column = Board.COLUMNS.find(({ id }) => id === Board.columnOf(t));
    const isOpenEpic: boolean = Board.isOpenEpic(t);
    const subs: string[] = [
      ...(isOpenEpic ? [progressText(t)] : []),
      ...(byCreator ? [`Created by ${nameOf(t.user_id)}`] : []),
    ];

    return {
      id: t.id,
      label: (
        <>
          <Marked text={t.title} words={words} />
          <span className="sr-only">, {isOpenEpic ? 'epic' : column?.name}</span>
        </>
      ),
      ...(subs.length && { sub: subs.join(' · ') }),
      hint: t.key,
      icon: isOpenEpic ? (
        <Icon name="rows" />
      ) : (
        column && <ColumnIcon id={column.id} color={column.color} />
      ),
      run: go(`/tickets/${t.id}`),
    };
  };
  const pages: Option[] = PAGES.filter(
    (page) => !('needs' in page) || me?.permissions.includes(page.needs),
  )
    .filter(({ name, also }) => isPageFound(name, also, words))
    .map(({ to, name, icon }) => ({
      id: name,
      label: <Marked text={name} words={words} />,
      icon: <Icon name={icon} />,
      run: go(to),
    }));
  const create = (title: string): Option => ({
    id: 'new',
    label: title ? `New ticket “${title}”` : 'New ticket',
    hint: title ? undefined : 'N',
    icon: <Icon name="plus" />,
    run: () => {
      // NOTE: a ticket already being written keeps its title.
      if (title) editTicketDraft((draft) => ({ ...draft, title: draft.title || title }));
      void navigate('/tickets?new');
    },
  });
  const themeName: string = dark ? 'Light mode' : 'Dark mode';
  const theme: Option = {
    id: 'theme',
    label: <Marked text={themeName} words={words} />,
    icon: <Icon name={dark ? 'sun' : 'moon'} />,
    run: () => setPref('theme', dark ? 'light' : 'dark'),
  };

  if (!typed) {
    const { tickets } = read;
    const needs: TicketSummary[] = canDecide ? tickets.filter((t) => t.gate) : [];
    const recent: TicketSummary[] = tickets
      .filter((t) => !needs.includes(t))
      .toSorted((a, b) => b.modified.localeCompare(a.modified))
      .slice(0, Math.max(0, MAX_IDLE - needs.length));
    const groups: Group[] = [
      {
        name: 'Needs approval',
        count: String(needs.length),
        options: needs.slice(0, MAX_IDLE).map((t) => ticketOption(t)),
      },
      {
        name: 'Recent',
        count: `${tickets.length} ${tickets.length === 1 ? 'ticket' : 'tickets'} in all`,
        options: recent.map((t) => ticketOption(t)),
      },
      { name: 'Actions', options: canWrite ? [create(''), theme] : [theme] },
      { name: 'Go to', options: pages },
    ];

    return { groups, hits: 0, read };
  }

  const found = searchTickets(read.tickets, typed, nameOf);
  const hits: Option[] = found
    .slice(0, MAX_HITS)
    .map(({ ticket, byCreator }) => ticketOption(ticket, byCreator));
  if (found.length > MAX_HITS)
    hits.push({
      id: 'all',
      label: `See all ${found.length} on the board`,
      icon: <Icon name="arrow" />,
      run: go(`/tickets?${new URLSearchParams({ q: typed, closed: '1' })}`),
    });
  const actions: Option[] = isPageFound(themeName, 'theme', words) ? [theme] : [];
  const elsewhere: Group[] = [
    { name: 'Go to', options: pages },
    { name: 'Actions', options: canWrite ? [...actions, create(typed)] : actions },
  ];
  const start: string = typed.toLowerCase();
  const isNamed: boolean = PAGES.some(({ name }) => name.toLowerCase().startsWith(start));
  const inTitle: boolean = found.some(({ ticket }) => ticket.title.toLowerCase().includes(start));
  const tickets: Group = { name: 'Tickets', options: hits };
  const [goTo, act] = elsewhere as [Group, Group];
  const groups: Group[] = isNamed && !inTitle ? [goTo, tickets, act] : [tickets, goTo, act];

  return { groups, hits: found.length, read };
}

const Skeleton = () => (
  <div role="status" aria-label="Loading tickets" className="grid gap-4 px-2.5 py-3">
    {[62, 48, 70].map((width) => (
      <span key={width} className="orbit-sk h-3 rounded" style={{ width: `${width}%` }} />
    ))}
  </div>
);

/** ⌘K anywhere: jump to a ticket or a page, or start something, from one search box. */
export function CommandBar({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const { groups, hits, read } = useGroups(q);
  const shown: Group[] = groups.filter(({ options }) => options.length);
  const options: Option[] = shown.flatMap((group) => group.options);
  const current: number = Math.min(at, options.length - 1);
  const active: Option | undefined = options[current];
  const backdrop = useBackdrop(onClose);
  const nothing: boolean =
    !!q.trim() &&
    !read.loading &&
    !read.failed &&
    !hits &&
    !shown.some(({ name }) => name === 'Go to');

  useEffect(() => {
    // NOTE: unmounting an open dialog does not give the focus back.
    const opener = document.activeElement;
    ref.current?.showModal();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView?.({ block: 'nearest' });
  }, [current, q]);

  const pick = (option?: Option) => {
    if (!option) return;
    onClose();
    option.run();
  };

  return (
    // NOTE: the native dialog gives focus trapping and Escape.
    <dialog
      ref={ref}
      aria-label="Search forge"
      onClose={onClose}
      {...backdrop}
      className="mt-24 max-h-[min(640px,calc(100dvh-120px))] w-[min(620px,94vw)] flex-col overflow-hidden !rounded-[14px] open:flex max-sm:m-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-screen max-sm:max-w-none max-sm:!rounded-none"
    >
      <div className="border-line flex shrink-0 items-center gap-3 border-b px-4">
        <Icon name="search" size={16} className="text-soft shrink-0" />
        <input
          // It opens on ⌘K for this field alone.
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            const step: number | undefined = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (step && options.length) {
              e.preventDefault();
              setAt((current + step + options.length) % options.length);
            }
            if (e.key === 'Enter') pick(active);
          }}
          role="combobox"
          aria-expanded="true"
          aria-controls="command-list"
          aria-activedescendant={active && `cmd-${active.id}`}
          aria-label="Search"
          placeholder="Search tickets, pages and actions…"
          autoComplete="off"
          spellCheck={false}
          className="placeholder:text-soft h-14 min-w-0 flex-1 bg-transparent text-subtitle outline-none"
        />
        <button type="button" onClick={onClose} className="btn btn-sm sm:hidden">
          Close
        </button>
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto p-2">
        {read.loading && <Skeleton />}
        {read.failed && (
          <div role="alert" className="flex items-center gap-3 px-2.5 py-3 text-body">
            <span className="flex-1">Can’t show tickets right now</span>
            <button type="button" className="btn btn-sm" onClick={read.retry}>
              Try again
            </button>
          </div>
        )}
        {nothing && (
          <div role="status" className="px-2.5 py-5">
            <p className="font-medium [overflow-wrap:anywhere]">Nothing matches “{q.trim()}”</p>
            <p className="text-muted mt-1 text-body">Maybe it’s your next ticket.</p>
          </div>
        )}
        <div id="command-list" role="listbox" aria-label="Results">
          {shown.map((group) => (
            <div key={group.name} role="group" aria-label={group.name} className="pb-1">
              <div
                aria-hidden="true"
                className="text-muted flex justify-between px-2.5 pt-2.5 pb-1.5 text-caption font-medium"
              >
                <span>{group.name}</span>
                <span className="font-mono">{group.count}</span>
              </div>
              {group.options.map((option) => (
                // The keys work from the field, which keeps the focus.
                // eslint-disable-next-line jsx-a11y/click-events-have-key-events
                <div
                  key={option.id}
                  id={`cmd-${option.id}`}
                  role="option"
                  aria-selected={option === active}
                  tabIndex={-1}
                  // NOTE: a list that scrolls under a still pointer must not take the highlight.
                  onPointerMove={(e) =>
                    (e.movementX || e.movementY) && setAt(options.indexOf(option))
                  }
                  onClick={() => pick(option)}
                  className={cx(
                    'flex min-h-9.5 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1 text-body',
                    option === active && 'bg-panel2',
                  )}
                >
                  <span className="text-muted grid w-4 shrink-0 place-items-center">
                    {option.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{option.label}</span>
                    {option.sub && (
                      <span className="text-muted block truncate text-caption">{option.sub}</span>
                    )}
                  </span>
                  {option.hint && (
                    <span className="text-muted shrink-0 font-mono text-caption">
                      {option.hint}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="border-line text-muted flex shrink-0 gap-4 border-t px-4 py-2 text-caption max-sm:hidden">
        <span>↑ ↓ move</span>
        <span>↵ select</span>
        <span className="ml-auto">{MOD_KEY} K anywhere</span>
      </div>
    </dialog>
  );
}
