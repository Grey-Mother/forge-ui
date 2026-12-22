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
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router';
import {
  useCan,
  useMe,
  useNameOf,
  useTicketAction,
  useTickets,
  type TicketChange,
} from '../api/queries';
import type { TicketSummary } from '../api/types';
import { ConfirmMergeDialog } from '../components/ConfirmMergeDialog';
import { BoardToolbar, type EditFilter } from '../components/BoardToolbar';
import { GateDialog } from '../components/GateDialog';
import { NewTicketDialog } from '../components/NewTicketDialog';
import { PipelineTable } from '../components/PipelineTable';
import { TicketCard } from '../components/TicketCard';
import { ColumnIcon, Empty, Icon, PageHeader } from '../components/ui';
import * as Board from '../lib/board';
import { cx, ticketTransition } from '../lib/format';
import { useHighlight } from '../lib/highlight';
import { useShortcut } from '../lib/shortcut';
import { useStaysTrue } from '../lib/staysTrue';
import { toast } from '../lib/toast';

const CARD = 'bg-panel shadow-card rounded-[10px] px-3 pt-3 pb-2.5';
/** How far the pointer travels before a press becomes a drag, so a click still opens the card. */
const DRAG_DISTANCE_PX = 6;
const isEnter = (e: ReactKeyboardEvent): boolean => e.key === 'Enter';

/** Whether any card is being dragged, by pointer or keyboard. */
const isDragging = ({ active }: Pick<Dnd.DndContextDescriptor, 'active'>): boolean =>
  active !== null;

type CardKeyHandler = (e: ReactKeyboardEvent<HTMLDivElement>) => void;

/** Enter on the card itself opens it, and Space too where it cannot be dragged. */
function keyHandler(
  open: () => void,
  dragging: boolean,
  listeners: Dnd.DraggableSyntheticListeners,
): CardKeyHandler {
  // NOTE: during a drag the card that was picked up keeps the focus, and Enter must not open it.
  const onKeyDown: CardKeyHandler = (e) => {
    const isOpener: boolean = isEnter(e) || (!listeners && e.key === ' ');
    const opens: boolean = isOpener && e.target === e.currentTarget && !dragging;
    if (opens) {
      e.preventDefault();
      open();
    } else listeners?.onKeyDown?.(e);
  };

  return onKeyDown;
}

