import type * as Types from '../api/types';

/** Where a comment is: the lines it is on, of which version of which plan, and their words. */
export type Place = Pick<
  Types.PlanComment,
  'artifact_id' | 'version' | 'start_line' | 'end_line' | 'quote' | 'anchor'
>;

/** Words picked in the plan, or a whole part of it. */
export type PickedWords = Place & Required<Pick<Place, 'anchor'>>;

/** A comment as the reader marks it: a saved one, or the new one being typed. */
export type Marked = Place & Pick<Types.PlanComment, 'id'>;

/** The new comment being typed, which forge has not given an id. */
const NEW_COMMENT: string = 'new';

/** The one comment being typed: a new one on picked words, or a saved one being edited. */
export type Writing = { text: string; /** Why forge did not take it. */ problem?: string } & (
  { words: PickedWords; edited?: undefined } | { edited: Types.PlanComment; words?: undefined }
);

/** What a person wrote about a plan that forge does not have. */
export interface PlanDraft {
  /** On the plan as a whole: it goes as the decision's own comment. */
  note: string;
  writing?: Writing;
}

/** Changes what the person wrote about a plan, given as it is at that moment. */
export type EditDraft = (edit: (draft: PlanDraft) => PlanDraft) => void;

export const NO_DRAFT: PlanDraft = { note: '' };

/** The longest comment forge takes, on a line or with a decision, and the longest quote. */
export const MAX_COMMENT: number = 10_000;

/** A version of a plan. The same artifact, edited, is another one. */
export type PlanVersion = Pick<Types.ArtifactSummary, 'id' | 'modified'>;

/** Whether a comment is on that very version, so that its lines are that plan's. */
export const isOn = (
  { artifact_id, version }: Pick<Place, 'artifact_id' | 'version'>,
  { id, modified }: PlanVersion,
): boolean => artifact_id === id && version === modified;

const isMine = ({ user_id }: Types.PlanComment, me?: string): boolean => user_id === me;
export const hasCards = (cards: Marked[]): boolean => cards.length > 0;
export const isSent = ({ sent }: Types.PlanComment): boolean => !!sent;

/** Whether forge lets that person change the comment: its author, until it is sent. */
export const isEditable = (comment: Types.PlanComment, me?: string): boolean =>
  !isSent(comment) && isMine(comment, me);

/** `Line 4`, or `Lines 4–7`. */
const lineLabel = ({ start_line, end_line }: Pick<Place, 'start_line' | 'end_line'>): string =>
  end_line > start_line ? `Lines ${start_line}–${end_line}` : `Line ${start_line}`;

/** Where a comment is, for a reader of `plan`: the lines of another version are not that plan's. */
export function placeLabel(place: Place, plan: PlanVersion): string {
  const lines: string = lineLabel(place);
  const label: string = isOn(place, plan) ? lines : `Earlier version, ${lines.toLowerCase()}`;

  return label;
}

const NO_ANCHOR: Types.PlanAnchor = { from: 0, start: 0, until: 0, end: 0 };

function compare(
  { start_line: lineA, anchor: a = NO_ANCHOR }: Marked,
  { start_line: lineB, anchor: b = NO_ANCHOR }: Marked,
): number {
  const order: number = lineA - lineB || a.from - b.from || a.start - b.start;

  return order;
}

/** By where they are in the plan. Forge lists the oldest first, which stays so on the same words. */
export const inPlanOrder = <T extends Marked>(comments: T[]): T[] => comments.toSorted(compare);

/** Whether what is typed differs from what forge has. A new comment without a word is nothing. */
export const isChanged = ({ edited, text }: Writing): boolean =>
  text.trim() !== (edited?.body ?? '').trim();

/** The id of the card a comment is typed in. */
export const cardOf = ({ edited }: Writing): string => edited?.id ?? NEW_COMMENT;

/** Whether a card is a comment forge has, and not the new one being typed. */
export const isSaved = (card: Marked): card is Types.PlanComment => 'body' in card;

/** The cards to show: forge's comments and the one being typed, also when forge no longer has it. */
export function cardsOf(comments: Types.PlanComment[], writing?: Writing): Marked[] {
  if (!writing) return comments;
  const typed: Marked = writing.edited ?? { ...writing.words, id: NEW_COMMENT };
  const others: Types.PlanComment[] = comments.filter(({ id }) => id !== typed.id);
  const cards: Marked[] = [...others, typed];

  return cards;
}

const isNewText = ({ writing }: PlanDraft): boolean => !!writing?.words && !!writing.text.trim();
const hasNote = ({ note }: PlanDraft): boolean => !!note.trim();

/** What approving a plan would leave unsent. */
export interface Unsent {
  /** The unsent comments forge has, whoever wrote them. */
  saved: number;
  /** Those, with a new comment being typed and the note on the whole plan. */
  count: number;
  /** Forge has yet to say which comments there are. */
  isPending: boolean;
  /** Forge could not say it, so there may be more. */
  hasFailed: boolean;
}

