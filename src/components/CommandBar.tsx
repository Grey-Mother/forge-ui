import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useCan, useTicketsQuietly } from '../api/queries';
import type { TicketSummary } from '../api/types';
import { matchesFilter } from '../lib/board';
import { cx } from '../lib/format';
import { getPref, setPref } from '../lib/prefs';
import { Icon, StatusIcon } from './ui';

interface Command {
  id: string;
  group: 'Tickets' | 'Go to' | 'Do';
  label: ReactNode;
  hint?: string;
  icon: ReactNode;
  run: () => void;
}

const MAX_TICKETS = 8;

/** ⌘K anywhere: jump to a ticket or a page, or start something, from one search box. */
export function CommandBar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const tickets: TicketSummary[] = useTicketsQuietly();
  const canWrite: boolean = useCan('tickets:write');
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const commands: Command[] = useMemo(() => {
    const go = (to: string) => () => navigate(to);
    const found = tickets
      .filter((t) => matchesFilter(t, { q }))
      .slice(0, q ? MAX_TICKETS : 5)
      .map<Command>((t) => ({
        id: t.id,
        group: 'Tickets',
        label: (
          <>
            <span className="text-soft mr-2 font-mono text-micro">{t.key}</span>
            {t.title}
          </>
        ),
        hint: `by ${t.user_id}`,
        icon: <StatusIcon status={t.status} />,
        run: go(`/tickets/${t.id}`),
      }));
    const dark: boolean = getPref('theme') === 'dark';
    const rest: Command[] = [
      ...(canWrite
        ? [
            {
              id: 'new',
              group: 'Do',
              label: 'New ticket',
              hint: 'N',
              icon: <Icon name="plus" />,
              run: go('/?new'),
            } as const,
          ]
        : []),
      {
        id: 'theme',
        group: 'Do',
        label: dark ? 'Light mode' : 'Dark mode',
        icon: <Icon name={dark ? 'sun' : 'moon'} />,
        run: () => setPref('theme', dark ? 'light' : 'dark'),
      },
      { id: 'board', group: 'Go to', label: 'Board', icon: <Icon name="board" />, run: go('/') },
      {
        id: 'pipeline',
        group: 'Go to',
        label: 'Board · pipeline view',
        icon: <Icon name="pipeline" />,
        run: go('/?view=pipeline'),
      },
      {
        id: 'tickets',
        group: 'Go to',
        label: 'Tickets',
        icon: <Icon name="ticket" />,
        run: go('/tickets'),
      },
      {
        id: 'artifacts',
        group: 'Go to',
        label: 'Artifacts',
        icon: <Icon name="artifact" />,
        run: go('/artifacts'),
      },
      {
        id: 'agents',
        group: 'Go to',
        label: 'Agents',
        icon: <Icon name="agent" />,
        run: go('/agents'),
      },
      {
        id: 'people',
        group: 'Go to',
        label: 'People',
        icon: <Icon name="people" />,
        run: go('/people'),
      },
      {
        id: 'settings',
        group: 'Go to',
        label: 'Settings',
        icon: <Icon name="settings" />,
        run: go('/settings'),
      },
    ];
    const needle: string = q.trim().toLowerCase();
    const named = rest.filter((c) => !needle || String(c.label).toLowerCase().includes(needle));
    return [...found, ...named];
  }, [tickets, q, navigate, canWrite]);

  const pick = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  const groups = (['Tickets', 'Do', 'Go to'] as const)
    .map((g) => [g, commands.filter((c) => c.group === g)] as const)
    .filter(([, list]) => list.length);
  const index = (c: Command): number => commands.indexOf(c);
  const current: number = Math.min(at, commands.length - 1);

  return (
    // NOTE: the native dialog gives focus trapping, Escape and the backdrop.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-label="Search forge"
      onClose={() => {
        onClose();
        setQ('');
        setAt(0);
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="mt-[12vh] w-[min(620px,94vw)] overflow-hidden"
    >
      <div className="border-line flex items-center gap-3 border-b px-4">
        <Icon name="search" size={16} className="text-soft shrink-0" />
        <input
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const step: number = e.key === 'ArrowDown' ? 1 : -1;
              setAt((current + step + commands.length) % Math.max(commands.length, 1));
            }
            if (e.key === 'Enter') pick(commands[current]);
          }}
          role="combobox"
          aria-expanded="true"
          aria-controls="command-list"
          aria-activedescendant={commands[current] ? `cmd-${commands[current].id}` : undefined}
          placeholder="Search tickets, pages and actions…"
          className="placeholder:text-soft h-14 min-w-0 flex-1 bg-transparent text-subtitle outline-none"
        />
        <kbd className="border-line text-soft rounded border px-1.5 font-mono text-micro">esc</kbd>
      </div>
      <div id="command-list" role="listbox" className="max-h-[min(60vh,440px)] overflow-y-auto p-2">
        {groups.map(([group, list]) => (
          <div key={group} role="group" aria-label={group} className="pb-1">
            <div className="label px-2.5 pt-2 pb-1.5">{group}</div>
            {list.map((c) => {
              const on: boolean = index(c) === current;
              return (
                <div
                  key={c.id}
                  id={`cmd-${c.id}`}
                  role="option"
                  aria-selected={on}
                  tabIndex={-1}
                  onMouseMove={() => setAt(index(c))}
                  onClick={() => pick(c)}
                  onKeyDown={(e) => e.key === 'Enter' && pick(c)}
                  className={cx(
                    'flex h-9 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-body transition-colors',
                    on ? 'bg-panel2 text-ink' : 'text-muted',
                  )}
                >
                  <span className="grid w-4 shrink-0 place-items-center">{c.icon}</span>
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  {c.hint && <span className="label shrink-0">{c.hint}</span>}
                  {on && <Icon name="corner" size={12} className="text-soft shrink-0" />}
                </div>
              );
            })}
          </div>
        ))}
        {!commands.length && (
          <p className="label px-2.5 py-8 text-center">Nothing in forge matches “{q}”</p>
        )}
      </div>
      <div className="border-line label flex gap-4 border-t px-4 py-2">
        <span>↑↓ move</span>
        <span>↵ open</span>
        <span className="ml-auto">⌘K anywhere</span>
      </div>
    </dialog>
  );
}
