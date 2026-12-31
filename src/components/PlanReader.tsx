import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useArtifact, useCan, usePlanComments, useSentDecision } from '../api/queries';
import { PlanCommentsRail, useWriter, type Judged, type Writer } from './PlanComments';
import type { PlanCommentsRead, TicketRead } from '../api/queries';
import type { ArtifactSummary, TicketSummary } from '../api/types';
import { ReadProblem, isPlanCurrent, type OnDecided } from './TicketPanel';
import { waitsForPlanApproval } from '../lib/board';
import { isLink } from '../lib/artifacts';
import { isStill, useMedia } from '../lib/media';
import * as Plan from '../lib/planComments';
import { foldedAt, goToPart } from '../lib/planSections';
import { rem } from '../lib/scale';
import { useEscape } from '../lib/shortcut';
import { ArtifactContent, OpenInArtifacts } from './ArtifactLink';
import { PlanContents, PlanText } from './PlanText';
import { Icon } from './ui';

const HIGHLIGHT: string = 'plan-comment';
const HIGHLIGHT_OPEN: string = 'plan-comment-open';

/** Marks the words that have a comment, the open one stronger, with the browser's own highlights. */
function useMarks(
  plan: RefObject<HTMLElement | null>,
  comments: Plan.Marked[],
  open?: string,
): void {
  useEffect(() => {
    const box: HTMLElement | null = plan.current;
    if (!box || !globalThis.CSS?.highlights) return;
    const rangesOf = (some: Plan.Marked[]): Range[] =>
      some.map((c) => Plan.rangeOf(box, c)).filter((r) => r !== undefined);
    CSS.highlights.set(
      HIGHLIGHT,
      new Highlight(...rangesOf(comments.filter((c) => c.id !== open))),
    );
    CSS.highlights.set(
      HIGHLIGHT_OPEN,
      new Highlight(...rangesOf(comments.filter((c) => c.id === open))),
    );
    return () => {
      CSS.highlights.delete(HIGHLIGHT);
      CSS.highlights.delete(HIGHLIGHT_OPEN);
    };
  });
}

/** The least room above a comment in the rail: its title, then the comment before it. */
const RAIL_TOP: number = 56;
const GAP: number = 6;
/** From the top of a comment to its first line, which goes level with the words. */
const CARD_PAD: number = 9;
/** The room under a plan's text, as its `pb-20`. */
const PLAN_END: number = 80;

/**
 * The room the plan needs under its text so that it scrolls as far as the comments reach. The rail
 * is shorter than the plan, by the form under it, and its last comment can end below the last line.
 */
function roomFor(commentsEnd: number, plan: HTMLElement, rail: HTMLElement): number {
  const text: Element | null = plan.firstElementChild;
  if (!(text instanceof HTMLElement) || !rail.parentElement) return 0;
  const form: number = plan.clientHeight - rail.parentElement.clientHeight;

  return commentsEnd + form - text.offsetTop - text.offsetHeight;
}

/**
 * Puts a card level with its words but not above `least`, and says where the next one may go. The
 * comments on earlier versions have no words here, and go right under the card before them.
 */
function placeCard(
  card: HTMLElement,
  words: Range | Element | undefined,
  box: HTMLElement,
  least: number,
): number {
  const at: number = words
    ? words.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - CARD_PAD
    : least;

  const top: number = Math.max(least, at);
  card.style.top = `${top}px`;

  return top + card.offsetHeight + GAP;
}

/** Places a card beside its words, or lets it flow, and answers where the next one may go. */
function place(
  card: HTMLElement | null,
  words: Range | Element | undefined,
  box: HTMLElement,
  next: number,
  beside: boolean,
): number {
  if (!card) return next;
  if (beside) {
    const after: number = placeCard(card, words, box, next);

    return after;
  }

  card.style.removeProperty('top');

  return next;
}

/** Places every comment, and answers where the last one ends. */
function placeAll(
  box: HTMLElement,
  list: HTMLElement,
  comments: Plan.Marked[],
  beside: boolean,
): number {
  const end: number = comments.reduce((next, comment) => {
    const card: HTMLElement | null = list.querySelector(`[data-comment="${comment.id}"]`);
    const words: Range | undefined = Plan.rangeOf(box, comment);
    // NOTE: folded words still have a place, over the section below, so the title stands in for them.
    const shown: Range | Element | undefined = (words && foldedAt(words)) ?? words;
    const after: number = place(card, shown, box, next, beside);

    return after;
  }, RAIL_TOP);

  const earlier: HTMLElement | null = list.querySelector('[data-earlier]');
  const last: number = place(earlier, undefined, box, end, beside);

  return last;
}

