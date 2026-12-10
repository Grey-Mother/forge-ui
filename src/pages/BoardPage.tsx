import { useEffect, useState } from 'react';
import { useTickets } from '../api/queries';
import { NewTicketDialog } from '../components/NewTicketDialog';
import { TicketCard } from '../components/TicketCard';
import { Avatar, ColumnIcon, Empty, Icon, PageHeader, Tag } from '../components/ui';
import {
  COLUMNS,
  columnOf,
  countBy,
  isClosed,
  matchesFilter,
  type TicketFilter,
} from '../lib/board';
import { cx } from '../lib/format';

export function Component() {
  const tickets = useTickets();
  const [filter, setFilter] = useState<TicketFilter>({});
  const [showClosed, setShowClosed] = useState(false);
  const [creating, setCreating] = useState(false);

  // N starts a new ticket, unless you are typing or a dialog is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '')) return;
      e.preventDefault();
      setCreating(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const closed = tickets.filter(isClosed).length;
  const onBoard = tickets.filter((t) => showClosed || !isClosed(t));
  const shown = onBoard.filter((t) => matchesFilter(t, filter));
  const filtered = shown.length !== onBoard.length;
  const count = (id: string) => onBoard.filter((t) => columnOf(t) === id).length;
  const done = count('done');

  return (
    <>
      <PageHeader
        title="Who's building"
        accent="what."
        lede="Forge moves a ticket from column to column as its agents plan, build and review it. A ticket that needs a person waits where it is."
      >
        <span className="label tabular-nums">
          {onBoard.length
            ? `${done}/${onBoard.length} done · ${Math.round((done / onBoard.length) * 100)}%`
            : 'no tickets yet · press N'}
        </span>
      </PageHeader>
      <div className="px-6 pb-8">
        <section aria-label="Ticket board" className="panel @container">
          <div className="border-line flex flex-wrap items-center gap-x-3.5 gap-y-2.5 border-b px-3.5 py-3">
            <button type="button" className="btn btn-pri" onClick={() => setCreating(true)}>
              <Icon name="plus" />
              New ticket
              <kbd className="border-bg/30 text-bg/70 rounded border px-1 font-mono text-[10px]">
                N
              </kbd>
            </button>
            <label className="field flex h-9 items-center gap-2 py-0">
              <Icon name="search" className="text-soft" />
              <input
                value={filter.q ?? ''}
                onChange={(e) => setFilter({ ...filter, q: e.target.value })}
                type="search"
                placeholder="Search tickets"
                aria-label="Search tickets"
                className="placeholder:text-soft w-36 bg-transparent outline-none"
              />
            </label>
            <div role="group" aria-label="Filter by owner" className="flex gap-1.5">
              {countBy(tickets, (t) => [t.user_id]).map(([user]) => {
                const open = tickets.filter(
                  (t) => t.user_id === user && t.status !== 'done' && !isClosed(t),
                ).length;
                const on = filter.user === user;
                return (
                  <button
                    key={user}
                    type="button"
                    aria-pressed={on}
                    title={user}
                    aria-label={`Show ${user}'s tickets, ${open} open`}
                    onClick={() => setFilter({ ...filter, user: on ? undefined : user })}
                    className={cx(
                      'relative rounded-full transition-shadow',
                      on && 'ring-ink ring-2 ring-offset-2 ring-offset-(--color-panel)',
                    )}
                  >
                    <Avatar name={user} size={28} />
                    {open > 0 && (
                      <span className="bg-panel text-muted shadow-card absolute -top-1.5 -right-1.5 grid h-[15px] min-w-[15px] place-items-center rounded-full px-0.5 font-mono text-[9.5px]">
                        {open}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <span className="bg-line h-5 w-px" />
            <div role="group" aria-label="Filter by tag" className="flex flex-wrap gap-1.5">
              {countBy(tickets, (t) => t.tags)
                .slice(0, 8)
                .map(([tag]) => {
                  const on = filter.tag === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      className="chip"
                      aria-pressed={on}
                      onClick={() => setFilter({ ...filter, tag: on ? undefined : tag })}
                    >
                      <Tag name={tag} />
                    </button>
                  );
                })}
            </div>
            {closed > 0 && (
              <button
                type="button"
                className="chip"
                aria-pressed={showClosed}
                title="Cancelled, failed and rolled back tickets"
                onClick={() => setShowClosed(!showClosed)}
              >
                {closed} closed
              </button>
            )}
            <div className="ml-auto grid min-w-52 gap-1.5 max-xl:ml-0 max-xl:basis-full">
              <div className="bg-panel2 flex h-1.5 gap-0.5 overflow-hidden rounded-full">
                {COLUMNS.map((c) => (
                  <span
                    key={c.id}
                    style={{ flex: count(c.id), background: c.color }}
                    className="transition-[flex] duration-500"
                  />
                ))}
              </div>
              <div className="label flex flex-wrap gap-x-3.5 gap-y-1">
                {COLUMNS.map((c) => (
                  <span key={c.id}>
                    <i
                      className="mr-1.5 inline-block size-2 rounded-full"
                      style={{ background: c.color }}
                    />
                    {count(c.id)} {c.name.toLowerCase()}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="flex overflow-x-auto @[1180px]:grid @[1180px]:grid-cols-5">
            {COLUMNS.map((c) => {
              const cards = shown.filter((t) => columnOf(t) === c.id);
              const waiting = cards.filter((t) => t.status === 'waiting').length;
              return (
                <section
                  key={c.id}
                  aria-label={c.name}
                  className="border-line flex w-[290px] shrink-0 flex-col gap-2.5 border-r p-2.5 last:border-r-0 @[1180px]:w-auto"
                >
                  <header className="flex h-8 items-center gap-2 px-1.5">
                    <ColumnIcon id={c.id} color={c.color} />
                    <h2 className="text-sm font-medium">{c.name}</h2>
                    <span className="label tabular-nums">
                      {filtered ? `${cards.length}/${count(c.id)}` : cards.length}
                    </span>
                    {waiting > 0 && (
                      <span className="text-human font-mono text-[11px]">
                        {waiting} {waiting === 1 ? 'needs' : 'need'} a person
                      </span>
                    )}
                  </header>
                  {cards.map((t) => (
                    <TicketCard key={t.id} ticket={t} />
                  ))}
                  {!cards.length && (
                    <Empty>
                      {count(c.id) && filtered ? 'Nothing matches the filter' : 'No tickets here'}
                    </Empty>
                  )}
                </section>
              );
            })}
          </div>
        </section>
      </div>
      {creating && <NewTicketDialog onClose={() => setCreating(false)} />}
    </>
  );
}
