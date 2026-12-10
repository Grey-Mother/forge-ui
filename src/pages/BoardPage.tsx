import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { useList, useUpdate } from '../api/queries';
import type { ColumnId, Ticket } from '../api/types';
import { COLUMN_IDS } from '../api/types';
import { TicketCard, type TicketCardProps } from '../components/TicketCard';
import { useTicketDialogs } from '../components/useTicketDialogs';
import { Avatar, ColumnIcon, Empty, Icon, PageHeader } from '../components/ui';
import {
  COLUMNS,
  columnName,
  columnOf,
  dropPatches,
  matchesFilter,
  moveInColumns,
  ticketKey,
  toColumns,
  type ColumnMap,
  type TicketFilter,
} from '../lib/board';
import { cx } from '../lib/format';

const isColumnId = (id: string): id is ColumnId => (COLUMN_IDS as readonly string[]).includes(id);
const CARD = 'bg-panel shadow-card rounded-[10px] px-3 pt-3 pb-2.5 text-left';

function SortableCard({ onOpen, ...card }: TicketCardProps & { onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: card.ticket.id,
  });
  const key = ticketKey(card.ticket);
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      role="button"
      tabIndex={0}
      aria-label={`${key ? `${key} ` : ''}${card.ticket.title}. Enter opens it, Space picks it up to move.`}
      onClick={onOpen}
      onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'Enter' && e.target === e.currentTarget) return onOpen();
        listeners?.onKeyDown?.(e);
      }}
      className={cx(
        CARD,
        'hover:shadow-lift animate-pop cursor-grab touch-none transition-shadow duration-300',
        isDragging && 'opacity-30',
      )}
    >
      <TicketCard {...card} />
    </div>
  );
}

function Column({
  id,
  count,
  total,
  toApprove,
  dragging,
  onNew,
  children,
  ids,
}: {
  id: ColumnId;
  count: number;
  total: number;
  toApprove: number;
  dragging: boolean;
  onNew: () => void;
  children: React.ReactNode;
  ids: string[];
}) {
  const column = COLUMNS.find((c) => c.id === id)!;
  const { setNodeRef } = useDroppable({ id });
  return (
    <section
      aria-label={column.name}
      className="border-line flex min-h-[60vh] flex-col border-r px-3 pt-3 pb-5 transition-colors last:border-r-0 w-[290px] shrink-0 @[1180px]:w-auto"
      style={
        dragging ? { background: `color-mix(in srgb, ${column.color} 6%, transparent)` } : undefined
      }
    >
      <header className="flex items-center gap-2 px-0.5 pb-3">
        <ColumnIcon id={id} color={column.color} />
        <h2 className="text-sm font-medium tracking-tight">{column.name}</h2>
        <span className="label tabular-nums">{count === total ? count : `${count}/${total}`}</span>
        {toApprove > 0 && (
          <span className="text-claude font-mono text-[11px]">{toApprove} to approve</span>
        )}
        <button
          type="button"
          onClick={onNew}
          aria-label={`New ticket in ${column.name}`}
          className="text-soft hover:text-ink hover:bg-panel2 ml-auto grid size-7 place-items-center rounded-lg"
        >
          <Icon name="plus" />
        </button>
      </header>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <div ref={setNodeRef} className="flex flex-1 flex-col gap-2.5">
          {children}
        </div>
      </SortableContext>
    </section>
  );
}

