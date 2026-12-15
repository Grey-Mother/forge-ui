import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  useEffect,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router';
import { useTicketAction, useTickets, type TicketChange } from '../api/queries';
import type { TicketSummary } from '../api/types';
import { ConfirmMergeDialog } from '../components/ConfirmMergeDialog';
import { NewTicketDialog } from '../components/NewTicketDialog';
import { TicketCard } from '../components/TicketCard';
import { Avatar, ColumnIcon, Empty, Icon, PageHeader, Tag } from '../components/ui';
import * as Board from '../lib/board';
import { cx } from '../lib/format';
import { toast } from '../lib/toast';

const CARD = 'bg-panel shadow-card rounded-[10px] px-3 pt-3 pb-2.5';
/** How far the pointer travels before a press becomes a drag, so a click still opens the card. */
const DRAG_DISTANCE_PX = 6;

const isEnter = (e: ReactKeyboardEvent): boolean => e.key === 'Enter';

const isWaiting = (t?: Pick<TicketSummary, 'status'>): boolean => t?.status === 'waiting';

function SortableCard({ ticket }: { ticket: TicketSummary }) {
  const navigate = useNavigate();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: ticket.id,
  });
  const open = () => void navigate(`/tickets/${ticket.id}`);
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      role="button"
      tabIndex={0}
      aria-label={`${ticket.key} ${ticket.title}. Enter opens it, Space picks it up to move.`}
      onClick={open}
      onKeyDown={(e: ReactKeyboardEvent<HTMLDivElement>) => {
        if (isEnter(e) && e.target === e.currentTarget) return open();
        listeners?.onKeyDown?.(e);
      }}
      className={cx(
        CARD,
        'hover:shadow-lift animate-pop cursor-grab touch-none transition-shadow duration-300',
        isWaiting(ticket) && 'ring-human/50 ring-1',
        isDragging && 'opacity-30',
      )}
    >
      <TicketCard ticket={ticket} />
    </div>
  );
}

/** How a column looks while a ticket is dragged: where it can go, and where it cannot. */
type DropState = 'idle' | 'target' | 'home' | 'refused';

const DROP_CLASS: Record<DropState, string> = {
  idle: '',
  target: 'outline-human/60 outline-2 -outline-offset-2 outline-dashed',
  home: '',
  refused: 'opacity-45',
};

const DROP_TINT: Record<DropState, boolean> = {
  idle: false,
  target: true,
  home: true,
  refused: false,
};

function Column({
  column,
  ids,
  drop,
  header,
  children,
}: {
  column: (typeof Board.COLUMNS)[number];
  ids: string[];
  drop: DropState;
  header: ReactNode;
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: column.id });
  return (
    <section
      aria-label={column.name}
      className={cx(
        'border-line flex w-[290px] shrink-0 flex-col gap-2.5 border-r p-2.5 transition-[opacity,background-color] last:border-r-0 @[1180px]:w-auto',
        DROP_CLASS[drop],
      )}
      style={
        DROP_TINT[drop]
          ? { background: `color-mix(in srgb, ${column.color} 7%, transparent)` }
          : undefined
      }
    >
      {header}
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <div ref={setNodeRef} className="flex min-h-24 flex-1 flex-col gap-2.5">
          {children}
        </div>
      </SortableContext>
    </section>
  );
}

/** What the drag is over: what is under the pointer, else (keyboard) the closest corners. */
const collision: CollisionDetection = (args) => {
  const under: ReturnType<CollisionDetection> = pointerWithin(args);
  // NOTE: closestCorners alone lets a short card in the next column beat a tall empty column under the pointer.
  const over: ReturnType<CollisionDetection> = under.length ? under : closestCorners(args);

  return over;
};

/** The columns while the dragged ticket hovers over another column that can hold it. */
function previewOver(
  map: Board.ColumnMap,
  ticket: TicketSummary,
  { active, over }: DragOverEvent,
): Board.ColumnMap {
  const overId: string = String(over?.id ?? '');
  const from: Board.ColumnId | undefined = Board.columnIn(map, ticket.id);
  const to: Board.ColumnId | undefined = Board.columnAt(map, overId);
  // NOTE: within a column the sortable list shows the gap itself; only a change of column needs us.
  if (!over || !from || !to || from === to || !Board.canHold(ticket, to)) return map;
  const overIndex: number = map[to].indexOf(overId);
  const top: number = active.rect.current.translated?.top ?? 0;
  const below: number = top > over.rect.top + over.rect.height / 2 ? 1 : 0;
  const index: number = overIndex < 0 ? map[to].length : overIndex + below;
  const next: Board.ColumnMap = Board.moveInColumns(map, ticket.id, to, index);

  return next;
}

