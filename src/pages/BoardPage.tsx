import * as Dnd from '@dnd-kit/core';
import {
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  hasSortableData,
  SortableContext,
  useSortable,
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

/** Whether any card is being dragged, by pointer or keyboard. */
const isDragging = ({ active }: Pick<Dnd.DndContextDescriptor, 'active'>): boolean =>
  active !== null;

const isWaiting = (t?: Pick<TicketSummary, 'status'>): boolean => t?.status === 'waiting';

function SortableCard({ ticket }: { ticket: TicketSummary }) {
  const navigate = useNavigate();
  // NOTE: during a drag the card that was picked up keeps the focus, and Enter must not open it.
  const dragging: boolean = isDragging(Dnd.useDndContext());
  const sortable = useSortable({ id: ticket.id });
  const { attributes, listeners, setNodeRef, transform, transition } = sortable;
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
        const opens: boolean = isEnter(e) && e.target === e.currentTarget && !dragging;
        if (opens) open();
        else listeners?.onKeyDown?.(e);
      }}
      className={cx(
        CARD,
        'hover:shadow-lift animate-pop cursor-grab touch-none transition-shadow duration-300',
        isWaiting(ticket) && 'ring-human/50 ring-1',
        sortable.isDragging && 'opacity-30',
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
  const { setNodeRef } = Dnd.useDroppable({ id: column.id });
  return (
    // NOTE: the whole column is the drop target, header included, as its outline shows.
    <section
      ref={setNodeRef}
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
      <SortableContext id={column.id} items={ids} strategy={verticalListSortingStrategy}>
        <div className="flex min-h-24 flex-1 flex-col gap-2.5">{children}</div>
      </SortableContext>
    </section>
  );
}

/** What the drag is over: what is under the pointer, or for a keyboard drag the closest corners. */
const collision: Dnd.CollisionDetection = (args) => {
  // NOTE: by pointer, closestCorners lets a short card next door beat the empty column under it.
  const over: ReturnType<Dnd.CollisionDetection> = args.pointerCoordinates
    ? Dnd.pointerWithin(args)
    : Dnd.closestCorners(args);

  return over;
};

const IDLE_HINT: string = 'Drag a card to start it, approve it, or reorder its column.';

const NOT_FOUND: number = -1;

const isFound = (index: number): boolean => index !== NOT_FOUND;

/** Whether hovering `to` moves the ticket there in the preview: another column that can hold it. */
function canPreview(ticket: TicketSummary, from?: Board.ColumnId, to?: Board.ColumnId): boolean {
  const crosses: boolean = !!from && !!to && from !== to;
  const allowed: boolean = crosses && !!to && Board.canHold(ticket, to);

  return allowed;
}

/** Where in `ids` the dragged card goes: at the card it is over, below it past its middle, else last. */
function indexOver(ids: string[], { active, over }: Dnd.DragOverEvent): number {
  const overId: string = String(over?.id ?? '');
  const overIndex: number = ids.indexOf(overId);
  if (!over || !isFound(overIndex)) return ids.length;
  const top: number = active.rect.current.translated?.top ?? 0;
  const pastMiddle: boolean = top > over.rect.top + over.rect.height / 2;
  const index: number = pastMiddle ? overIndex + 1 : overIndex;

  return index;
}

/** The columns while the dragged ticket hovers over another column that can hold it. */
function previewOver(
  map: Board.ColumnMap,
  ticket: TicketSummary,
  event: Dnd.DragOverEvent,
): Board.ColumnMap {
  const overId: string = String(event.over?.id ?? '');
  const from: Board.ColumnId | undefined = Board.columnIn(map, ticket.id);
  const to: Board.ColumnId | undefined = Board.columnAt(map, overId);
  // NOTE: within a column the sortable list shows the gap itself; only a change of column needs us.
  if (!to || !canPreview(ticket, from, to)) return map;
  const index: number = indexOver(map[to], event);
  const next: Board.ColumnMap = Board.moveInColumns(map, ticket.id, to, index);

  return next;
}

/** The columns once the ticket is let go on `overId`: at that card's place in its own column. */
function settleOn(map: Board.ColumnMap, id: string, overId: string): Board.ColumnMap {
  const column: Board.ColumnId | undefined = Board.columnIn(map, id);
  const overIndex: number = column ? map[column].indexOf(overId) : NOT_FOUND;
  if (!column || !isFound(overIndex)) return map;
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
  const hint: string = Board.moveHint(ticket);
  const refusal: string = `${ticket.key} cannot go to ${Board.columnName(column)}. ${hint}`;

  return refusal;
}

type DndHandlers = Pick<
  Dnd.DndContextProps,
  'sensors' | 'onDragStart' | 'onDragOver' | 'onDragEnd' | 'onDragCancel'
>;

interface DragBoard {
  tickets: TicketSummary[];
  /** The columns as forge has them. */
  base: Board.ColumnMap;
  /** The columns as the drag left them. */
  map: Board.ColumnMap;
}

/** What a drop asks forge, or the reason it is refused; nothing when the ticket stayed put. */
function changeOf(
  { tickets, base, map }: DragBoard,
  ticket: TicketSummary,
  overId: string,
): TicketChange | string | undefined {
  const refusal: string | undefined = refusalOf(map, ticket, overId);
  if (refusal) return refusal;
  const settled: Board.ColumnMap = settleOn(map, ticket.id, overId);
  const drop: Board.Drop | undefined = Board.dropOf(tickets, base, settled, ticket.id);
  const change: TicketChange | undefined = drop && { ticket, ...drop };

  return change;
}

const mergesOn = ({ to }: TicketChange): boolean => !!to && Board.mergesOnMove({ to });

function useDragSensors(): Dnd.SensorDescriptor<Dnd.SensorOptions>[] {
  const sensors: Dnd.SensorDescriptor<Dnd.SensorOptions>[] = Dnd.useSensors(
    Dnd.useSensor(Dnd.PointerSensor, { activationConstraint: { distance: DRAG_DISTANCE_PX } }),
    // NOTE: Enter opens a card, so only Space picks one up and only Space drops it.
    Dnd.useSensor(Dnd.KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] },
    }),
  );

  return sensors;
}