/** One count for every warning. An edit of a saved comment is that comment, so it adds none. */
export function toUnsent(
  {
    comments,
    isPending = false,
    error,
  }: { comments: Types.PlanComment[]; isPending?: boolean; error?: Error },
  draft: PlanDraft,
): Unsent {
  const saved: number = comments.filter((comment) => !isSent(comment)).length;
  const typed: boolean[] = [isNewText(draft), hasNote(draft)];
  const count: number = saved + typed.filter(Boolean).length;
  const unsent: Unsent = { saved, count, isPending, hasFailed: !!error };

  return unsent;
}

const isOne = (count: number): boolean => count === 1;

export const UNSENT_UNREAD: string =
  'The comments could not be read. Approving starts the build without any that are unsent.';

/** Why an approve of the plan asks twice, or nothing when it leaves nothing behind. */
export function approveWarning({ count, hasFailed }: Unsent): string | undefined {
  if (hasFailed) return UNSENT_UNREAD;
  if (!count) return undefined;
  const warning: string = isOne(count)
    ? '1 comment on this plan isn’t sent. Approving starts the build without it.'
    : `${count} comments on this plan aren’t sent. Approving starts the build without them.`;

  return warning;
}

/** Why a drop on Build did not approve the plan; the ticket is open by then. */
export function dropRefusal(key: string, { count, hasFailed }: Unsent): string {
  if (hasFailed) return `${key}: the comments on its plan could not be read. Approve it from here.`;
  const comments: string = isOne(count) ? 'comment' : 'comments';
  const refusal: string = `${key} has ${count} unsent plan ${comments}: open it to send them or approve without them.`;

  return refusal;
}

/** The body that adds a comment. A quote is cut at what forge takes; its lines still say it all. */
export function toCreateComment(
  { quote, ...place }: PickedWords,
  body: string,
): Types.CreatePlanComment {
  const words: string = quote.slice(0, MAX_COMMENT);
  const comment: Types.CreatePlanComment = { ...place, body, ...(words && { quote: words }) };

  return comment;
}

interface Span {
  start: { line: number };
  end: { line: number };
}

interface Positioned {
  tagName?: string;
  /** Of a text. */
  value?: string;
  position?: Span;
  properties?: Record<string, unknown>;
  children?: unknown[];
}