function SortableCard({
  ticket,
  onDecide,
  canDrag,
}: {
  ticket: TicketSummary;
  onDecide: (ticket: TicketSummary) => void;
  canDrag: boolean;
}) {
  const navigate = useNavigate();
  const context: Dnd.DndContextDescriptor = Dnd.useDndContext();
  const dragging: boolean = isDragging(context);
  const sortable: ReturnType<typeof useSortable> = useSortable({
    id: ticket.id,
    disabled: !canDrag,
  });

  const { attributes, listeners, setNodeRef, transform, transition } = sortable;
  const open = () => void navigate(`/tickets/${ticket.id}`);
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        viewTransitionName: sortable.isDragging ? undefined : ticketTransition(ticket.id),
      }}
      {...(canDrag && attributes)}
      {...listeners}
      data-ticket
      role="button"
      tabIndex={0}
      aria-label={`${ticket.key} ${ticket.title}. Enter opens it${canDrag ? ', Space picks it up to move' : ''}.`}
      onClick={open}
      onKeyDown={keyHandler(open, dragging, listeners)}
      className={cx(
        CARD,
        canDrag ? 'cursor-grab touch-none' : 'cursor-pointer',
        '[view-transition-class:ticket] transition-[box-shadow,translate] duration-160 hover:-translate-y-[1.5px] hover:[box-shadow:var(--shadow-card),var(--shadow-lift)]',
        sortable.isDragging && 'opacity-30',
      )}
    >
      <TicketCard ticket={ticket} onDecide={onDecide} />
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
        'border-line flex min-h-0 w-[290px] shrink-0 flex-col gap-2.5 border-r p-3.5 transition-[opacity,background-color] last:border-r-0 @[1120px]:w-auto',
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
        {/* NOTE: the padding keeps hover lift and rings from being clipped by the scroll box. */}
        <div className="-mx-2 -mb-3.5 flex min-h-24 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain px-2 pt-0.5 pb-3.5 [scrollbar-gutter:stable] [scrollbar-width:thin]">
          {children}
        </div>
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
  settled: Board.ColumnMap,
  overId: string,
): TicketChange | string | undefined {
  const refusal: string | undefined = refusalOf(map, ticket, overId);
  if (refusal) return refusal;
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

/** The ticket a drag names by its id. */
function ticketIn(byId: ById, id: Dnd.UniqueIdentifier): TicketSummary | undefined {
  const key: string = String(id);
  const ticket: TicketSummary | undefined = byId.get(key);

  return ticket;
}

/** The drag in progress: which ticket, and the columns as they look while it hovers. */
function useDragPreview(tickets: TicketSummary[], byId: ById, base: Board.ColumnMap) {
  const [preview, setPreview] = useState<Board.ColumnMap | null>(null);
  // NOTE: a drop reaches the list a moment later. Until the list changes the columns stay as dropped,
  // or the card would first fly back to where it came from.
  const [dropped, setDropped] = useState<Pick<DragBoard, 'tickets' | 'map'>>();
  const [activeId, setActiveId] = useState<string | null>(null);
  const ticketOf = (id: Dnd.UniqueIdentifier): TicketSummary | undefined => ticketIn(byId, id);
  const endDrag = () => {
    setPreview(null);
    setActiveId(null);
  };

  const onDragOver = (event: Dnd.DragOverEvent) => {
    const ticket: TicketSummary | undefined = ticketOf(event.active.id);
    if (ticket) setPreview((prev) => previewOver(prev ?? base, ticket, event));
  };

  const onDragStart = ({ active: dragged }: Dnd.DragStartEvent) => {
    const id: string = String(dragged.id);
    setActiveId(id);
  };

  const active: TicketSummary | undefined = activeId ? byId.get(activeId) : undefined;
  const landed: Board.ColumnMap | undefined =
    dropped?.tickets === tickets ? dropped.map : undefined;

  const columns: Board.ColumnMap = preview ?? landed ?? base;
  const settle = (map: Board.ColumnMap) => setDropped({ tickets, map });

  return { columns, active, ticketOf, endDrag, settle, onDragStart, onDragOver };
}

/** Drag and drop on the board: the preview while dragging, and what a drop asks forge. */
function useBoardDrag(tickets: TicketSummary[], shown: TicketSummary[]) {
  const { send, ...confirm } = useConfirmedAction();
  const sensors: Dnd.SensorDescriptor<Dnd.SensorOptions>[] = useDragSensors();
  const byId: ById = new Map(tickets.map((t) => [t.id, t]));
  const base: Board.ColumnMap = Board.toColumns(shown);
  const { ticketOf, endDrag, settle, ...drag } = useDragPreview(tickets, byId, base);
  const onDragEnd = ({ active: dragged, over }: Dnd.DragEndEvent) => {
    const ticket: TicketSummary | undefined = ticketOf(dragged.id);
    endDrag();
    if (!over || !ticket) return;
    const board: DragBoard = { tickets, base, map: drag.columns };
    const overId: string = String(over.id);
    const settled: Board.ColumnMap = settleOn(board.map, ticket.id, overId);
    const change: TicketChange | string | undefined = changeOf(board, ticket, settled, overId);
    if (isRefusal(change)) return toast(change);
    if (!change) return;
    // NOTE: a merge asks first, so its card goes back until the person confirms.
    // NOTE: between two cards of one rank there is no rank to take, so there the card goes back too.
    const moves: boolean = !!change.to || change.patch?.rank !== ticket.rank;
    if (!mergesOn(change) && moves) settle(settled);
    send(change);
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
  if (Board.dropsOn(active, column)) return 'target';
  if (column === Board.columnOf(active)) return 'home';
  return 'refused';
}

/** The line under the toolbar: where the picked-up ticket can go, or how to drag one. */
function DragHint({ active }: { active?: TicketSummary }) {
  return (
    // NOTE: always shown, so a pickup does not shift the columns; only a drag's hint is announced.
    <p className="border-line text-muted border-b text-body px-3.5 py-2">
      <span role="status">{active && Board.moveHint(active)}</span>
      {!active && <span aria-hidden="true">{IDLE_HINT}</span>}
    </p>
  );
}

const DRAG_HOW: Dnd.ScreenReaderInstructions = {
  draggable:
    'To move a ticket, press Space, use the arrow keys to move it within its column or to the next one, and press Space again to drop it. Escape cancels.',
};

/** What a screen reader hears as a ticket is picked up, moved, dropped or put back. */
function announcementsOf(byId: ById): Dnd.Announcements {
  const title = (id: Dnd.UniqueIdentifier): string => ticketIn(byId, id)?.title ?? 'ticket';
  const announcements: Dnd.Announcements = {
    onDragStart: ({ active: dragged }) => `Picked up ${title(dragged.id)}.`,
    onDragOver: ({ active: dragged, over }) => `${title(dragged.id)} is over ${placeOf(over)}.`,
    onDragEnd: ({ active: dragged }) => `Dropped ${title(dragged.id)}.`,
    onDragCancel: ({ active: dragged }) =>
      `Move cancelled. ${title(dragged.id)} is back where it was.`,
  };

  return announcements;
}

const isOne = (count: number): boolean => count === 1;
const isAny = (count: number): boolean => count > 0;

/** On the name's own line, so every column's header is as tall as the next. */
function Waiting({ waiting }: { waiting: number }) {
  return (
    <span
      title={`${waiting} ${isOne(waiting) ? 'needs' : 'need'} a person`}
      className="text-human ml-auto flex items-center [&+button]:ml-0 gap-1.5 font-mono text-micro whitespace-nowrap"
    >
      <i className="bg-human animate-breathe size-1.5 rounded-full" />
      {waiting} waiting
    </span>
  );
}

function ColumnHeader({
  column,
  shown,
  waiting,
  onNew,
}: {
  column: (typeof Board.COLUMNS)[number];
  /** How many cards show, or "shown/total" while a filter hides some. */
  shown: string | number;
  waiting: number;
  /** Adds a ticket; only the backlog has it. */
  onNew?: () => void;
}) {
  return (
    <header className="border-line -mx-3.5 -mt-3.5 mb-1 grid grid-cols-1 gap-1 border-b px-5 pt-3.5 pb-3">
      <div className="flex h-7 items-center gap-2">
        <ColumnIcon id={column.id} color={column.color} />
        <h2 className="text-subtitle font-semibold">{column.name}</h2>
        <span className="label tabular-nums">{shown}</span>
        {isAny(waiting) && <Waiting waiting={waiting} />}
        {onNew && (
          <button
            type="button"
            aria-label="Add a ticket to the backlog"
            title="Add a ticket"
            onClick={onNew}
            className="text-soft hover:text-ink hover:shadow-card ml-auto grid size-7 place-items-center rounded-lg transition-[color,box-shadow] [&_svg]:transition-transform [&_svg]:duration-160 hover:[&_svg]:rotate-90"
          >
            <Icon name="plus" />
          </button>
        )}
      </div>
      <p className="text-muted flex items-center gap-1.5 text-caption">
        <Icon name="corner" size={12} className="text-soft shrink-0" />
        <span className="truncate">{column.does}</span>
      </p>
    </header>
  );
}

function CreateCard({ onNew }: { onNew: () => void }) {
  return (
    <button
      type="button"
      onClick={onNew}
      className="border-dim text-muted hover:text-ink hover:border-muted hover:bg-panel2 group grid min-h-24 place-content-center justify-items-center gap-1 rounded-[10px] border border-dashed text-body transition-colors duration-80"
    >
      <Icon name="plus" className="transition-transform duration-160 group-hover:rotate-90" />
      Create ticket
    </button>
  );
}

type BoardDrag = Omit<ReturnType<typeof useBoardDrag>, 'merge' | 'confirmMerge' | 'cancelMerge'>;

interface ColumnsView {
  board: BoardDrag;
  /** Whether a filter hides some cards. */
  filtered: boolean;
  /** How many tickets each column holds, filter aside. */
  counts: Record<Board.ColumnId, number>;
  onDecide: (ticket: TicketSummary) => void;
  /** Left out for someone who can only read. */
  onNew?: () => void;
  canDrag: boolean;
}

/** One column of the board: its header, its cards, or why it has none. */
function DragColumn({
  column,
  board,
  filtered,
  counts,
  onDecide,
  onNew,
  canDrag,
}: ColumnsView & { column: (typeof Board.COLUMNS)[number] }) {
  const { byId, columns, active } = board;
  const ids: string[] = columns[column.id];
  const total: number = counts[column.id];
  const waiting: number = ids.filter((id) => Board.isWaiting(byId.get(id))).length;
  const shown: string | number = filtered ? `${ids.length}/${total}` : ids.length;
  const hidden: boolean = filtered && isAny(total);
  const empty: string = hidden ? 'Nothing matches the filter' : 'No tickets here';
  const add: (() => void) | undefined = column.id === 'backlog' ? onNew : undefined;
  const header: ReactNode = (
    <ColumnHeader column={column} shown={shown} waiting={waiting} onNew={add} />
  );

  return (
    <Column column={column} ids={ids} drop={dropStateOf(column.id, active)} header={header}>
      {ids.map((id) => {
        const ticket: TicketSummary | undefined = byId.get(id);
        return (
          ticket && <SortableCard key={id} ticket={ticket} onDecide={onDecide} canDrag={canDrag} />
        );
      })}
      {!ids.length && (hidden || !add) && <Empty>{empty}</Empty>}
      {add && !filtered && <CreateCard onNew={add} />}
    </Column>
  );
}

/** The columns, with dragging: the drop targets, the announcements and the card under the pointer. */
function DragColumns(view: ColumnsView) {
  const { board } = view;
  const announcements: Dnd.Announcements = announcementsOf(board.byId);
  return (
    <Dnd.DndContext
      {...board.dnd}
      collisionDetection={collision}
      accessibility={{ screenReaderInstructions: DRAG_HOW, announcements }}
    >
      <div className="flex min-h-0 flex-1 overflow-x-auto @[1120px]:grid @[1120px]:grid-cols-5">
        {Board.COLUMNS.map((c) => (
          <DragColumn key={c.id} column={c} {...view} />
        ))}
      </div>
      {/* NOTE: on the body, so no box of the board offsets or clips the card in the hand. */}
      {createPortal(
        <Dnd.DragOverlay>
          {board.active && (
            <div
              className={cx(
                CARD,
                'cursor-grabbing [box-shadow:var(--shadow-card),var(--shadow-lift-lg)]',
              )}
            >
              <TicketCard ticket={board.active} onDecide={view.onDecide} />
            </div>
          )}
        </Dnd.DragOverlay>,
        document.body,
      )}
    </Dnd.DndContext>
  );
}

/** What the board shows and how, kept in the URL: a view can be shared, and Back brings it back. */
function useBoardView() {
  const [params, setParams] = useSearchParams();
  // NOTE: a view transition renders a change late, so a quick second one builds on this, not on params.
  const latest = useRef(params);
  useEffect(() => {
    latest.current = params;
  }, [params]);

  /** `kind` is how the change animates: see data-vt in index.css. Without one it is instant. */
  const change = (next: URLSearchParams, kind?: 'filter' | 'view') => {
    latest.current = next;
    if (kind) document.documentElement.dataset.vt = kind;
    setParams(next, { replace: true, viewTransition: !!kind });
  };

  const setFilter: EditFilter = (edit) => {
    const was: Board.TicketFilter = Board.readFilter(latest.current);
    const next: Board.TicketFilter = edit(was);
    // NOTE: cards glide to their new places, but not while typing: a transition per key would lag.
    change(Board.writeFilter(latest.current, next), next.q === was.q ? 'filter' : undefined);
  };

  // NOTE: each card flies into its pipeline row and back.
  const setPipeline = (on: boolean) => {
    const next: URLSearchParams = new URLSearchParams(latest.current);
    if (on) next.set('view', 'pipeline');
    else next.delete('view');
    change(next, 'view');
  };

  const filter: Board.TicketFilter = Board.readFilter(params);

  return { filter, setFilter, pipeline: params.get('view') === 'pipeline', setPipeline };
}

/** The New ticket dialog's state: the command bar opens it from any page with ?new. */
function useNewTicket() {
  const [creating, setCreating] = useState(false);
  const [params, setParams] = useSearchParams();
  const open = () => setCreating(true);
  const close = () => {
    setCreating(false);
    if (!params.has('new')) return;
    const rest: URLSearchParams = new URLSearchParams(params);
    rest.delete('new');
    setParams(rest, { replace: true });
  };

  return { creating: creating || params.has('new'), open, close };
}

/** Nothing on the board matches: say so once, with the way out. */
function NoMatches({ onClear }: { onClear: () => void }) {
  return (
    <div className="animate-pop m-auto grid justify-items-center gap-3 p-8 text-center">
      <Icon name="search" size={20} className="text-soft" />
      <p className="text-muted">No tickets match this search and filter.</p>
      <button type="button" className="btn btn-sm" onClick={onClear}>
        Show all tickets
      </button>
    </div>
  );
}

/** The tickets as the board or as the pipeline, or the way out when none matches. */
function BoardBody({
  shown,
  pipeline,
  onClear,
  ...view
}: ColumnsView & { shown: TicketSummary[]; pipeline: boolean; onClear: () => void }) {
  if (view.filtered && !shown.length) return <NoMatches onClear={onClear} />;
  if (pipeline)
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <PipelineTable tickets={shown} onDecide={view.onDecide} />
      </div>
    );

  return (
    <>
      {view.canDrag && <DragHint active={view.board.active} />}
      <DragColumns {...view} />
    </>
  );
}

function ledeFor(canWrite: boolean): string {
  const moves: string =
    'Forge moves a ticket from column to column as its agents plan, build and review it.';
  const drags: string =
    'Drag one to start it, to approve its plan or its review, or to order its column.';
  const lede: string = canWrite ? `${moves} ${drags}` : moves;

  return lede;
}

/** How much of the board is done, or how to put the first ticket on it. */
function DoneLabel({ done, total, canAdd }: { done: number; total: number; canAdd: boolean }) {
  const empty: string = canAdd ? 'no tickets yet · press N' : 'no tickets yet';
  const share: number = Math.round((done / total) * 100);
  return (
    <span className="label tabular-nums">
      {total ? `${done}/${total} done · ${share}%` : empty}
    </span>
  );
}

export function Component() {
  const all = useTickets();
  const me: string = useMe()?.email ?? '';
  const nameOf = useNameOf();
  const canWrite: boolean = useCan('tickets:write');
  const couldWrite: boolean = useStaysTrue(canWrite);
  const canDecide: boolean = useCan('gates:decide');
  // NOTE: kept between renders: a dropped order shows only as long as the list is the same one.
  const tickets: TicketSummary[] = useMemo(
    () => (canDecide ? all : all.map(Board.withoutGate)),
    [all, canDecide],
  );
  const { filter, setFilter, pipeline, setPipeline } = useBoardView();
  const newTicket = useNewTicket();
  // NOTE: the ticket as it was when its gate was clicked; a poll must not swap the gate under you.
  const [deciding, setDeciding] = useState<TicketSummary>();

  const onBoard = tickets.filter((t) => filter.closed || !Board.isClosed(t));
  const shown = onBoard.filter(
    (t) => Board.inScope(t, filter.scope, me) && Board.matchesFilter(t, filter, nameOf),
  );
  const filtered = shown.length !== onBoard.length;
  const columns = Board.toColumns(onBoard);
  // NOTE: not the Done column's count: a rolled back ticket sits there too.
  const done: number = onBoard.filter((t) => t.status === 'done').length;
  const counts: Record<Board.ColumnId, number> = {
    backlog: columns.backlog.length,
    plan: columns.plan.length,
    build: columns.build.length,
    review: columns.review.length,
    done: columns.done.length,
  };
  const { merge, confirmMerge, cancelMerge, ...board } = useBoardDrag(tickets, shown);

  const body = useRef<HTMLDivElement>(null);
  useHighlight(body, filter.q);
  const onNew: (() => void) | undefined = canWrite ? newTicket.open : undefined;
  useShortcut('n', () => onNew?.());
  // NOTE: switching the view unmounts the columns, so it waits for a drag to end.
  useShortcut('v', () => !board.active && setPipeline(!pipeline));

  return (
    // NOTE: the board fits the screen (above the bottom bar on a phone); only the columns scroll.
    <div className="flex h-[calc(100dvh-1.5rem)] min-h-[480px] flex-col max-sm:h-[calc(100dvh-5rem)]">
      <PageHeader title="Who's building" accent="what." lede={ledeFor(canWrite)}>
        <DoneLabel done={done} total={onBoard.length} canAdd={canWrite} />
      </PageHeader>
      <div className="min-h-0 flex-1 px-6">
        <section
          aria-label="Ticket board"
          className="stage animate-pop @container relative flex h-full flex-col overflow-hidden"
        >
          <BoardToolbar
            tickets={tickets}
            shown={shown.length}
            filter={filter}
            onFilter={setFilter}
            pipeline={pipeline}
            onPipeline={setPipeline}
            onNew={onNew}
            counts={counts}
          />
          {/* NOTE: only this part animates when the view changes; the rest of the page holds still. */}
          <div ref={body} className="board-body flex min-h-0 flex-1 flex-col">
            <BoardBody
              shown={shown}
              pipeline={pipeline}
              onClear={() => setFilter(() => Board.NO_FILTER)}
              board={board}
              filtered={filtered}
              counts={counts}
              onDecide={setDeciding}
              onNew={onNew}
              canDrag={canWrite}
            />
          </div>
        </section>
      </div>
      {merge && (
        <ConfirmMergeDialog ticket={merge.ticket} onConfirm={confirmMerge} onClose={cancelMerge} />
      )}
      {couldWrite && newTicket.creating && <NewTicketDialog onClose={newTicket.close} />}
      {deciding && <GateDialog ticket={deciding} onClose={() => setDeciding(undefined)} />}
    </div>
  );
}
