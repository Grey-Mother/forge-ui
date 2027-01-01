import { NO_DRAFT, approveWarning, dropRefusal, type Unsent } from '../lib/planComments';
import * as Dnd from '@dnd-kit/core';
import {
  verticalListSortingStrategy,
  hasSortableData,
  SortableContext,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Suspense,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router';
import {
  readUnsent,
  useBoardTrouble,
  useCan,
  useMe,
  useNameOf,
  useTicketAction,
  useTicketQuietly,
  useTickets,
  type TicketChange,
  type TicketRead,
} from '../api/queries';
import type { ArtifactSummary, TicketSummary } from '../api/types';
import { BoardToolbar, type EditFilter } from '../components/BoardToolbar';
import { NewTicketPanel, useCreate } from '../components/NewTicketPanel';
import { PipelineTable } from '../components/PipelineTable';
import { PlanReader } from '../components/PlanReader';
import { TicketCard, type OpenAsk } from '../components/TicketCard';
import { TicketPanel, latestPlan } from '../components/TicketPanel';
import { ColumnIcon, Icon } from '../components/ui';
import * as Board from '../lib/board';
import { tear, useCardMotion } from '../lib/boardMotion';
import { editPlanDraft, editTicketDraft, useDrafts, writeChanges } from '../lib/drafts';
import { ago, cx } from '../lib/format';
import { useHighlight } from '../lib/highlight';
import { closestInLane, laneCoordinates } from '../lib/laneKeys';
import { askOf, waitedText, waitsText } from '../lib/links';
import { isStill, useMedia } from '../lib/media';
import { useEscape, useShortcut } from '../lib/shortcut';
import { useStaysTrue } from '../lib/staysTrue';
import { BLANK_DRAFT, type TicketDraft } from '../lib/ticketDraft';
import { toast } from '../lib/toast';

/** How far the pointer travels before a press becomes a drag, so a click still opens the card. */
const DRAG_DISTANCE_PX = 6;
/** How long a finger rests on a card to pick it up, and how far it may slip meanwhile. */
const HOLD: Dnd.PointerActivationConstraint = { delay: 250, tolerance: DRAG_DISTANCE_PX };
const PHONE: string = '(max-width: 699px)';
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
    // NOTE: dnd-kit would pick the card up for a key pressed on the link or a button in it.
    if (e.target !== e.currentTarget) return;
    const isOpener: boolean = isEnter(e) || (!listeners && e.key === ' ');
    // NOTE: a key held down would open and close it in turns.
    if (isOpener && e.repeat) return e.preventDefault();
    const opens: boolean = isOpener && !dragging;
    if (opens) {
      e.preventDefault();
      open();
    } else listeners?.onKeyDown?.(e);
  };

  return onKeyDown;
}

/** What a screen reader says of the card, in place of what is on it. */
function cardLabel(ticket: TicketSummary, canDrag: boolean): string {
  const links: (string | undefined)[] = [waitsText(ticket), waitedText(ticket)];
  const said: string = [Board.standingOf(ticket), ...links].filter(Boolean).join('. ');
  const keys: string = `Enter opens it${canDrag ? ', Space picks it up to move' : ''}`;
  const label: string = `${ticket.key} ${ticket.title}, ${said}. ${keys}.`;

  return label;
}

function SortableCard({
  ticket,
  q,
  selected,
  onOpen,
  onAsk,
  canDrag,
}: {
  ticket: TicketSummary;
  q: string;
  selected: boolean;
  onOpen: (id: string) => void;
  onAsk: OpenAsk;
  canDrag: boolean;
}) {
  const context: Dnd.DndContextDescriptor = Dnd.useDndContext();
  const dragging: boolean = isDragging(context);
  const sortable: ReturnType<typeof useSortable> = useSortable({
    id: ticket.id,
    disabled: !canDrag,
  });

  const { attributes, listeners, setNodeRef, transform, transition } = sortable;
  const open = () => onOpen(ticket.id);
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...(canDrag && attributes)}
      {...listeners}
      data-ticket
      data-card={ticket.id}
      role="button"
      tabIndex={0}
      aria-expanded={selected}
      aria-label={cardLabel(ticket, canDrag)}
      onClick={open}
      onKeyDown={keyHandler(open, dragging, listeners)}
      className={cx(
        'tk-card cursor-pointer',
        Board.isClosed(ticket) && 'opacity-55',
        sortable.isDragging && 'opacity-30',
      )}
    >
      <TicketCard ticket={ticket} q={q} onAsk={onAsk} />
    </div>
  );
}

/** What the drag is over: what is under the pointer, or for a keyboard drag the lane it is in. */
const collision: Dnd.CollisionDetection = (args) => {
  // NOTE: by pointer, closestCorners lets a short card next door beat the empty column under it.
  const over: ReturnType<Dnd.CollisionDetection> = args.pointerCoordinates
    ? Dnd.pointerWithin(args)
    : closestInLane(args);

  return over;
};

const NOT_FOUND: number = -1;
const isFound = (index: number): boolean => index !== NOT_FOUND;

/** Whether hovering `to` moves the ticket there in the preview: another column that can hold it. */
function canPreview(ticket: TicketSummary, from?: Board.ColumnId, to?: Board.ColumnId): boolean {
  const crosses: boolean = !!from && !!to && from !== to;
  // NOTE: a drop on Done opens the ticket to approve its merge, so the card stays where it was.
  const allowed: boolean =
    crosses && !!to && !Board.mergesOnMove({ to }) && Board.canHold(ticket, to);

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
  const refusal: string = `${ticket.key} went back. ${Board.dropHint(ticket, column)}.`;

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

function useDragSensors(): Dnd.SensorDescriptor<Dnd.SensorOptions>[] {
  // NOTE: a phone shows one column at a time, so there the open ticket has the buttons instead.
  const isPhone: boolean = useMedia(PHONE);
  const byTouch = Dnd.useSensor(Dnd.TouchSensor, { activationConstraint: HOLD });
  const sensors: Dnd.SensorDescriptor<Dnd.SensorOptions>[] = Dnd.useSensors(
    Dnd.useSensor(Dnd.MouseSensor, { activationConstraint: { distance: DRAG_DISTANCE_PX } }),
    // NOTE: a finger that moves at once scrolls the lane; one that rests on a card picks it up.
    isPhone ? undefined : byTouch,
    // NOTE: Enter opens a card, so only Space picks one up and only Space drops it.
    Dnd.useSensor(Dnd.KeyboardSensor, {
      coordinateGetter: laneCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] },
    }),
  );

  return sensors;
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
  const putBack = (): void => setDropped(undefined);

  return { columns, active, ticketOf, endDrag, settle, putBack, onDragStart, onDragOver };
}