export function Component() {
  const tickets = useList('tickets');
  const comments = useList('planComments');
  const people = useList('people');
  const parts = useList('parts');
  const update = useUpdate('tickets');
  const { openTicket, openPlan, isOpen, dialogs } = useTicketDialogs();
  const [filter, setFilter] = useState<TicketFilter>({});
  const [preview, setPreview] = useState<ColumnMap | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const byId = new Map(tickets.map((t) => [t.id, t]));
  const visible = tickets.filter((t) => matchesFilter(t, filter));
  const base = toColumns(visible);
  const columns = preview ?? base;
  const partColor = (name?: string) => parts.find((p) => p.name === name)?.color;
  const count = (col: ColumnId) => tickets.filter((t) => t.col === col).length;
  const done = count('done');
  const filtered = !!(filter.who || filter.part || filter.q);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    // Enter opens a card, so only Space picks it up.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  );

  // N starts a new ticket, unless you are typing or a dialog is open.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey || isOpen) return;
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '')) return;
      e.preventDefault();
      openTicket({ who: filter.who, part: filter.part });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, openTicket, filter.who, filter.part]);

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return;
    const id = String(active.id);
    const overId = String(over.id);
    setPreview((prev) => {
      const map = prev ?? base;
      const from = columnOf(map, id);
      const to = isColumnId(overId) ? overId : columnOf(map, overId);
      // Within a column the sortable list shows the gap itself; only a change of column needs us.
      if (!from || !to || from === to) return prev;
      const overIndex = map[to].indexOf(overId);
      const top = active.rect.current.translated?.top ?? 0;
      const below = top > over.rect.top + over.rect.height / 2 ? 1 : 0;
      return moveInColumns(map, id, to, overIndex < 0 ? map[to].length : overIndex + below);
    });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const id = String(active.id);
    let map = preview ?? base;
    const col = columnOf(map, id);
    const overIndex = over && col ? map[col].indexOf(String(over.id)) : -1;
    if (col && overIndex >= 0) map = moveInColumns(map, id, col, overIndex);
    for (const { id: ticketId, patch } of dropPatches(tickets, base, map, id))
      update.mutate({
        id: ticketId,
        patch: ticketId === id ? { ...patch, updatedAt: Date.now() } : patch,
      });
    setPreview(null);
    setActiveId(null);
  };

  const cardProps = (ticket: Ticket): TicketCardProps => ({
    ticket,
    partColor: partColor(ticket.part),
    comments,
    people,
    onPlan: () => openPlan(ticket.id),
    onAssign: (who) => update.mutate({ id: ticket.id, patch: { who, updatedAt: Date.now() } }),
  });
  const title = (id: string | number) => byId.get(String(id))?.title ?? 'ticket';
  const active = activeId ? byId.get(activeId) : undefined;
  const activeCol = activeId ? columnOf(columns, activeId) : undefined;

  return (
    <>
      <PageHeader
        title="Who's building"
        accent="what."
        lede={
          <>
            Backlog → Plan: the plan agent drafts, you approve → Build: <code>/forge</code> builds,
            reviews and opens the PR.
          </>
        }
      >
        <span className="label tabular-nums">
          {tickets.length
            ? `${done}/${tickets.length} done · ${Math.round((done / tickets.length) * 100)}%`
            : 'no tickets yet · press N'}
        </span>
      </PageHeader>
      <div className="px-6 pb-8">
        <section aria-label="Ticket board" className="panel @container">
          <div className="border-line flex flex-wrap items-center gap-x-3.5 gap-y-2.5 border-b px-3.5 py-3">
            <button
              type="button"
              className="btn btn-pri"
              onClick={() => openTicket({ who: filter.who, part: filter.part })}
            >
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
            <div role="group" aria-label="Filter by person" className="flex gap-1.5">
              {people.map((p) => {
                const open = tickets.filter((t) => t.who === p.name && t.col !== 'done').length;
                const on = filter.who === p.name;
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    title={p.name}
                    aria-label={`Show ${p.name}'s tickets, ${open} open`}
                    onClick={() => setFilter({ ...filter, who: on ? undefined : p.name })}
                    className={cx(
                      'relative rounded-full transition-shadow',
                      on && 'ring-ink ring-2 ring-offset-2 ring-offset-(--color-panel)',
                    )}
                  >
                    <Avatar name={p.name} size={28} />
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
            <div role="group" aria-label="Filter by part" className="flex flex-wrap gap-1.5">
              {parts.map((p) => {
                const on = filter.part === p.name;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className="chip"
                    aria-pressed={on}
                    onClick={() => setFilter({ ...filter, part: on ? undefined : p.name })}
                  >
                    <i className="size-1.5 rounded-full" style={{ background: p.color }} />
                    {p.name}
                  </button>
                );
              })}
            </div>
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
          <DndContext
            sensors={sensors}
            collisionDetection={closestCorners}
            onDragStart={({ active }) => setActiveId(String(active.id))}
            onDragOver={onDragOver}
            onDragEnd={onDragEnd}
            onDragCancel={() => {
              setPreview(null);
              setActiveId(null);
            }}
            accessibility={{
              screenReaderInstructions: {
                draggable:
                  'To move a ticket, press Space, use the arrow keys to move it within or between columns, and press Space again to drop it. Escape cancels.',
              },
              announcements: {
                onDragStart: ({ active }) => `Picked up ${title(active.id)}.`,
                onDragOver: ({ active }) => {
                  const col = columnOf(columns, String(active.id));
                  return col
                    ? `${title(active.id)} is over ${columnName(col)}, position ${columns[col].indexOf(String(active.id)) + 1} of ${columns[col].length}.`
                    : undefined;
                },
                onDragEnd: ({ active }) => {
                  const col = columnOf(columns, String(active.id));
                  return `Dropped ${title(active.id)}${col ? ` in ${columnName(col)}` : ''}.`;
                },
                onDragCancel: ({ active }) =>
                  `Move cancelled. ${title(active.id)} is back where it was.`,
              },
            }}
          >
            <div className="flex overflow-x-auto @[1180px]:grid @[1180px]:grid-cols-5">
              {COLUMNS.map((c) => {
                const ids = columns[c.id];
                const all = tickets.filter((t) => t.col === c.id);
                return (
                  <Column
                    key={c.id}
                    id={c.id}
                    ids={ids}
                    count={ids.length}
                    total={preview ? ids.length : all.length}
                    toApprove={
                      c.id === 'plan'
                        ? all.filter((t) => t.plan && t.planState !== 'running').length
                        : 0
                    }
                    dragging={activeCol === c.id}
                    onNew={() => openTicket({ col: c.id, who: filter.who, part: filter.part })}
                  >
                    {ids.map((id) => {
                      const ticket = byId.get(id);
                      return (
                        ticket && (
                          <SortableCard
                            key={id}
                            {...cardProps(ticket)}
                            onOpen={() => openTicket({ ticket })}
                          />
                        )
                      );
                    })}
                    {!ids.length && (
                      <Empty>
                        {all.length && filtered
                          ? 'Nothing matches the filter'
                          : 'No tickets here yet'}
                      </Empty>
                    )}
                  </Column>
                );
              })}
            </div>
            <DragOverlay>
              {active && (
                <div className={cx(CARD, 'shadow-lift rotate-1 cursor-grabbing')}>
                  <TicketCard {...cardProps(active)} />
                </div>
              )}
            </DragOverlay>
          </DndContext>
        </section>
      </div>
      {dialogs}
    </>
  );
}