/** Keeps each comment beside the plan level with its words, one under the other when they are close. */
function useLevel(
  plan: RefObject<HTMLElement | null>,
  rail: RefObject<HTMLElement | null>,
  comments: Plan.Marked[],
  beside: boolean,
): () => void {
  const level = (): void => {
    const [box, list] = [plan.current, rail.current];
    if (!box || !list) return;
    const end: number = placeAll(box, list, comments, beside);
    const room: number = beside ? roomFor(end, box, list) : 0;
    box.style.paddingBottom = room > 0 ? `max(${rem(PLAN_END)}, ${room}px)` : '';
    list.style.transform = beside ? `translateY(${-box.scrollTop}px)` : '';
  };

  // NOTE: no dependencies, since a comment grows as it is typed.
  useLayoutEffect(level);

  // NOTE: a section that opens or folds moves the words. Its event does not bubble, so it is caught.
  useEffect(() => {
    const box: HTMLElement | null = plan.current;
    box?.addEventListener('toggle', level, true);

    return () => box?.removeEventListener('toggle', level, true);
  });

  return level;
}

interface Spot {
  words: Plan.PickedWords;
  x: number;
  y: number;
}

/** The room the button for picked words needs above them, at each side, and between the two. */
const SPOT_ABOVE: number = 46;
const SPOT_LIFT: number = 40;
const SPOT_SIDE: number = 64;
const SPOT_GAP: number = 8;

/** The words picked in the plan now, and where the button for them goes. */
function spotIn(box: HTMLElement): Spot | undefined {
  const selection: Selection | null = document.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return undefined;
  const range: Range = selection.getRangeAt(0);
  const words: Plan.PickedWords | undefined = Plan.wordsIn(box, range);
  if (!words) return undefined;
  const [at, home] = [range.getBoundingClientRect(), box.getBoundingClientRect()];
  const isBelow: boolean = at.top - home.top < SPOT_ABOVE || matchMedia('(hover: none)').matches;
  const x: number = (at.left + at.right) / 2 - home.left;

  return {
    words,
    x: Math.max(SPOT_SIDE, Math.min(box.clientWidth - SPOT_SIDE, x)),
    y: (isBelow ? at.bottom + SPOT_GAP : at.top - SPOT_LIFT) - home.top + box.scrollTop,
  };
}

/** How long a selection rests before it is read. */
const PICK_REST_MS: number = 200;

/** Runs `onRest` once a selection rests with nothing held down. Returns how to stop. */
function followSelection(onRest: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  let held: boolean = false;
  const stop = new AbortController();
  const { signal } = stop;
  const read = () => {
    clearTimeout(timer);
    timer = setTimeout(() => !held && onRest(), PICK_REST_MS);
  };

  const onUp = () => {
    held = false;
    read();
  };

  document.addEventListener('pointerdown', () => (held = true), { capture: true, signal });
  document.addEventListener('pointerup', onUp, { capture: true, signal });
  document.addEventListener('pointercancel', onUp, { capture: true, signal });
  document.addEventListener('selectionchange', read, { signal });

  return () => {
    clearTimeout(timer);
    stop.abort();
  };
}

/** The words picked in the plan, read once the hand lets go of them. */
function usePicked(plan: RefObject<HTMLElement | null>, on: boolean) {
  const [spot, setSpot] = useState<Spot>();
  useEffect(() => {
    if (!on) return;

    return followSelection(() => plan.current && setSpot(spotIn(plan.current)));
  }, [on, plan]);

  const drop = () => {
    document.getSelection()?.removeAllRanges();
    setSpot(undefined);
  };

  return { spot, drop };
}

/** The button beside the part of the plan under the pointer, to comment on all of it. */
interface PartBeside {
  part: HTMLElement;
  top: number;
}

function besideOf(e: ReactPointerEvent<HTMLElement>): PartBeside | undefined {
  const part = e.target instanceof Element && e.target.closest<HTMLElement>('[data-line]');
  if (!part || /^H\d$/.test(part.tagName)) return undefined;
  const box: HTMLElement = e.currentTarget;
  const top: number =
    part.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;

  return { part, top };
}