/** Whether a drop on `overId` would merge the ticket. */
function isMergeDrop(map: Board.ColumnMap, ticket: TicketSummary, overId: string): boolean {
  const target: Board.ColumnId | undefined = Board.columnAt(map, overId);

  return !!target && Board.mergesOnMove({ to: target }) && Board.dropsOn(ticket, target);
}

interface DropShown {
  settle: (map: Board.ColumnMap) => void;
  putBack: () => void;
}

type Approve = (change: TicketChange) => Promise<void>;

/** Approves a plan, unless comments would stay unsent: the ticket then opens, to choose there. */
function approveDrop(
  send: (change: TicketChange) => void,
  putBack: () => void,
  onOpen: (id: string) => void,
): Approve {
  const approve = async (change: TicketChange): Promise<void> => {
    const { id, key } = change.ticket;
    const unsent: Unsent = await readUnsent(id);
    if (!approveWarning(unsent)) {
      send(change);
      return;
    }

    const refusal: string = dropRefusal(key, unsent);
    putBack();
    onOpen(id);
    toast(refusal);
  };

  return approve;
}

type Drop = (board: DragBoard, ticket: TicketSummary, overId: string) => void;

/** Asks forge for what a drop on `overId` means, or says why it is refused. */
function useDrop({ settle, putBack }: DropShown, onOpen: (id: string) => void): Drop {
  const act = useTicketAction();
  const approve: Approve = approveDrop(act.mutate, putBack, onOpen);
  const drop = (board: DragBoard, ticket: TicketSummary, overId: string): void => {
    // NOTE: a merge cannot be undone, so a drop only opens the ticket, with the button for it.
    if (isMergeDrop(board.map, ticket, overId)) {
      onOpen(ticket.id);
      return;
    }

    const settled: Board.ColumnMap = settleOn(board.map, ticket.id, overId);
    const change: TicketChange | string | undefined = changeOf(board, ticket, settled, overId);
    if (isRefusal(change)) return toast(change);
    if (!change) return;
    // NOTE: between two cards of one rank there is no rank to take, so there the card goes back.
    const moves: boolean = !!change.to || change.patch?.rank !== ticket.rank;
    if (moves) settle(settled);
    if (Board.approvesPlan(ticket, change)) void approve(change);
    else act.mutate(change);
  };

  return drop;
}

/** Drag and drop on the board: the preview while dragging, and what a drop asks forge. */
function useBoardDrag(
  tickets: TicketSummary[],
  shown: TicketSummary[],
  onOpen: (id: string) => void,
) {
  const sensors: Dnd.SensorDescriptor<Dnd.SensorOptions>[] = useDragSensors();
  const byId: ById = new Map(tickets.map((t) => [t.id, t]));
  const base: Board.ColumnMap = Board.toColumns(shown);
  const { ticketOf, endDrag, settle, putBack, ...drag } = useDragPreview(tickets, byId, base);
  const drop = useDrop({ settle, putBack }, onOpen);
  const onDragEnd = ({ active: dragged, over }: Dnd.DragEndEvent) => {
    const ticket: TicketSummary | undefined = ticketOf(dragged.id);
    endDrag();
    if (!over || !ticket) return;
    drop({ tickets, base, map: drag.columns }, ticket, String(over.id));
  };

  const dnd: DndHandlers = {
    sensors,
    onDragStart: drag.onDragStart,
    onDragOver: drag.onDragOver,
    onDragEnd,
    onDragCancel: endDrag,
  };

  return { byId, columns: drag.columns, active: drag.active, dnd };
}

const NO_COLUMN: string = 'no column';

/** The column a drag is over, or over a card of. */
function columnOver(over: Dnd.Over | null): Board.ColumnId | undefined {
  const id: string = String(
    hasSortableData(over) ? over.data.current.sortable.containerId : over?.id,
  );

  return Board.isColumnId(id) ? id : undefined;
}

/** Where a drag is, for a screen reader: read from what it is over now, not from the last render. */
function placeOf(over: Dnd.Over | null): string {
  const id: Board.ColumnId | undefined = columnOver(over);
  const column: string = id ? Board.columnName(id) : NO_COLUMN;
  if (!hasSortableData(over)) return column;
  const { index, items } = over.data.current.sortable;
  const place: string = `${column}, position ${index + 1} of ${items.length}`;

  return place;
}

const DRAG_HOW: Dnd.ScreenReaderInstructions = {
  draggable:
    'To move a ticket, press Space, use the arrow keys to move it within its column or to the next one, and press Space again to drop it. Escape cancels.',
};

type Says = (ticket: TicketSummary, column: Board.ColumnId) => string | undefined;

/** What a screen reader hears as a ticket is picked up, moved, dropped or put back. */
function announcementsOf({ byId, active }: Pick<BoardDrag, 'byId' | 'active'>): Dnd.Announcements {
  const title = (id: Dnd.UniqueIdentifier): string => ticketIn(byId, id)?.title ?? 'ticket';
  // NOTE: by the ticket in the hand, which has no gate for a person who cannot decide it.
  const also = (over: Dnd.Over | null, says: Says): string => {
    const column: Board.ColumnId | undefined = columnOver(over);
    const said: string | undefined = active && column && says(active, column);

    return said ? ` ${said}.` : '';
  };

  const announcements: Dnd.Announcements = {
    onDragStart: ({ active: dragged }) => `Picked up ${title(dragged.id)}.`,
    onDragOver: ({ active: dragged, over }) =>
      `${title(dragged.id)} is over ${placeOf(over)}.${also(over, Board.dropHint)}`,
    onDragEnd: ({ active: dragged, over }) =>
      `Dropped ${title(dragged.id)}.${also(over, Board.dropSaid)}`,
    onDragCancel: ({ active: dragged }) =>
      `Move cancelled. ${title(dragged.id)} is back where it was.`,
  };

  return announcements;
}