/** The columns once the ticket is let go on `overId`: at that card's place in its own column. */
function settleOn(map: Board.ColumnMap, id: string, overId: string): Board.ColumnMap {
  const column: Board.ColumnId | undefined = Board.columnIn(map, id);
  const overIndex: number = column ? map[column].indexOf(overId) : -1;
  if (!column || overIndex < 0) return map;
  const settled: Board.ColumnMap = Board.moveInColumns(map, id, column, overIndex);

  return settled;
}

/** Why a drop on `overId` is refused, or nothing when the ticket may land there. */
function refusalOf(
  map: Board.ColumnMap,
  ticket: TicketSummary,
  overId: string,
): string | undefined {
  const column: Board.ColumnId | undefined = Board.columnAt(map, overId);
  if (!column || Board.canHold(ticket, column)) return undefined;
  const refusal: string = `${ticket.key} cannot go to ${Board.columnName(column)}. ${Board.moveHint(ticket)}`;

  return refusal;
}

/** Drag and drop on the board: the preview while dragging, and what a drop asks forge. */
function useBoardDrag(tickets: TicketSummary[], shown: TicketSummary[]) {
  const act = useTicketAction();
  const [preview, setPreview] = useState<Board.ColumnMap | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  // NOTE: a drop on Done merges, so it waits here until the person confirms it.
  const [merge, setMerge] = useState<TicketChange>();
  const byId: Map<string, TicketSummary> = new Map(tickets.map((t) => [t.id, t]));
  const base: Board.ColumnMap = Board.toColumns(shown);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: DRAG_DISTANCE_PX } }),
    // NOTE: Enter opens a card, so only Space picks it up.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  );

  const endDrag = () => {
    setPreview(null);
    setActiveId(null);
  };

  const onDragOver = (event: DragOverEvent) => {
    const ticket: TicketSummary | undefined = byId.get(String(event.active.id));
    if (ticket) setPreview((prev) => previewOver(prev ?? base, ticket, event));
  };

  const onDragEnd = ({ active: dragged, over }: DragEndEvent) => {
    const ticket: TicketSummary | undefined = byId.get(String(dragged.id));
    const map: Board.ColumnMap = preview ?? base;
    endDrag();
    if (!over || !ticket) return;
    const overId: string = String(over.id);
    const refusal: string | undefined = refusalOf(map, ticket, overId);
    if (refusal) {
      toast(refusal);
      return;
    }

    const settled: Board.ColumnMap = settleOn(map, ticket.id, overId);
    const drop: Board.Drop | undefined = Board.dropOf(tickets, base, settled, ticket.id);
    if (!drop) return;
    const change: TicketChange = { ticket, ...drop };
    const merges: boolean = !!drop.to && Board.mergesOnMove({ to: drop.to });
    if (merges) setMerge(change);
    else act.mutate(change);
  };

  const confirmMerge = () => {
    if (merge) act.mutate(merge);
    setMerge(undefined);
  };

  return {
    byId,
    columns: preview ?? base,
    active: activeId ? byId.get(activeId) : undefined,
    merge,
    confirmMerge,
    cancelMerge: () => setMerge(undefined),
    dnd: {
      sensors,
      onDragStart: ({ active: dragged }: DragStartEvent) => setActiveId(String(dragged.id)),
      onDragOver,
      onDragEnd,
      onDragCancel: endDrag,
    },
  };
}

/** How `column` looks while `active` is dragged. */
function dropStateOf(column: Board.ColumnId, active?: TicketSummary): DropState {
  if (!active) return 'idle';
  if (column === Board.moveOf(active)?.to) return 'target';
  if (column === Board.columnOf(active)) return 'home';
  return 'refused';
}