const isNode = (value: unknown): value is Positioned => typeof value === 'object' && value !== null;
const PARTS: string[] = ['p', 'pre', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr'];

const textIn = ({ value, children }: Positioned): string =>
  value ?? (children ?? []).filter(isNode).map(textIn).join('');

/** The Markdown line a part's text starts on: under the fence of a code block that has one. */
function firstLine(node: Positioned, { start, end }: Span): number {
  const lines: number = textIn(node).split('\n').length - 1;
  const isFenced: boolean = node.tagName === 'pre' && end.line - start.line + 1 > lines;

  return start.line + Number(isFenced);
}

/** Writes on each part of a rendered plan which line of the Markdown it comes from. */
function numberLines(node: Positioned): void {
  if (node.position && node.properties && PARTS.includes(node.tagName ?? ''))
    node.properties.dataLine = firstLine(node, node.position);
  node.children?.filter(isNode).forEach(numberLines);
}

/** `numberLines` as a rehype plugin. */
export const rehypeLines = () => numberLines;

/** The version of the plan that is rendered in `plan`. */
const versionIn = ({ dataset }: HTMLElement): PlanVersion => ({
  id: dataset.plan ?? '',
  modified: dataset.version ?? '',
});

export const partsOf = (plan: HTMLElement): HTMLElement[] => [
  ...plan.querySelectorAll<HTMLElement>('[data-line]'),
];

const partAt = (node: Node): HTMLElement | null =>
  (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-line]') ??
  null;

/** How far into `part`'s text a point is. */
function offsetIn(part: HTMLElement, node: Node, offset: number): number {
  const range: Range = document.createRange();
  range.selectNodeContents(part);
  range.setEnd(node, offset);

  return range.toString().length;
}

/**
 * The line of the Markdown at `offset` of a part's text, counted from the innermost part there: the
 * breaks between nested list items are not the source's.
 */
function lineAt(part: HTMLElement, offset: number): number {
  const [node, at] = pointIn(part, offset);
  const inner: HTMLElement = partAt(node) ?? part;
  const first: number = Number(inner.dataset.line);
  const before: string = (inner.textContent ?? '').slice(0, offsetIn(inner, node, at));
  const breaks: number = before.split('\n').length - 1;

  return first + breaks;
}

/** The words in a range as they read: the cells and rows of a table have nothing between them. */
function quoteOf(range: Range): string {
  const words: DocumentFragment = range.cloneContents();
  // NOTE: what a folded section hides was not picked, only its title.
  words
    .querySelectorAll('details:not([open]) > :not(summary)')
    .forEach((hidden) => hidden.remove());
  words.querySelectorAll('td + td, th + th').forEach((cell) => cell.prepend(' | '));
  words.querySelectorAll('tr + tr, thead + tbody').forEach((row) => row.prepend('\n'));

  return (words.textContent ?? '').trim();
}

function picked(
  plan: HTMLElement,
  first: HTMLElement,
  start: number,
  last: HTMLElement,
  end: number,
  quote: string,
): PickedWords {
  const parts: HTMLElement[] = partsOf(plan);
  const { id, modified }: PlanVersion = versionIn(plan);
  const words: PickedWords = {
    artifact_id: id,
    version: modified,
    start_line: lineAt(first, start),
    end_line: lineAt(last, end),
    quote,
    anchor: { from: parts.indexOf(first), start, until: parts.indexOf(last), end },
  };

  return words;
}

/** A whole part of the plan, as if all its words were picked. */
export function wholePart(plan: HTMLElement, part: HTMLElement): PickedWords {
  const text: string = (part.textContent ?? '').trimEnd();
  const range: Range = document.createRange();
  range.selectNodeContents(part);

  return picked(plan, part, 0, part, text.length, quoteOf(range));
}

/** The same as `offsetIn`, but before the blank space a selection can end in. */
function endIn(part: HTMLElement, node: Node, offset: number): number {
  const text: string = (part.textContent ?? '').slice(0, offsetIn(part, node, offset));

  return text.trimEnd().length;
}

/** The words picked in the plan, or nothing when none are. */
export function wordsIn(plan: HTMLElement, range: Range): PickedWords | undefined {
  const quote: string = quoteOf(range);
  const first: HTMLElement | null = partAt(range.startContainer);
  const last: HTMLElement | null = partAt(range.endContainer);
  if (!quote || !first || !plan.contains(first)) return undefined;
  const start: number = offsetIn(first, range.startContainer, range.startOffset);
  const end: number =
    last && plan.contains(last) ? endIn(last, range.endContainer, range.endOffset) : 0;

  // NOTE: a triple click ends at the very start of the next part.
  if (!last || !end) {
    const { length }: string = (first.textContent ?? '').trimEnd();
    const toItsEnd: PickedWords = picked(plan, first, start, first, length, quote);

    return toItsEnd;
  }

  return picked(plan, first, start, last, end, quote);
}

/** The point `offset` characters into `part`. */
function pointIn(part: HTMLElement, offset: number): [Node, number] {
  const texts: TreeWalker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
  let left: number = offset;
  while (texts.nextNode()) {
    const length: number = texts.currentNode.nodeValue?.length ?? 0;
    if (left <= length) return [texts.currentNode, left];
    left -= length;
  }

  return [part, part.childNodes.length];
}

const lineOf = ({ dataset }: HTMLElement): number => Number(dataset.line);

/**
 * The parts of the plan that lines `start` to `end` are in: those that start there, or else the
 * innermost one before, as a paragraph or a block of code says only where it starts.
 */
export function partsOn(plan: HTMLElement, start: number, end: number): HTMLElement[] {
  const parts: HTMLElement[] = partsOf(plan);
  const within: HTMLElement[] = parts.filter((p) => lineOf(p) >= start && lineOf(p) <= end);
  if (within.length) return within;
  const before: HTMLElement | undefined = parts.findLast((p) => lineOf(p) <= start);
  const around: HTMLElement[] = before ? [before] : [];

  return around;
}

type Point = [Node, number];

/** The range from one point of the plan's text to another. */
function rangeFrom(start: Point, end: Point): Range {
  const range: Range = document.createRange();
  range.setStart(...start);
  range.setEnd(...end);

  return range;
}

function anchoredRange(plan: HTMLElement, anchor: Types.PlanAnchor): Range | undefined {
  const parts: HTMLElement[] = partsOf(plan);
  const first: HTMLElement | undefined = parts[anchor.from];
  const last: HTMLElement | undefined = parts[anchor.until];
  if (!first || !last) return undefined;
  const start: Point = pointIn(first, anchor.start);
  const end: Point = pointIn(last, anchor.end);
  const range: Range = rangeFrom(start, end);

  return range;
}

function linesRange(plan: HTMLElement, { start_line, end_line }: Place): Range | undefined {
  const parts: HTMLElement[] = partsOn(plan, start_line, end_line);
  const [first] = parts;
  const last: HTMLElement | undefined = parts.at(-1);
  if (!first || !last) return undefined;
  const { length }: string = (last.textContent ?? '').trimEnd();
  const start: Point = pointIn(first, 0);
  const end: Point = pointIn(last, length);
  const range: Range = rangeFrom(start, end);

  return range;
}

/** Where a comment's words are in the rendered plan, unless they are on another version of it. */
export function rangeOf(plan: HTMLElement, place: Place): Range | undefined {
  const version: PlanVersion = versionIn(plan);
  if (!isOn(place, version)) return undefined;
  // NOTE: one that did not come from this UI has only its lines, so it marks whole parts.
  const anchored: Range | undefined = place.anchor && anchoredRange(plan, place.anchor);
  const range: Range | undefined = anchored ?? linesRange(plan, place);

  return range;
}