const isOne = (count: number): boolean => count === 1;
const needsPerson = (count: number): string =>
  `${count} ${isOne(count) ? 'needs' : 'need'} a person`;

type Column = (typeof Board.COLUMNS)[number];

/** A person's turn, with how many tickets wait for it. */
function Waiting({ count }: { count: number }) {
  return (
    <span
      title={needsPerson(count)}
      className="inline-flex items-baseline gap-1 font-mono text-caption font-medium text-(--tk-ask)"
    >
      <Icon name="person" size={16} className="shrink-0 self-center" />
      {count}
    </span>
  );
}

function LaneHead({
  column,
  count,
  waiting,
  onNew,
}: {
  column: Column;
  /** How many cards show, or "shown/total" while a filter hides some. */
  count: string;
  waiting: number;
  onNew?: () => void;
}) {
  return (
    <header className="tk-head relative mb-2 flex h-[42px] flex-none items-center gap-[7px] pl-0.5 whitespace-nowrap [box-shadow:0_1px_0_var(--color-line)] max-[699px]:hidden">
      <ColumnIcon id={column.id} color={column.color} size={16} />
      {/* NOTE: the name and the numbers differ in size and font, so they share a baseline. */}
      <div className="flex items-baseline gap-[7px]">
        <h2 className="font-semibold">{column.name}</h2>
        <span className="font-mono text-caption text-(--tk-text)">{count}</span>
        {waiting > 0 && (
          <>
            <i className="bg-muted -mr-[3px] -ml-px size-[3px] flex-none self-center rounded-full" />
            <Waiting count={waiting} />
          </>
        )}
      </div>
      {onNew && (
        <button
          type="button"
          aria-label="New ticket in Backlog"
          title="New ticket"
          onClick={onNew}
          className="tk-icon ml-auto size-[22px] hover:bg-(--tk-hover) [&_svg]:transition-transform [&_svg]:duration-300 hover:[&_svg]:rotate-90"
        >
          <Icon name="plus" size={11} strokeWidth="1.9" />
        </button>
      )}
      <span className="tk-hint tk-pop pointer-events-none absolute top-[38px] left-0 z-4 rounded-lg px-[11px] py-[7px] text-[12.5px] font-medium">
        {column.does}
      </span>
    </header>
  );
}

/** What letting go here does to the ticket in the hand, or why it cannot. */
function DropHint({ hint, takes }: { hint: string; takes: boolean }) {
  return (
    <p
      className={cx(
        'animate-pop pointer-events-none absolute inset-x-2.5 bottom-3 z-3 flex gap-[7px] rounded-lg px-[11px] py-[9px] text-[12.5px] leading-[1.35] font-medium [box-shadow:var(--tk-ring),0_8px_18px_-8px_rgb(0_0_0/0.28)]',
        takes ? 'bg-ink text-bg' : 'text-bad bg-(--tk-card)',
      )}
    >
      <Icon name={takes ? 'down' : 'no'} size={13} className="mt-0.5 shrink-0" />
      {hint}
    </p>
  );
}

/** How near its end a lane counts as scrolled to it. */
const FOLD_PX: number = 30;
/** How much of a card must show for it not to be under the fold. */
const CARD_SHOWN: number = 0.6;
/** What a press on "more" leaves in view of what showed before. */
const MORE_OVERLAP_PX: number = 110;

/** The cards of a lane that are under its fold, kept current as it scrolls and as `cards` change. */
function useBelow(lane: RefObject<HTMLDivElement | null>, cards: string) {
  const [below, setBelow] = useState<string[]>([]);
  const measure = () => {
    const box: HTMLDivElement | null = lane.current;
    if (!box) return;
    const end: number = box.scrollTop + box.clientHeight;
    const inLane: HTMLElement[] =
      box.scrollHeight - end < FOLD_PX ? [] : [...box.querySelectorAll<HTMLElement>('[data-card]')];

    const ids: string[] = inLane
      .filter((card) => card.offsetTop + card.offsetHeight * CARD_SHOWN > end - FOLD_PX)
      .map((card) => card.dataset.card ?? '');

    setBelow((was) => (was.join() === ids.join() ? was : ids));
  };
  const onResize = useEffectEvent(measure);
  // NOTE: the lane and its cards both change its fold: a resize of either measures again.
  useEffect(() => {
    if (!lane.current || !globalThis.ResizeObserver) return;
    const sizes = new ResizeObserver(() => onResize());
    sizes.observe(lane.current);
    for (const card of lane.current.children) sizes.observe(card);
    return () => sizes.disconnect();
  }, [lane, cards]);

  return { below, measure };
}

function MoreBelow({
  count,
  waiting,
  onMore,
}: {
  count: number;
  waiting: number;
  onMore: () => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-2 flex justify-center">
      <button
        type="button"
        title={`${count} more below${waiting ? `, ${needsPerson(waiting)}` : ''}`}
        onClick={onMore}
        className="tk-pop animate-pop pointer-events-auto inline-flex h-[30px] items-center gap-[7px] rounded-lg px-3 text-[12.5px] font-medium whitespace-nowrap"
      >
        {count} more
        {waiting > 0 && <Waiting count={waiting} />}
        <Icon name="down" size={12} className="text-muted" />
      </button>
    </div>
  );
}

type BoardDrag = ReturnType<typeof useBoardDrag>;

interface LanesView {
  board: BoardDrag;
  filter: Board.TicketFilter;
  /** Whether a filter hides some cards. */
  filtered: boolean;
  /** How many tickets each column holds, filter aside. */
  counts: Record<Board.ColumnId, number>;
  /** The ticket open beside the board. */
  selected?: string;
  onOpen: (id: string) => void;
  onAsk: OpenAsk;
  /** Left out for someone who can only read. */
  onNew?: () => void;
  canDrag: boolean;
}

