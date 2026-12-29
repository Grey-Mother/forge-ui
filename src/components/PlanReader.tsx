import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useArtifact, useCan, useSentDecision, type TicketRead } from '../api/queries';
import type { ArtifactSummary, OpenGate, TicketSummary } from '../api/types';
import { isLink } from '../lib/artifacts';
import { cx } from '../lib/format';
import { isStill, useMedia } from '../lib/media';
import * as Plan from '../lib/planComments';
import { rem } from '../lib/scale';
import { useEscape } from '../lib/shortcut';
import { ArtifactContent, OpenInArtifacts } from './ArtifactLink';
import { Markdown } from './Markdown';
import { PLAN_UNREAD, ReadProblem, isPlanCurrent, isRepeat, useDecision } from './TicketPanel';
import { Icon } from './ui';

// NOTE: kept out of every keystroke in a comment, so the words picked in it stay picked.
const PlanText = memo(function PlanText({ children }: { children: string }) {
  return (
    <Markdown numbered className="text-[14.5px] leading-[1.6] text-(--tk-text)">
      {children}
    </Markdown>
  );
});

const HIGHLIGHT: string = 'plan-comment';
const HIGHLIGHT_OPEN: string = 'plan-comment-open';

/** Marks the words that have a comment, the open one stronger, with the browser's own highlights. */
function useMarks(
  plan: RefObject<HTMLElement | null>,
  comments: Plan.PlanComment[],
  open?: number,
): void {
  useEffect(() => {
    const box: HTMLElement | null = plan.current;
    if (!box || !globalThis.CSS?.highlights) return;
    const rangesOf = (some: Plan.PlanComment[]): Range[] =>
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
 * Puts a comment level with its words but not above `least`, and says where the next one may go. One
 * on an earlier version has no words here, and goes right under the comment before it.
 */
function placeCard(
  card: HTMLElement,
  words: Range | undefined,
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

/** Keeps each comment beside the plan level with its words, one under the other when they are close. */
function useLevel(
  plan: RefObject<HTMLElement | null>,
  rail: RefObject<HTMLElement | null>,
  comments: Plan.PlanComment[],
  beside: boolean,
): () => void {
  /** Places every comment, and answers where the last one ends. */
  const placeAll = (box: HTMLElement, list: HTMLElement): number =>
    comments.reduce((next, comment) => {
      const card: HTMLElement | null = list.querySelector<HTMLElement>(
        `[data-comment="${comment.id}"]`,
      );

      const words: Range | undefined = Plan.rangeOf(box, comment);
      if (card && beside) return placeCard(card, words, box, next);
      card?.style.removeProperty('top');

      return next;
    }, RAIL_TOP);

  const level = () => {
    const [box, list] = [plan.current, rail.current];
    if (!box || !list) return;
    const end: number = placeAll(box, list);
    const room: number = beside ? roomFor(end, box, list) : 0;
    box.style.paddingBottom = room > 0 ? `max(${rem(PLAN_END)}, ${room}px)` : '';
    list.style.transform = beside ? `translateY(${-box.scrollTop}px)` : '';
  };

  // NOTE: no dependencies, since a comment grows as it is typed.
  useLayoutEffect(level);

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

const SMALL = 'tk-btn h-7 px-[9px] text-[12.5px]';

function CommentCard({
  comment,
  place,
  open,
  onOpen,
  onText,
  onDelete,
  onDone,
}: {
  comment: Plan.PlanComment;
  place: string;
  open: boolean;
  onOpen: () => void;
  onText: (text: string) => void;
  onDelete: () => void;
  onDone: () => void;
}) {
  const head = (
    <span className="text-muted flex w-full items-baseline gap-3 text-[12.5px]">
      <span className="min-w-0 flex-1 truncate">{comment.quote.replace(/\s+/g, ' ')}</span>
      <span className="flex-none tabular-nums">{place}</span>
    </span>
  );
  if (!open)
    return (
      <button
        type="button"
        onClick={onOpen}
        className="hover:bg-panel2 flex w-full flex-col gap-[3px] rounded-[7px] px-2.5 py-2 text-left transition-colors duration-160"
      >
        {head}
        <span className="w-full text-subtitle whitespace-pre-line [overflow-wrap:anywhere]">
          {comment.text}
        </span>
      </button>
    );

  return (
    <div className="tk-pop flex flex-col gap-2 rounded-[10px] p-2.5">
      {head}
      <textarea
        autoFocus
        value={comment.text}
        rows={2}
        onChange={(e) => onText(e.target.value)}
        placeholder="What should change here?"
        aria-label={`Your comment on ${place.toLowerCase()}`}
        className="tk-field max-h-40 min-h-[60px]"
      />
      <span className="flex justify-end gap-1">
        <button type="button" className={cx(SMALL, 'text-muted')} onClick={onDelete}>
          Delete
        </button>
        <button type="button" className={SMALL} onClick={onDone}>
          Done
        </button>
      </span>
    </div>
  );
}

/** What a person reads of a plan and says about it. */
interface Judged {
  /** The plan's text, or nothing for a link and for one that is not read. */
  content?: string;
  version: string;
  /** Forge has yet to say that this is still the plan the gate is about. */
  isUnread: boolean;
  /** Why the plan cannot be approved as it shows here. Changes can always be asked for. */
  whyNot?: string;
  draft: Plan.PlanDraft;
  onDraft: Plan.EditDraft;
  onDecided: () => void;
}

/** What sending does; a draft begun on another version says so, and is still never an approval. */
function tipFor(draft: Plan.PlanDraft, version: string): string {
  if (!Plan.countOf(draft)) return 'The build starts once you approve.';
  if (draft.plan !== version)
    return 'The plan changed after you began your comments. Check them, then send them.';

  return 'The agent will update the plan for you to review.';
}

/** Under the comments: one on the whole plan, then send them all, or approve when there are none. */
function Decide({
  ticket,
  gate,
  draft,
  onDraft,
  content,
  version,
  isUnread,
  whyNot,
  onDecided,
}: Judged & { ticket: TicketSummary; gate: OpenGate }) {
  const { send, problem, pending } = useDecision(ticket, gate, onDecided);
  const hasComments: boolean = Plan.countOf(draft) > 0;
  const comment: string = Plan.toGateComment(draft, content ?? '', version);
  const isTooLong: boolean = comment.length > Plan.MAX_COMMENT;
  const isOff: boolean = isUnread || (!hasComments && !!whyNot);
  const tip: string = isUnread ? PLAN_UNREAD : (whyNot ?? tipFor(draft, version));
  const wrong: string | undefined = isTooLong
    ? `Forge takes ${Plan.MAX_COMMENT.toLocaleString()} characters at most, quotes included. These are ${comment.length.toLocaleString()}.`
    : problem;
  const go = () => (hasComments ? send('changes_requested', comment) : send('approved'));

  return (
    <form
      className="border-line flex flex-none flex-col gap-3 border-t px-5 pt-4 pb-5"
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      <textarea
        value={draft.note}
        readOnly={pending}
        rows={2}
        onChange={(e) => onDraft((d) => ({ ...d, note: e.target.value }))}
        placeholder="Comment on the whole plan"
        aria-label="Comment on the whole plan"
        className="tk-field max-h-[140px] min-h-[60px]"
      />
      <p
        role={wrong ? 'alert' : undefined}
        aria-live="polite"
        className={cx('text-[12.5px] text-pretty', wrong ? 'text-bad' : 'text-muted')}
      >
        {wrong ?? tip}
      </p>
      <button
        type="submit"
        disabled={pending || isTooLong || isOff}
        className="tk-btn tk-pri"
        onClick={(e) => isRepeat(e) && e.preventDefault()}
      >
        {hasComments ? 'Send' : 'Approve'}
      </button>
    </form>
  );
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

/** The room left above a line the plan scrolls to. */
const LINE_ROOM: number = 14;

function scrollToLine(box: HTMLElement | null, line: number): void {
  const part = box?.querySelector<HTMLElement>(`[data-line="${line}"]`);
  if (!box || !part) return;
  const top: number =
    part.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - LINE_ROOM;

  box.scrollTo({ top, behavior: isStill() ? 'auto' : 'smooth' });
}

/** Scrolls the plan until the open comment is above the form under the rail. */
function showComment(plan: HTMLElement | null, rail: HTMLElement | null, id?: number): void {
  const card: Element | null | undefined = rail?.querySelector(`[data-comment="${id}"]`);
  const view: HTMLElement | null | undefined = rail?.parentElement;
  if (!plan || !card || !view) return;
  const hidden: number = card.getBoundingClientRect().bottom - view.getBoundingClientRect().bottom;
  if (hidden > 0) plan.scrollBy({ top: hidden + GAP, behavior: isStill() ? 'auto' : 'smooth' });
}

const newId = (comments: Plan.PlanComment[]): number =>
  Math.max(0, ...comments.map(({ id }) => id)) + 1;

/** The comments on the plan: which one is open, and how each is added, written and taken away. */
function useComments(draft: Plan.PlanDraft, onDraft: Plan.EditDraft) {
  const [open, setOpen] = useState<number>();
  const add = (words: Plan.PickedWords) => {
    const id: number = newId(draft.comments);
    onDraft((d) => ({
      ...d,
      comments: [...d.comments.filter((c) => c.text.trim()), { ...words, id, text: '' }],
    }));

    setOpen(id);
  };

  const remove = (id: number) => {
    onDraft((d) => ({ ...d, comments: d.comments.filter((c) => c.id !== id) }));
    setOpen(undefined);
  };

  const write = (id: number, text: string) =>
    onDraft((d) => ({ ...d, comments: d.comments.map((c) => (c.id === id ? { ...c, text } : c)) }));

  return { open, setOpen, add, remove, write };
}

interface Point {
  x: number;
  y: number;
}

const isIn = ({ left, right, top, bottom }: DOMRect, { x, y }: Point): boolean =>
  x >= left && x <= right && y >= top && y <= bottom;

/** The comment whose words are at that point of the screen. */
const commentAt = (
  box: HTMLElement,
  comments: Plan.PlanComment[],
  point: Point,
): Plan.PlanComment | undefined =>
  comments.find((c) =>
    [...(Plan.rangeOf(box, c)?.getClientRects() ?? [])].some((rect) => isIn(rect, point)),
  );

/** The comments to show: the ones with words, and the one being written. */
const shownOf = (comments: Plan.PlanComment[], open?: number): Plan.PlanComment[] =>
  Plan.inPlanOrder(comments).filter((c) => c.text.trim() || c.id === open);

/** Marks the comments in the plan and keeps them beside it, with the open one in view. */
function useCommentsBeside(
  plan: RefObject<HTMLElement | null>,
  rail: RefObject<HTMLElement | null>,
  comments: Plan.PlanComment[],
  open?: number,
): () => void {
  const isBeside: boolean = !useMedia('(max-width: 899px)');
  useMarks(plan, comments, open);
  const level = useLevel(plan, rail, comments, isBeside);
  useEffect(() => {
    if (isBeside) showComment(plan.current, rail.current, open);
  }, [plan, rail, isBeside, open]);

  return level;
}

/** The plan and, while it waits for this person, the comments on it. */
function Reading({
  ticket,
  gate,
  onDraft,
  onClose,
  children,
  ...judged
}: Judged & {
  ticket: TicketSummary;
  /** The plan's open gate, for a person who can decide it. */
  gate?: OpenGate;
  onClose: () => void;
  /** What shows in place of a plan without a text. */
  children: ReactNode;
}) {
  const { content, version, draft } = judged;
  const plan = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const [beside, setBeside] = useState<PartBeside>();
  const { pending } = useSentDecision(gate?.id);
  // NOTE: the plan closes once forge has the decision, so no comment is added meanwhile.
  const canComment: boolean = !!gate && !pending && content !== undefined;
  const { spot, drop } = usePicked(plan, canComment);
  const edit: Plan.EditDraft = (change) =>
    onDraft((d) => ({ ...change(d), plan: Plan.countOf(d) ? d.plan : version }));

  const { open, setOpen, add, remove, write } = useComments(draft, edit);
  const comments: Plan.PlanComment[] = gate ? shownOf(draft.comments, open) : [];
  const level = useCommentsBeside(plan, rail, comments, open);
  useEscape((e) => {
    e.preventDefault();
    if (spot) drop();
    else if (open !== undefined) setOpen(undefined);
    else onClose();
  });

  const comment = (words: Plan.PickedWords) => {
    add(words);
    drop();
  };

  /** A press on words that have a comment opens it. */
  const onPress = (point: Point) => {
    if (!plan.current || !document.getSelection()?.isCollapsed) return;
    const pressed: Plan.PlanComment | undefined = commentAt(plan.current, comments, point);
    setOpen(pressed?.id);
  };

  return (
    <div className="flex min-h-0 flex-1 max-[899px]:flex-col">
      {/* NOTE: the words themselves are read and picked here; the comments on them are the buttons beside. */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events */}
      <div
        ref={plan}
        data-plan={version}
        className="relative min-h-0 min-w-0 flex-1 overflow-y-auto px-6 pt-[22px] pb-20"
        onScroll={level}
        onPointerOver={(e) => {
          const over: PartBeside | undefined = canComment ? besideOf(e) : undefined;
          if (over) setBeside(over);
        }}
        onClick={(e) => canComment && onPress({ x: e.clientX, y: e.clientY })}
      >
        <div className="mx-auto max-w-[680px] pr-9">
          {content === undefined ? children : <PlanText>{content}</PlanText>}
        </div>
        {canComment && beside && (
          <div
            className="pointer-events-none absolute inset-x-6 flex justify-center"
            style={{ top: beside.top }}
          >
            <span className="flex w-full max-w-[680px] justify-end">
              <button
                type="button"
                aria-label="Comment on this part"
                title="Comment on this part"
                className="tk-icon pointer-events-auto"
                onClick={(e) => {
                  e.stopPropagation();
                  if (plan.current) comment(Plan.wholePart(plan.current, beside.part));
                }}
              >
                <Icon name="comment" size={15} strokeWidth="1.4" />
              </button>
            </span>
          </div>
        )}
        {canComment && spot && (
          <button
            type="button"
            className="tk-btn tk-pri animate-pop absolute z-2 h-8 -translate-x-1/2"
            style={{ left: spot.x, top: spot.y }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              comment(spot.words);
            }}
          >
            <Icon name="comment" />
            Comment
          </button>
        )}
      </div>
      {gate && (
        <aside
          aria-label="Comments on the plan"
          className="border-line flex w-[330px] min-h-0 flex-none flex-col border-l max-[899px]:max-h-[46%] max-[899px]:w-full max-[899px]:border-t max-[899px]:border-l-0"
        >
          <div className="min-h-0 flex-auto overflow-x-hidden max-[899px]:overflow-y-auto min-[900px]:overflow-clip">
            <div
              ref={rail}
              inert={pending}
              className="relative flex flex-col gap-1.5 px-5 pt-6 pb-4"
            >
              <h3 className="flex items-baseline gap-2 text-[15px] font-semibold">
                Comments
                <span className="text-muted font-mono text-caption font-normal">
                  {Plan.written(draft).length || ''}
                </span>
              </h3>
              {!comments.length && content !== undefined && (
                <p className="text-muted">
                  Select words in the plan to comment on them, or use the icon beside a line.
                </p>
              )}
              {comments.map((c) => (
                <div
                  key={c.id}
                  data-comment={c.id}
                  className="min-[900px]:absolute min-[900px]:inset-x-2.5"
                >
                  <CommentCard
                    comment={c}
                    place={Plan.placeLabel(c, version)}
                    open={c.id === open}
                    onOpen={() => {
                      setOpen(c.id);
                      scrollToLine(plan.current, c.line);
                    }}
                    onText={(text) => write(c.id, text)}
                    onDelete={() => remove(c.id)}
                    onDone={() => setOpen(undefined)}
                  />
                </div>
              ))}
            </div>
          </div>
          <Decide ticket={ticket} gate={gate} onDraft={edit} {...judged} />
        </aside>
      )}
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
      version={Plan.versionOf(artifact)}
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
  onDecided: () => void;
  onClose: () => void;
}) {
  const canDecide: boolean = useCan('gates:decide');
  useFocusBack();
  const waits: boolean = ticket.gate?.kind === 'plan_approval';
  const gate: OpenGate | undefined = waits && canDecide ? ticket.gate : undefined;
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
        {!gate && <p className="text-muted">{whyNoGate(waits)}</p>}
        <ReadProblem {...read} />
      </header>
      <Content
        ticket={ticket}
        artifact={artifact}
        gate={gate}
        isUnread={!isPlanCurrent(ticket, read)}
        {...reading}
      />
    </section>
  );
}