/** Scrolls to where a comment is, opening its section, unless it is on another version of the plan. */
function scrollToLines(
  box: HTMLElement | null,
  comment: Plan.Marked,
  plan: Plan.PlanVersion,
): void {
  if (!box || !Plan.isOn(comment, plan)) return;
  const [part] = Plan.partsOn(box, comment.start_line, comment.end_line);
  if (part) goToPart(box, part);
}

/** Scrolls the plan until the open comment is above the form under the rail. */
function showComment(plan: HTMLElement | null, rail: HTMLElement | null, id?: string): void {
  const card: Element | null | undefined = rail?.querySelector(`[data-comment="${id}"]`);
  const view: HTMLElement | null | undefined = rail?.parentElement;
  if (!plan || !card || !view) return;
  const hidden: number = card.getBoundingClientRect().bottom - view.getBoundingClientRect().bottom;
  if (hidden > 0) plan.scrollBy({ top: hidden + GAP, behavior: isStill() ? 'auto' : 'smooth' });
}

interface Point {
  x: number;
  y: number;
  /** What is drawn there: folded words have a place too, over the section below them. */
  on: Node;
}

const isIn = ({ left, right, top, bottom }: DOMRect, { x, y }: Point): boolean =>
  x >= left && x <= right && y >= top && y <= bottom;

/** The comment whose words are at that point of the screen. */
const commentAt = (
  box: HTMLElement,
  comments: Plan.Marked[],
  point: Point,
): Plan.Marked | undefined =>
  comments.find((c) => {
    const words: Range | undefined = Plan.rangeOf(box, c);
    if (!words?.intersectsNode(point.on)) return false;

    return [...words.getClientRects()].some((rect) => isIn(rect, point));
  });

/** Marks the comments in the plan and keeps them beside it, with the open one in view. */
function useCommentsBeside(
  plan: RefObject<HTMLElement | null>,
  rail: RefObject<HTMLElement | null>,
  comments: Plan.Marked[],
  open?: string,
): () => void {
  const isBeside: boolean = !useMedia('(max-width: 899px)');
  useMarks(plan, comments, open);
  const level = useLevel(plan, rail, comments, isBeside);
  useEffect(() => {
    if (isBeside) showComment(plan.current, rail.current, open);
  }, [plan, rail, isBeside, open]);

  return level;
}

/** Beside the part under the pointer, to comment on all of it. */
function PartButton({ top, onComment }: { top: number; onComment: () => void }): ReactNode {
  return (
    <div className="pointer-events-none absolute inset-x-6 flex justify-center" style={{ top }}>
      <span className="flex w-full max-w-[680px] justify-end">
        <button
          type="button"
          aria-label="Comment on this part"
          title="Comment on this part"
          className="tk-icon pointer-events-auto"
          onClick={(e) => {
            e.stopPropagation();
            onComment();
          }}
        >
          <Icon name="comment" size={15} strokeWidth="1.4" />
        </button>
      </span>
    </div>
  );
}

/** Beside the picked words, to comment on them. */
function WordsButton({ spot, onComment }: { spot: Spot; onComment: () => void }): ReactNode {
  return (
    <button
      type="button"
      className="tk-btn tk-pri animate-pop absolute z-2 h-8 -translate-x-1/2"
      style={{ left: spot.x, top: spot.y }}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation();
        onComment();
      }}
    >
      <Icon name="comment" />
      Comment
    </button>
  );
}

interface Pane {
  plan: RefObject<HTMLDivElement | null>;
  version: Plan.PlanVersion;
  spot?: Spot;
  canComment: boolean;
  onComment: (words: Plan.PickedWords) => void;
  onPress: (point: Point) => void;
  onScroll: () => void;
}