/** How many cards Done shows before the rest folds away, and how many each press adds. */
const DONE_SHOWN: number = 8;
const DONE_MORE: number = 20;

/** A lane's cards, and how many more are below. */
function LaneCards({
  column,
  board: { byId, columns, active },
  filter,
  counts,
  selected,
  onOpen,
  onAsk,
  onNew,
  canDrag,
  hint,
}: LanesView & { column: Column; hint?: ReactNode }) {
  const lane = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(DONE_SHOWN);
  const all: string[] = columns[column.id];
  const ids: string[] = column.id === 'done' ? all.slice(0, limit) : all;
  const older: number = all.length - ids.length;
  const { below, measure } = useBelow(lane, `${ids.join()} ${older > 0}`);
  const total: number = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const onMore = () => {
    const top: number = (lane.current?.clientHeight ?? 0) - MORE_OVERLAP_PX;
    lane.current?.scrollBy({ top, behavior: isStill() ? 'auto' : 'smooth' });
  };

  return (
    <SortableContext id={column.id} items={ids} strategy={verticalListSortingStrategy}>
      <div
        ref={lane}
        data-lane={column.id}
        data-more={below.length ? '' : undefined}
        onScroll={measure}
        className="tk-lane relative -mx-[5px] flex min-h-0 flex-1 flex-col gap-[9px] overflow-y-auto overscroll-contain px-[5px] pt-[3px] pb-6"
      >
        {ids.map((id) => {
          const ticket: TicketSummary | undefined = byId.get(id);
          return (
            ticket && (
              <SortableCard
                key={id}
                ticket={ticket}
                q={filter.q}
                selected={id === selected}
                onOpen={onOpen}
                onAsk={onAsk}
                canDrag={canDrag}
              />
            )
          );
        })}
        {!total && column.id === 'backlog' && onNew && (
          <button type="button" onClick={onNew} className="tk-card min-h-0 text-left">
            <span className="tk-blob size-[18px]" />
            <span className="text-subtitle font-medium">Write the first ticket</span>
          </button>
        )}
        {older > 0 && (
          <button
            type="button"
            onClick={() => setLimit(limit + DONE_MORE)}
            className="h-8 flex-none rounded-md px-2 text-left text-[12.5px] text-(--tk-text) hover:bg-(--tk-hover)"
          >
            Show older
          </button>
        )}
      </div>
      {hint ??
        (below.length > 0 && !active && (
          <MoreBelow
            count={below.length + older}
            waiting={below.filter((id) => Board.isWaiting(byId.get(id))).length}
            onMore={onMore}
          />
        ))}
    </SortableContext>
  );
}