export function Component() {
  const tickets = useTickets();
  const [filter, setFilter] = useState<Board.TicketFilter>({});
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

  const closed = tickets.filter(Board.isClosed).length;
  const onBoard = tickets.filter((t) => showClosed || !Board.isClosed(t));
  const shown = onBoard.filter((t) => Board.matchesFilter(t, filter));
  const filtered = shown.length !== onBoard.length;
  const count = (id: string) => onBoard.filter((t) => Board.columnOf(t) === id).length;
  const done = count('done');

  const { byId, columns, active, merge, confirmMerge, cancelMerge, dnd } = useBoardDrag(
    tickets,
    shown,
  );
  const title = (id: string | number): string => byId.get(String(id))?.title ?? 'ticket';

  return (
    <>
      <PageHeader
        title="Who's building"
        accent="what."
        lede="Forge moves a ticket from column to column as its agents plan, build and review it. Drag one to start it, to approve its plan or its review, or to order its column."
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
              {Board.countBy(tickets, (t) => [t.user_id]).map(([user]) => {
                const open = tickets.filter(
                  (t) => t.user_id === user && t.status !== 'done' && !Board.isClosed(t),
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
              {Board.countBy(tickets, (t) => t.tags)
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
                {Board.COLUMNS.map((c) => (
                  <span
                    key={c.id}
                    style={{ flex: count(c.id), background: c.color }}
                    className="transition-[flex] duration-500"
                  />
                ))}
              </div>
              <div className="label flex flex-wrap gap-x-3.5 gap-y-1">
                {Board.COLUMNS.map((c) => (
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
          {/* NOTE: always in the page, so a screen reader hears the hint when a drag fills it. */}
          <p
            role="status"
            className={cx(
              'border-line text-muted border-b px-3.5 py-2 text-[13px]',
              !active && 'sr-only',
            )}
          >
            {active && Board.moveHint(active)}
          </p>
          <DndContext
            {...dnd}
            collisionDetection={collision}
            accessibility={{
              screenReaderInstructions: {
                draggable:
                  'To move a ticket, press Space, use the arrow keys to move it within its column or to the next one, and press Space again to drop it. Escape cancels.',
              },
              announcements: {
                onDragStart: ({ active: dragged }) => `Picked up ${title(dragged.id)}.`,
                onDragOver: ({ active: dragged }) => {
                  const column = Board.columnIn(columns, String(dragged.id));
                  return column
                    ? `${title(dragged.id)} is over ${Board.columnName(column)}, position ${columns[column].indexOf(String(dragged.id)) + 1} of ${columns[column].length}.`
                    : undefined;
                },
                onDragEnd: ({ active: dragged }) => `Dropped ${title(dragged.id)}.`,
                onDragCancel: ({ active: dragged }) =>
                  `Move cancelled. ${title(dragged.id)} is back where it was.`,
              },
            }}
          >
            <div className="flex overflow-x-auto @[1180px]:grid @[1180px]:grid-cols-5">
              {Board.COLUMNS.map((c) => {
                const ids: string[] = columns[c.id];
                const waiting = ids.filter((id) => isWaiting(byId.get(id))).length;
                return (
                  <Column
                    key={c.id}
                    column={c}
                    ids={ids}
                    drop={dropStateOf(c.id, active)}
                    header={
                      <header className="flex h-8 items-center gap-2 px-1.5">
                        <ColumnIcon id={c.id} color={c.color} />
                        <h2 className="text-sm font-medium">{c.name}</h2>
                        <span className="label tabular-nums">
                          {filtered ? `${ids.length}/${count(c.id)}` : ids.length}
                        </span>
                        {waiting > 0 && (
                          <span className="text-human font-mono text-[11px]">
                            {waiting} {waiting === 1 ? 'needs' : 'need'} a person
                          </span>
                        )}
                      </header>
                    }
                  >
                    {ids.map((id) => {
                      const ticket = byId.get(id);
                      return ticket && <SortableCard key={id} ticket={ticket} />;
                    })}
                    {!ids.length && (
                      <Empty>
                        {count(c.id) && filtered ? 'Nothing matches the filter' : 'No tickets here'}
                      </Empty>
                    )}
                  </Column>
                );
              })}
            </div>
            <DragOverlay>
              {active && (
                <div className={cx(CARD, 'shadow-lift rotate-1 cursor-grabbing')}>
                  <TicketCard ticket={active} />
                </div>
              )}
            </DragOverlay>
          </DndContext>
        </section>
      </div>
      {merge && (
        <ConfirmMergeDialog ticket={merge.ticket} onConfirm={confirmMerge} onClose={cancelMerge} />
      )}
      {creating && <NewTicketDialog onClose={() => setCreating(false)} />}
    </>
  );
}