/** The plan's text, where words or a whole part are picked, with the buttons that comment on them. */
function PlanPane({
  plan,
  version,
  spot,
  canComment,
  onComment,
  onPress,
  onScroll,
  children,
}: Pane & { children: ReactNode }): ReactNode {
  const [beside, setBeside] = useState<PartBeside>();
  const onPart = (): void => {
    if (!plan.current || !beside) return;
    const words: Plan.PickedWords = Plan.wholePart(plan.current, beside.part);
    onComment(words);
  };

  return (
    // NOTE: the words themselves are read and picked here; the comments on them are the buttons beside.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events
    <div
      ref={plan}
      data-plan={version.id}
      data-version={version.modified}
      className="relative min-h-0 min-w-0 flex-1 overflow-y-auto px-6 pt-[22px] pb-20"
      onScroll={onScroll}
      onPointerOver={(e) => {
        // NOTE: read now: React may run an updater after the event has lost its currentTarget.
        const over: PartBeside | undefined = besideOf(e);
        if (over) setBeside(over);
      }}
      onClick={(e) => onPress({ x: e.clientX, y: e.clientY, on: e.target as Node })}
    >
      <div className="mx-auto max-w-[680px] pr-9">{children}</div>
      {canComment && beside && <PartButton top={beside.top} onComment={onPart} />}
      {canComment && spot && <WordsButton spot={spot} onComment={() => onComment(spot.words)} />}
    </div>
  );
}

/** Escape lets go of the picked words first, then of the open comment, then of the plan. */
function useReaderEscape(
  drop: (() => void) | undefined,
  writer: Writer,
  onClose: () => void,
): void {
  useEscape((e) => {
    e.preventDefault();
    if (drop) drop();
    else if (writer.openId) void writer.save();
    else onClose();
  });
}

type JudgedText = Judged & {
  /** The plan's text, or nothing for a link and for one that is not read. */
  content?: string;
};

interface ShownCards {
  read: PlanCommentsRead;
  writer: Writer;
  canWrite: boolean;
  isLocked: boolean;
  /** Every card, in the order of the plan. */
  cards: Plan.Marked[];
  /** The cards whose words are on this version. */
  placed: Plan.Marked[];
  hasRail: boolean;
}

/** The comments on the plan with the one being typed, and whether this person can add to them. */
function useCards({ ticket, version, content, draft, onDraft }: JudgedText): ShownCards {
  const read: PlanCommentsRead = usePlanComments(ticket.id);
  const writer: Writer = useWriter(ticket.id, read.comments, draft, onDraft);
  const isWaiting: boolean = waitsForPlanApproval(ticket);
  const canWrite: boolean = useCan('tickets:write') && isWaiting && content !== undefined;
  // NOTE: the plan closes once forge has the decision, so no comment is added meanwhile.
  const isLocked: boolean = useSentDecision(ticket.gate?.id).pending || writer.isSaving;
  const all: Plan.Marked[] = Plan.cardsOf(read.comments, draft.writing);
  const cards: Plan.Marked[] = Plan.inPlanOrder(all);
  const placed: Plan.Marked[] = cards.filter((card) => Plan.isOn(card, version));
  const hasRail: boolean = isWaiting || Plan.hasCards(cards) || !!read.error;

  return { read, writer, canWrite, isLocked, cards, placed, hasRail };
}

/** A press on words that have a comment opens it, and one beside them closes what is open. */
function pressAt(
  box: HTMLElement | null,
  placed: Plan.Marked[],
  writer: Writer,
  point: Point,
): void {
  if (!box || !document.getSelection()?.isCollapsed) return;
  const pressed: Plan.Marked | undefined = commentAt(box, placed, point);
  void (pressed ? writer.open(pressed) : writer.save());
}

interface Presses {
  onOpen: (card: Plan.Marked) => void;
  onPress: (point: Point) => void;
}

/** What opening a card does, and a press on the plan's words. */
function usePresses(
  plan: RefObject<HTMLElement | null>,
  version: Plan.PlanVersion,
  { placed, writer, isLocked }: Pick<ShownCards, 'placed' | 'writer' | 'isLocked'>,
): Presses {
  const onOpen = (card: Plan.Marked): void => {
    void writer.open(card);
    scrollToLines(plan.current, card, version);
  };

  const onPress = (point: Point): void => {
    if (!isLocked) pressAt(plan.current, placed, writer, point);
  };

  return { onOpen, onPress };
}