/** A lane out of the way: only its name and count, a press from open. A drop on it still counts. */
function Folded({
  column,
  count,
  isTarget,
  onUnfold,
}: {
  column: Column;
  count: string;
  isTarget: boolean;
  onUnfold: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Show ${column.name}, ${count}`}
      onClick={onUnfold}
      className={cx(
        'flex min-h-0 flex-1 flex-col items-center gap-2.5 rounded-[10px] py-[11px] transition-colors duration-160 hover:bg-(--tk-hover)',
        isTarget && '[box-shadow:inset_0_0_0_1.5px_var(--color-ink)]',
      )}
    >
      <ColumnIcon id={column.id} color={column.color} size={16} />
      <span className="text-muted font-mono text-caption">{count}</span>
      <span className="font-medium [writing-mode:vertical-rl]">{column.name}</span>
    </button>
  );
}

/** One column of the board. The whole of it is the drop target, header included. */
function Lane({
  column,
  folded,
  onUnfold,
  ...view
}: LanesView & { column: Column; folded: boolean; onUnfold: () => void }) {
  const { setNodeRef, isOver, over } = Dnd.useDroppable({ id: column.id });
  const { byId, columns, active } = view.board;
  const ids: string[] = columns[column.id];
  const total: number = view.counts[column.id];
  const count: string = view.filtered ? `${ids.length}/${total}` : String(total);
  const waiting: number = ids.filter((id) => Board.isWaiting(byId.get(id))).length;
  const hint: string | undefined = active && Board.dropHint(active, column.id);
  const takes: boolean = !!active && Board.dropsOn(active, column.id);
  // NOTE: over one of its cards counts too, and over the card in the hand once it moved in.
  const isUnder: boolean =
    isOver || (!!over && Board.columnAt(columns, String(over.id)) === column.id);

  return (
    <section
      ref={setNodeRef}
      aria-label={column.name}
      style={{ flexGrow: folded ? 0 : 1 }}
      className={cx(
        'relative mb-5 flex min-h-0 min-w-0 shrink basis-11 flex-col overflow-hidden rounded-[10px] bg-(--tk-lane) transition-[flex-grow,opacity,background-color] duration-[500ms,200ms,200ms] ease-[cubic-bezier(.4,0,.2,1)] max-[699px]:mb-0 max-[699px]:bg-transparent',
        !folded && 'min-[700px]:px-2.5',
        hint && !takes && !isUnder && 'opacity-50',
        isUnder && takes && 'bg-(--tk-ask-bg)',
      )}
    >
      {folded ? (
        <Folded column={column} count={count} isTarget={takes} onUnfold={onUnfold} />
      ) : (
        <>
          <LaneHead
            column={column}
            count={count}
            waiting={waiting}
            onNew={column.id === 'backlog' ? view.onNew : undefined}
          />
          <LaneCards
            column={column}
            {...view}
            hint={isUnder && hint ? <DropHint hint={hint} takes={takes} /> : undefined}
          />
        </>
      )}
    </section>
  );
}

/** The column a phone shows first. */
const FIRST_TAB: Board.ColumnId = 'review';

/** On a phone one column shows at a time, picked here. */
function LaneTabs({
  tab,
  onTab,
  board: { byId, columns },
}: Pick<LanesView, 'board'> & { tab: Board.ColumnId; onTab: (tab: Board.ColumnId) => void }) {
  return (
    <div
      role="group"
      aria-label="Column"
      className="-mx-1 mb-2.5 grid flex-none grid-cols-5 gap-0.5"
    >
      {Board.COLUMNS.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-pressed={tab === c.id}
          onClick={() => onTab(c.id)}
          className="text-muted aria-pressed:bg-panel2 aria-pressed:text-ink relative flex h-12 flex-col items-center justify-center gap-1 rounded-lg text-[11.5px] font-medium"
        >
          <span className="inline-flex items-center gap-[5px] font-mono">
            <ColumnIcon id={c.id} color={c.color} size={13} />
            {columns[c.id].length}
          </span>
          {c.name}
          {columns[c.id].some((id) => Board.isWaiting(byId.get(id))) && (
            <i className="bg-human absolute top-[5px] right-2 size-[7px] rounded-xs" />
          )}
        </button>
      ))}
    </div>
  );
}

/** What was unfolded by hand; it folds again with the next ticket that opens or closes. */
function useUnfolded(open?: string) {
  const [unfolded, setUnfolded] = useState<Board.ColumnId[]>([]);
  const [was, setWas] = useState(open);
  if (was !== open) {
    setWas(open);
    if (!was || !open) setUnfolded([]);
  }

  return { unfolded, unfold: (id: Board.ColumnId) => setUnfolded((all) => [...all, id]) };
}

/**
 * Which columns make room: Done on a narrow screen or beside an open ticket, and Backlog too where
 * that is not enough. The open ticket's own column never folds, and a press on one unfolds it.
 */
function useFolds(open?: Board.ColumnId | 'new') {
  const isNarrow: boolean = useMedia('(max-width: 999px)');
  const isPhone: boolean = useMedia(PHONE);
  const isOver: boolean = useMedia('(max-width: 1259px)');
  const isTight: boolean = useMedia('(max-width: 1399px)');
  const { unfolded, unfold } = useUnfolded(open);
  const isBeside: boolean = !!open && !isOver;
  const isIn = (id: Board.ColumnId): boolean => open === id || unfolded.includes(id);
  const done: boolean = !isPhone && !isIn('done') && (isNarrow || isBeside);
  const backlog: boolean = !isPhone && !isIn('backlog') && isBeside && (isTight || !done);

  return {
    isPhone,
    isFolded: (id: Board.ColumnId): boolean =>
      (id === 'done' && done) || (id === 'backlog' && backlog),
    unfold,
  };
}

/** The columns, with dragging: the drop targets, the announcements and the card under the pointer. */
function Lanes({ openColumn, ...view }: LanesView & { openColumn?: Board.ColumnId | 'new' }) {
  const { board } = view;
  const { isPhone, isFolded, unfold } = useFolds(openColumn);
  const [tab, setTab] = useState<Board.ColumnId>(FIRST_TAB);
  const announcements: Dnd.Announcements = announcementsOf(board);
  return (
    <Dnd.DndContext
      {...board.dnd}
      collisionDetection={collision}
      accessibility={{ screenReaderInstructions: DRAG_HOW, announcements }}
    >
      {isPhone && <LaneTabs tab={tab} onTab={setTab} board={board} />}
      <div className="flex min-h-0 flex-1 gap-2.5">
        {Board.COLUMNS.filter((c) => !isPhone || c.id === tab).map((c) => (
          <Lane
            key={c.id}
            column={c}
            folded={isFolded(c.id)}
            onUnfold={() => unfold(c.id)}
            {...view}
          />
        ))}
      </div>
      {/* NOTE: on the body, so no box of the board offsets or clips the card in the hand. */}
      {createPortal(
        <Dnd.DragOverlay>
          {board.active && (
            // NOTE: tilted inside, since dnd-kit measures the outer box and a tilt makes that bigger.
            <div>
              <div className="tk-card rotate-[1.4deg] cursor-grabbing [box-shadow:var(--tk-ring),var(--tk-lift)]">
                <TicketCard ticket={board.active} />
              </div>
            </div>
          )}
        </Dnd.DragOverlay>,
        document.body,
      )}
    </Dnd.DndContext>
  );
}

/** What can be open beside the board or over it. */
const BESIDE = ['ticket', 'plan', 'gate', 'new'] as const;
/** What stands for a new ticket where another would be named by its id. */
const NEW = 'new' as const;

type Opened = Partial<Record<(typeof BESIDE)[number], string>>;

/** The URL with `beside` in it, and the rest of `ticket`, `plan`, `gate` and `new` taken away. */
function withBeside(params: URLSearchParams, beside: Opened): URLSearchParams {
  const next: URLSearchParams = new URLSearchParams(params);
  for (const key of BESIDE) next.delete(key);
  for (const [key, value] of Object.entries(beside)) next.set(key, value);

  return next;
}

/** The URL for the pipeline view, or for the board. */
function withPipeline(params: URLSearchParams, on: boolean): URLSearchParams {
  const next: URLSearchParams = new URLSearchParams(params);
  if (on) next.set('view', 'pipeline');
  else next.delete('view');

  return next;
}

/** How much is open: a ticket over the board is one, and a plan or a decision over its ticket two. */
const depthOf = (params: URLSearchParams): number => BESIDE.filter((key) => params.has(key)).length;

/** Whether that ticket, or `new`, is what the URL has beside the board. */
const hasBeside = (params: URLSearchParams, beside: string): boolean =>
  beside === NEW ? params.has(NEW) : params.get('ticket') === beside;

const viewIn = (params: URLSearchParams) => ({
  filter: Board.readFilter(params),
  pipeline: params.get('view') === 'pipeline',
  ticketId: params.get('ticket') ?? undefined,
  isReading: params.has('plan'),
  gateId: params.get('gate') ?? undefined,
  isNew: params.has(NEW),
});

/** What the board shows, kept in the URL: a view can be shared, and Back brings it back. */
function useBoardView() {
  const [params, setParams] = useSearchParams();
  // NOTE: the URL lags what was just picked, so a quick second change builds on this, not on params.
  const latest = useRef(params);
  useEffect(() => {
    latest.current = params;
  }, [params]);

  const change = (next: URLSearchParams, replace: boolean = true) => {
    latest.current = next;
    setParams(next, { replace });
  };

  const setFilter: EditFilter = (edit) =>
    change(Board.writeFilter(latest.current, edit(Board.readFilter(latest.current))));

  const show = (beside: Opened = {}) => {
    const next: URLSearchParams = withBeside(latest.current, beside);
    // NOTE: what opens is a step of its own, so Back closes it; from ticket to ticket is none.
    change(next, depthOf(next) <= depthOf(latest.current));
  };

  const setPipeline = (on: boolean) => change(withPipeline(latest.current, on));
  /** Right also long after a render, as it asks what is open now. */
  const isOpen = (beside: string): boolean => hasBeside(latest.current, beside);

  return { ...viewIn(params), setFilter, setPipeline, show, isOpen };
}

/** Nothing in the pipeline matches: say so, with the way out. The board's lanes just stay empty. */
function NoMatches({ onClear }: { onClear: () => void }) {
  return (
    <div className="grid flex-1 place-content-center justify-items-center gap-3 pb-20 text-center">
      <p className="text-title font-medium">No tickets match</p>
      <button type="button" className="tk-btn tk-pri h-8" onClick={onClear}>
        Show all tickets
      </button>
    </div>
  );
}

const LEAVE_MS: number = 500;

/** `value`, and for a moment after it is gone the last one, so what showed it can leave. */
function useLinger<T>(value: T | undefined): T | undefined {
  const [last, setLast] = useState(value);
  if (value !== undefined && value !== last) setLast(value);
  useEffect(() => {
    if (value !== undefined || last === undefined) return;
    const timer = setTimeout(() => setLast(undefined), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [value, last]);

  return value ?? last;
}

const SIDE_STYLE: CSSProperties & Record<'--away', string> = { '--away': 'var(--side-away)' };

/** What is open beside the board; over it where there is no room, and all of a phone. */
function Side({ leaving, children }: { leaving: boolean; children: ReactNode }) {
  return (
    <aside
      aria-label="Open ticket"
      inert={leaving}
      style={SIDE_STYLE}
      className="tk-side tk-settle z-12 flex w-[424px] max-w-full flex-none flex-col p-px pb-5 [--side-away:-448px] max-[1399px]:w-[400px] max-[1399px]:[--side-away:-424px] max-[1259px]:absolute max-[1259px]:inset-y-0 max-[1259px]:right-0 max-[1259px]:[--side-away:0px] max-[699px]:bg-bg max-[699px]:fixed max-[699px]:inset-x-0 max-[699px]:top-0 max-[699px]:bottom-14 max-[699px]:z-30 max-[699px]:w-auto max-[699px]:p-2"
    >
      {children}
    </aside>
  );
}

/** Forge stopped answering: what shows is from before, and says from when. */
function Trouble() {
  const { down, since, trying, retry } = useBoardTrouble();
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-[26px] z-40 flex justify-center px-4 max-[699px]:bottom-[70px]"
    >
      {down && (
        <p className="bg-ink text-bg animate-pop pointer-events-auto flex min-h-[42px] items-center gap-2.5 rounded-[10px] py-1.5 pr-1.5 pl-3.5 text-[13.5px] [box-shadow:var(--tk-lift)]">
          <i className={cx('size-2.5 rounded-full', trying ? 'tk-blob' : 'bg-bad')} />
          <span>
            <b className="font-semibold">Can’t reach forge.</b>{' '}
            <span className="opacity-78">This is from {ago(since)}.</span>
          </span>
          <button
            type="button"
            disabled={trying}
            onClick={retry}
            className="bg-bg text-ink h-[30px] rounded-md px-3 font-medium transition-opacity hover:opacity-84 disabled:opacity-60"
          >
            {trying ? 'Trying…' : 'Try again'}
          </button>
        </p>
      )}
    </div>
  );
}

// NOTE: clipped, not hidden: the focus going to a panel still coming in would scroll the board.
const FRAME =
  'relative -mb-6 flex h-dvh min-h-[480px] flex-col gap-4 overflow-clip px-7 pt-[22px] max-[699px]:h-[calc(100dvh-3.5rem)] max-[699px]:px-4 max-[699px]:pt-4';

/** A lane before forge answers, where `Lane` puts the real one. */
function LaneSkeleton({
  column,
  folded,
  cards,
}: {
  column: Column;
  folded: boolean;
  cards: number;
}) {
  if (folded)
    return (
      <div className="mb-5 flex shrink basis-11 flex-col items-center gap-2.5 rounded-[10px] bg-(--tk-lane) py-[11px]">
        <ColumnIcon id={column.id} color={column.color} size={16} />
        <span className="orbit-sk h-4 w-4 rounded" />
        <span className="font-medium [writing-mode:vertical-rl]">{column.name}</span>
      </div>
    );

  return (
    <div className="mb-5 flex min-h-0 min-w-0 shrink grow basis-11 flex-col overflow-hidden rounded-[10px] bg-(--tk-lane) max-[699px]:mb-0 max-[699px]:bg-transparent min-[700px]:px-2.5">
      <span className="mb-2 flex h-[42px] flex-none items-center gap-[7px] pl-0.5 font-semibold [box-shadow:0_1px_0_var(--color-line)] max-[699px]:hidden">
        <ColumnIcon id={column.id} color={column.color} size={16} />
        {column.name}
        <span className="orbit-sk h-3 w-3.5 rounded" />
        {/* NOTE: where tickets mostly wait for a person. */}
        {(column.id === 'plan' || column.id === 'review') && (
          <span className="orbit-sk h-4 w-7 rounded" />
        )}
      </span>
      <div className="-mx-[5px] flex flex-col gap-[9px] px-[5px] pt-[3px]">
        {Array.from({ length: cards }, (_, n) => (
          <span key={n} className="tk-card">
            <span className="orbit-sk my-[3px] h-2.5 w-12 rounded" />
            <span className="flex flex-col gap-[5px] py-[2.5px]">
              <span className="orbit-sk h-3.5 w-4/5 rounded-md" />
              <span className="orbit-sk h-3.5 w-1/2 rounded-md" />
            </span>
            <span className="orbit-sk mt-auto h-[18px] w-20 rounded-md" />
          </span>
        ))}
      </div>
    </div>
  );
}

/** The board before forge answers: its header and lanes in their places, still blank. */
function BoardSkeleton() {
  const { isPhone, isFolded } = useFolds();
  return (
    <div role="status" aria-label="Loading tickets" className={FRAME}>
      <div className="flex flex-none flex-wrap items-end justify-between gap-x-5 gap-y-3.5">
        <div className="flex max-w-[560px] min-w-0 flex-[1_1_360px] flex-col gap-[9px]">
          <span className="text-display font-bold">Tickets</span>
          <div className="flex flex-col gap-[7px] max-[699px]:hidden">
            <span className="orbit-sk h-1 rounded-sm" />
            <span className="orbit-sk h-4 rounded-md" />
          </div>
        </div>
        <div className="flex max-w-full min-w-0 items-center gap-2 max-[1179px]:flex-wrap max-[699px]:flex-[1_1_100%]">
          <span className="orbit-sk h-[34px] w-[180px] rounded-[7px] max-[699px]:w-auto max-[699px]:flex-[1_1_200px]" />
          <span className="orbit-sk h-[34px] w-[130px] rounded-[7px] min-[700px]:order-4 max-[699px]:w-[34px]" />
          <span className="orbit-sk h-[34px] w-[278px] rounded-[7px]" />
          <span className="orbit-sk h-[34px] w-[70px] rounded-[7px]" />
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        {isPhone && <span className="orbit-sk -mx-1 mb-2.5 h-12 rounded-lg" />}
        <div className="flex min-h-0 flex-1 gap-2.5">
          {Board.COLUMNS.filter((c) => !isPhone || c.id === FIRST_TAB).map((c, i) => (
            <LaneSkeleton key={c.id} column={c} folded={isFolded(c.id)} cards={3 - (i % 2)} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** What the filter leaves of the tickets, and how many each column holds without it. */
function useShown(tickets: TicketSummary[], filter: Board.TicketFilter) {
  const me: string = useMe()?.email ?? '';
  const nameOf = useNameOf();
  const isOnBoard = (t: TicketSummary): boolean => filter.closed || !Board.isClosed(t);
  const isShown = (t: TicketSummary): boolean =>
    isOnBoard(t) && Board.inScope(t, filter.scope, me) && Board.matchesFilter(t, filter, nameOf);

  const onBoard: TicketSummary[] = tickets.filter(isOnBoard);
  const shown: TicketSummary[] = onBoard.filter(isShown);
  const columns: Board.ColumnMap = Board.toColumns(onBoard);
  const counts: Record<Board.ColumnId, number> = {
    backlog: columns.backlog.length,
    plan: columns.plan.length,
    build: columns.build.length,
    review: columns.review.length,
    done: columns.done.length,
  };

  return { isShown, shown, filtered: shown.length !== onBoard.length, counts };
}

type BoardView = ReturnType<typeof useBoardView>;

/** What is open beside the board, or was a moment ago and is on its way out. */
function useBeside(tickets: TicketSummary[], { ticketId, isNew, isReading }: BoardView) {
  const couldWrite: boolean = useStaysTrue(useCan('tickets:write'));
  const open: TicketSummary | undefined = tickets.find((t) => t.id === ticketId);
  const isWriting: boolean = isNew && couldWrite;
  const beside: string | undefined = isWriting ? NEW : open?.id;
  const lingering: string | undefined = useLinger(beside);
  const panel: TicketSummary | undefined = tickets.find((t) => t.id === lingering);
  const read: TicketRead = useTicketQuietly(panel?.id);
  const plan: ArtifactSummary | undefined = latestPlan(read.ticket);
  const isReaderOpen: boolean = isReading && !!open && !!plan;

  return { open, isWriting, beside, lingering, panel, read, plan, isReaderOpen };
}

type Beside = ReturnType<typeof useBeside>;

/** Gives the focus to a ticket's card, for when what was open beside it closes. */
function focusCard(page: HTMLElement | null, id: string): void {
  page
    ?.querySelector<HTMLElement>(`[data-card="${globalThis.CSS.escape(id)}"]`)
    ?.focus({ preventScroll: true });
}

/** The board's keys: N, V, and Escape, which closes what is open. */
function useBoardKeys(
  page: RefObject<HTMLElement | null>,
  { beside, isReaderOpen }: Beside,
  view: BoardView,
  isDragged: boolean,
  close: () => void,
  onNew?: () => void,
): void {
  // NOTE: a panel moves the columns and the other view unmounts them, so both wait for a drag to end.
  useShortcut('n', () => !isDragged && !isReaderOpen && onNew?.());
  useShortcut('v', () => !isDragged && !isReaderOpen && view.setPipeline(!view.pipeline));

  useEscape(() => {
    if (!beside || isDragged || isReaderOpen) return;
    // NOTE: the filter menu closes itself first.
    if (page.current?.querySelector('[role="dialog"]')) return;
    close();
  });
}

/** What the board does once forge has taken a decision or a new ticket. */
function useAnswers(
  page: RefObject<HTMLElement | null>,
  sky: RefObject<HTMLElement | null>,
  view: BoardView,
  draft: TicketDraft,
) {
  // NOTE: forge can answer long after the person went on, to another ticket or off the board.
  const isStillOpen = (beside: string): boolean => !!page.current && view.isOpen(beside);
  const onDecided = (id: string, rejected: boolean) => {
    if (!isStillOpen(id)) return;
    if (rejected) tear(page.current, sky.current);
    view.show();
  };
  /** Opens the decision of that gate over its ticket, or closes the one that is open. */
  const onGate = (id: string, gate?: string) => {
    if (gate || isStillOpen(id)) view.show({ ticket: id, ...(gate && { gate }) });
  };

  const creating = useCreate({ draft, onDraft: editTicketDraft }, () => {
    editTicketDraft(() => BLANK_DRAFT);
    if (isStillOpen(NEW)) view.show();
  });

  return { onDecided, onGate, creating };
}

type Answers = ReturnType<typeof useAnswers>;

/** The open ticket or the new one being written, in its place beside the board. */
function SidePanel({
  beside: { beside, lingering, panel, read },
  answers: { onDecided, onGate, creating },
  gateId,
  show,
  onClose,
}: {
  beside: Beside;
  answers: Answers;
  gateId?: string;
  show: BoardView['show'];
  onClose: () => void;
}) {
  const { ticket: draft, changes } = useDrafts();
  if (!panel && lingering !== NEW) return null;

  return (
    <Side leaving={!beside}>
      {panel ? (
        <TicketPanel
          key={panel.id}
          ticket={panel}
          read={read}
          changes={changes[panel.gate?.id ?? ''] ?? ''}
          onChanges={(text) => panel.gate && writeChanges(panel.gate.id, text)}
          gateId={gateId}
          onGate={(gate) => onGate(panel.id, gate)}
          onPlan={() => show({ ticket: panel.id, plan: '1' })}
          onDecided={(rejected) => onDecided(panel.id, rejected)}
          onClose={onClose}
        />
      ) : (
        <NewTicketPanel
          draft={draft}
          onDraft={editTicketDraft}
          onClose={onClose}
          creating={creating}
        />
      )}
    </Side>
  );
}

type OpenTicket = (id: string) => void;

// NOTE: a drop that approves reads the comments first, and the person may be off the board by then.
function useOpenDropped(
  page: RefObject<HTMLDivElement | null>,
  { show }: Pick<BoardView, 'show'>,
): OpenTicket {
  const openDropped: OpenTicket = (id) => {
    if (page.current) show({ ticket: id });
  };

  return openDropped;
}

function TicketBoard() {
  const tickets: TicketSummary[] = useTickets();
  const canWrite: boolean = useCan('tickets:write');
  const canDecide: boolean = useCan('gates:decide');
  // NOTE: kept between renders: a dropped order shows only as long as the list is the same one.
  const movable: TicketSummary[] = useMemo(
    () => (canDecide ? tickets : tickets.map(Board.withoutGate)),
    [tickets, canDecide],
  );

  const view: BoardView = useBoardView();
  const { filter, pipeline, setFilter, show } = view;
  const drafts = useDrafts();
  const page = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const sky = useRef<HTMLDivElement>(null);
  const { isShown, shown, filtered, counts } = useShown(tickets, filter);
  const epics: TicketSummary[] = tickets.filter(Board.isEpic);
  const beside: Beside = useBeside(tickets, view);
  const { open, plan, isReaderOpen } = beside;
  const answers: Answers = useAnswers(page, sky, view, drafts.ticket);
  const toggle = (id: string) => (id === view.ticketId ? show() : show({ ticket: id }));
  // NOTE: a ticket without a plan to read stays open beside the board, which says so.
  const openAsk: OpenAsk = (ticket) => show(askOf(ticket));
  const openDropped: OpenTicket = useOpenDropped(page, view);
  const drag = useBoardDrag(movable, movable.filter(isShown), openDropped);
  // NOTE: the drag works on tickets without the gates this person cannot decide; the cards show all.
  const byId: ById = useMemo(() => new Map(tickets.map((t) => [t.id, t])), [tickets]);
  const board: BoardDrag = { ...drag, byId };
  const onNew: (() => void) | undefined = canWrite ? () => show({ new: '1' }) : undefined;
  const close = () => {
    show();
    if (beside.beside) focusCard(page.current, beside.beside);
  };

  useHighlight(body, filter.q);
  useCardMotion(page, sky, !!drag.active);
  useBoardKeys(page, beside, view, !!drag.active, close, onNew);

  return (
    <div ref={page} className={FRAME}>
      <div inert={isReaderOpen} className="flex min-h-0 flex-1 flex-col gap-4">
        <BoardToolbar
          covered={isReaderOpen}
          tickets={tickets}
          epics={epics}
          filter={filter}
          onFilter={setFilter}
          pipeline={pipeline}
          onPipeline={view.setPipeline}
          onNew={onNew}
          counts={counts}
        />
        <div className="relative flex min-h-0 flex-1 gap-6">
          <div ref={body} className="flex min-h-0 min-w-0 flex-1 flex-col">
            {pipeline && filtered && !shown.length && (
              <NoMatches onClear={() => setFilter(() => Board.NO_FILTER)} />
            )}
            {pipeline && (!filtered || shown.length > 0) && (
              <PipelineTable tickets={shown} selected={open?.id} onOpen={toggle} />
            )}
            {!pipeline && (
              <Lanes
                board={board}
                filter={filter}
                filtered={filtered}
                counts={counts}
                selected={open?.id}
                openColumn={beside.isWriting ? NEW : open && Board.columnOf(open)}
                onOpen={toggle}
                onAsk={openAsk}
                onNew={onNew}
                canDrag={canWrite}
              />
            )}
          </div>
          <SidePanel
            beside={beside}
            answers={answers}
            gateId={view.gateId}
            show={show}
            onClose={close}
          />
        </div>
      </div>
      {isReaderOpen && open && plan && (
        <PlanReader
          key={open.id}
          ticket={open}
          read={beside.read}
          artifact={plan}
          draft={drafts.plans[open.id] ?? NO_DRAFT}
          onDraft={editPlanDraft(open.id)}
          onDecided={() => {
            editPlanDraft(open.id)(() => NO_DRAFT);
            answers.onDecided(open.id, false);
          }}
          onClose={() => show({ ticket: open.id })}
        />
      )}
      <div
        ref={sky}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-13 overflow-hidden"
      />
      <Trouble />
    </div>
  );
}

export function Component() {
  return (
    <Suspense fallback={<BoardSkeleton />}>
      <TicketBoard />
    </Suspense>
  );
}