/** A change that merges waits here until the person confirms it; any other goes straight to forge. */
function useConfirmedAction() {
  const act = useTicketAction();
  const [merge, setMerge] = useState<TicketChange>();
  const send = (change: TicketChange) => (mergesOn(change) ? setMerge(change) : act.mutate(change));
  const confirmMerge = () => {
    // NOTE: the change the dialog was opened for, whatever a poll made of the ticket since.
    if (merge) act.mutate(merge);
    setMerge(undefined);
  };

  return { send, merge, confirmMerge, cancelMerge: () => setMerge(undefined) };
}

const isRefusal = (change?: TicketChange | string): change is string => typeof change === 'string';

type ById = Map<string, TicketSummary>;

/** The drag in progress: which ticket, and the columns as they look while it hovers. */
function useDragPreview(byId: ById, base: Board.ColumnMap) {
  const [preview, setPreview] = useState<Board.ColumnMap | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const ticketOf = (id: Dnd.UniqueIdentifier): TicketSummary | undefined => byId.get(String(id));
  const endDrag = () => {
    setPreview(null);
    setActiveId(null);
  };

  const onDragOver = (event: Dnd.DragOverEvent) => {
    const ticket: TicketSummary | undefined = ticketOf(event.active.id);
    if (ticket) setPreview((prev) => previewOver(prev ?? base, ticket, event));
  };

  const onDragStart = ({ active: dragged }: Dnd.DragStartEvent) => setActiveId(String(dragged.id));
  const active: TicketSummary | undefined = activeId ? byId.get(activeId) : undefined;
  const columns: Board.ColumnMap = preview ?? base;

  return { columns, active, ticketOf, endDrag, onDragStart, onDragOver };
}

/** Drag and drop on the board: the preview while dragging, and what a drop asks forge. */
function useBoardDrag(tickets: TicketSummary[], shown: TicketSummary[]) {
  const { send, ...confirm } = useConfirmedAction();
  const sensors: Dnd.SensorDescriptor<Dnd.SensorOptions>[] = useDragSensors();
  const byId: ById = new Map(tickets.map((t) => [t.id, t]));
  const base: Board.ColumnMap = Board.toColumns(shown);
  const { ticketOf, endDrag, ...drag } = useDragPreview(byId, base);
  const onDragEnd = ({ active: dragged, over }: Dnd.DragEndEvent) => {
    const ticket: TicketSummary | undefined = ticketOf(dragged.id);
    endDrag();
    if (!over || !ticket) return;
    const board: DragBoard = { tickets, base, map: drag.columns };
    const overId: string = String(over.id);
    const change: TicketChange | string | undefined = changeOf(board, ticket, overId);
    if (isRefusal(change)) toast(change);
    else if (change) send(change);
  };

  const dnd: DndHandlers = {
    sensors,
    onDragStart: drag.onDragStart,
    onDragOver: drag.onDragOver,
    onDragEnd,
    onDragCancel: endDrag,
  };

  return { byId, columns: drag.columns, active: drag.active, dnd, ...confirm };
}

const NO_COLUMN: string = 'no column';

const nameOf = (id: Dnd.UniqueIdentifier): string => Board.columnNamed(String(id)) ?? NO_COLUMN;

/** Where a drag is, for a screen reader: read from what it is over now, not from the last render. */
function placeOf(over: Dnd.Over | null): string {
  if (!over) return NO_COLUMN;
  const id: Dnd.UniqueIdentifier = hasSortableData(over)
    ? over.data.current.sortable.containerId
    : over.id;
  const column: string = nameOf(id);
  if (!hasSortableData(over)) return column;
  const { index, items } = over.data.current.sortable;
  const place: string = `${column}, position ${index + 1} of ${items.length}`;

  return place;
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
          <p role="status" className="border-line text-muted border-b px-3.5 py-2 text-[13px]">
            {/* NOTE: always shown, so picking up a card does not shift the columns under the pointer. */}
            {active ? Board.moveHint(active) : IDLE_HINT}
          </p>
          <Dnd.DndContext
            {...dnd}
            collisionDetection={collision}
            accessibility={{
              screenReaderInstructions: {
                draggable:
                  'To move a ticket, press Space, use the arrow keys to move it within its column or to the next one, and press Space again to drop it. Escape cancels.',
              },
              announcements: {
                onDragStart: ({ active: dragged }) => `Picked up ${title(dragged.id)}.`,
                onDragOver: ({ active: dragged, over }) =>
                  `${title(dragged.id)} is over ${placeOf(over)}.`,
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
            <Dnd.DragOverlay>
              {active && (
                <div className={cx(CARD, 'shadow-lift rotate-1 cursor-grabbing')}>
                  <TicketCard ticket={active} />
                </div>
              )}
            </Dnd.DragOverlay>
          </Dnd.DndContext>
        </section>
      </div>
      {merge && (
        <ConfirmMergeDialog ticket={merge.ticket} onConfirm={confirmMerge} onClose={cancelMerge} />
      )}
      {creating && <NewTicketDialog onClose={() => setCreating(false)} />}
    </>
  );
}