/** The plan and the comments on it, which it takes while it waits for approval. */
function Reading({
  onClose,
  children,
  ...judged
}: JudgedText & {
  onClose: () => void;
  /** What shows in place of a plan without a text. */
  children: ReactNode;
}): ReactNode {
  const { version, content } = judged;
  const plan = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const { placed, hasRail, ...shown } = useCards(judged);
  const { writer, canWrite, isLocked } = shown;
  const { onOpen, onPress } = usePresses(plan, version, { placed, writer, isLocked });
  const canComment: boolean = canWrite && !isLocked;
  const { spot, drop } = usePicked(plan, canComment);
  const level: () => void = useCommentsBeside(plan, rail, placed, writer.openId);
  useReaderEscape(spot && drop, writer, onClose);
  const onComment = (words: Plan.PickedWords): void => {
    void writer.begin(words);
    drop();
  };

  const pane: Pane = { plan, version, spot, canComment, onComment, onPress, onScroll: level };

  return (
    <div className="flex min-h-0 flex-1 max-[899px]:flex-col">
      {content !== undefined && <PlanContents content={content} box={plan} />}
      <PlanPane {...pane}>
        {content === undefined ? children : <PlanText>{content}</PlanText>}
      </PlanPane>
      {hasRail && <PlanCommentsRail rail={rail} onOpen={onOpen} {...shown} {...judged} />}
    </div>
  );
}

/** Why a plan that does not show cannot be approved here. */
function whyUnseen(isRead: boolean, hasFailed: boolean): string | undefined {
  if (isRead) return undefined;
  const why: string = hasFailed
    ? 'The plan could not be read. You can still ask for changes.'
    : 'The plan is still loading.';

  return why;
}

/** The plan as forge has it: its text to comment on, a link, or why there is nothing to read. */
function Content({
  artifact,
  ...reading
}: { artifact: ArtifactSummary } & Omit<
  Parameters<typeof Reading>[0],
  'content' | 'version' | 'whyNot' | 'children'
>) {
  const { id, modified } = artifact;
  const { data, error } = useArtifact(id, modified);
  const isText: boolean = !!data && !isLink(data.content);

  return (
    <Reading
      content={isText ? data?.content : undefined}
      version={artifact}
      whyNot={whyUnseen(!!data, !!error)}
      {...reading}
    >
      <ArtifactContent id={id} modified={modified} />
    </Reading>
  );
}

/** Gives the focus back on closing to what had it: the board under the reader takes none meanwhile. */
function useFocusBack(): void {
  const [opener] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    },
    [opener],
  );
}

/** Why the plan on screen takes no comments and no decision. */
const whyNoGate = (waits: boolean): string =>
  waits ? 'It waits for an approver.' : 'It is not waiting for approval, so it takes no comments.';

/** A ticket's plan at full size over the board. While it waits for approval it takes comments. */
export function PlanReader({
  ticket,
  read,
  artifact,
  ...reading
}: {
  ticket: TicketSummary;
  /** The read of the ticket that the plan comes from. */
  read: TicketRead;
  artifact: ArtifactSummary;
  draft: Plan.PlanDraft;
  onDraft: Plan.EditDraft;
  onDecided: OnDecided;
  onClose: () => void;
}) {
  const canDecide: boolean = useCan('gates:decide');
  useFocusBack();
  const waits: boolean = waitsForPlanApproval(ticket);
  const canDecideHere: boolean = waits && canDecide;
  return (
    <section
      aria-label={`Plan for ${ticket.key}`}
      className="tk-settle bg-bg animate-pop absolute inset-0 z-14 flex flex-col max-[699px]:fixed max-[699px]:bottom-14 max-[699px]:z-30"
    >
      <header className="border-line flex flex-none flex-col gap-1.5 border-b px-7 pt-[22px] pb-4">
        <nav aria-label="Breadcrumb" className="text-muted text-[12.5px]">
          Tickets <span className="text-(--tk-faint)">/</span>{' '}
          <button
            type="button"
            autoFocus
            title="Back to the ticket"
            onClick={reading.onClose}
            className="hover:text-ink transition-colors duration-160"
          >
            {ticket.key}
          </button>{' '}
          <span className="text-(--tk-faint)">/</span>{' '}
          <span aria-current="page" className="text-ink font-medium">
            Plan
          </span>
        </nav>
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <h2 className="line-clamp-2 text-[26px] leading-[1.15] font-semibold tracking-[-0.025em] [overflow-wrap:anywhere]">
            {ticket.title}
          </h2>
          <OpenInArtifacts id={artifact.id} />
        </div>
        {!canDecideHere && <p className="text-muted">{whyNoGate(waits)}</p>}
        <ReadProblem {...read} />
      </header>
      <Content
        ticket={ticket}
        artifact={artifact}
        isUnread={!isPlanCurrent(ticket, read)}
        {...reading}
      />
    </section>
  );
}
