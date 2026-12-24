import type { ArtifactSummary } from '../api/types';

/** A comment on part of a plan: words picked in it, or a whole line. */
export interface PlanComment {
  id: number;
  /** Which version of which plan it is on. Its places mean nothing in another. */
  plan: string;
  /** The plan's parts it starts and ends in, counted over `[data-line]`, and where in their text. */
  from: number;
  start: number;
  until: number;
  end: number;
  /** Its lines in the plan's Markdown. */
  line: number;
  to: number;
  quote: string;
  text: string;
}

export type PickedWords = Omit<PlanComment, 'id' | 'text'>;

/** What a person wrote about a plan and has not sent. */
export interface PlanDraft {
  /** The version it was begun on. */
  plan?: string;
  comments: PlanComment[];
  /** On the plan as a whole. */
  note: string;
}

/** Changes what the person wrote about a plan, given as it is at that moment. */
export type EditDraft = (edit: (draft: PlanDraft) => PlanDraft) => void;

export const NO_DRAFT: PlanDraft = { comments: [], note: '' };

/** The longest comment forge takes with a decision. */
export const MAX_COMMENT: number = 10_000;

const HEADING: RegExp = /^#{1,3}(?=\s)/;

export interface Heading {
  line: number;
  text: string;
}

/** A heading's words, without the `#`s that may close it. A regex for both is slow on many spaces. */
function headingText(line: string): string {
  const text: string = line.replace(HEADING, '').trim();
  let end: number = text.length;
  while (text[end - 1] === '#') end -= 1;
  const words: string = text.slice(0, end).trimEnd();
  const isClosed: boolean = words.length < end || !words;

  return isClosed ? words : text;
}

/** The plan's headings down to the third level, by their line in its Markdown. */
export function headingsOf(markdown: string): Heading[] {
  let fenced: boolean = false;
  const headings: Heading[] = [];
  markdown.split('\n').forEach((text, i) => {
    if (/^\s*(```|~~~)/.test(text)) fenced = !fenced;
    const found: string = !fenced && HEADING.test(text) ? headingText(text) : '';
    if (found) headings.push({ line: i + 1, text: found.replace(/[`*_]/g, '') });
  });

  return headings;
}

/** `Line 4`, or `Lines 4–7`. */
export const lineLabel = ({ line, to }: Pick<PlanComment, 'line' | 'to'>): string =>
  to > line ? `Lines ${line}–${to}` : `Line ${line}`;

/** What tells a plan from the one before it, which may be the same artifact, edited. */
export const versionOf = ({ id, modified }: Pick<ArtifactSummary, 'id' | 'modified'>): string =>
  `${id} ${modified}`;

/** Where a comment is, for a reader of the plan in `version`. */
export const placeLabel = (comment: PlanComment, version: string): string =>
  comment.plan === version ? lineLabel(comment) : 'Earlier version';

export const inPlanOrder = (comments: PlanComment[]): PlanComment[] =>
  [...comments].sort((a, b) => a.from - b.from || a.start - b.start || a.id - b.id);

/** The comments that say something. */
export const written = ({ comments }: PlanDraft): PlanComment[] =>
  inPlanOrder(comments).filter(({ text }) => text.trim());

export const countOf = (draft: PlanDraft): number =>
  written(draft).length + Number(!!draft.note.trim());

/**
 * The draft as the one comment forge takes with "changes requested": each part with its lines and
 * its words quoted, for the agent that writes the plan again.
 */
export function toGateComment(draft: PlanDraft, markdown: string, version: string): string {
  const headings: Heading[] = headingsOf(markdown);
  const parts: string[] = written(draft).map((comment) => {
    const isHere: boolean = comment.plan === version;
    const section: string | undefined = isHere
      ? headings.findLast((h) => h.line <= comment.line)?.text
      : undefined;

    const where: string = [placeLabel(comment, version), section].filter(Boolean).join(' · ');
    const quote: string = comment.quote.replace(/^/gm, '> ');
    return `**${where}**\n${quote}\n\n${comment.text.trim()}`;
  });

  return [...parts, draft.note.trim()].filter(Boolean).join('\n\n');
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
const versionIn = (plan: HTMLElement): string => plan.dataset.plan ?? '';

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

  return {
    plan: versionIn(plan),
    from: parts.indexOf(first),
    start,
    until: parts.indexOf(last),
    end,
    line: lineAt(first, start),
    to: lineAt(last, end),
    quote,
  };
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
  if (!last || !end) return { ...wholePart(plan, first), start, quote };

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

/** Where a comment's words are in the rendered plan, unless they are on another version of it. */
export function rangeOf(plan: HTMLElement, comment: PickedWords): Range | undefined {
  const parts: HTMLElement[] = partsOf(plan);
  const first: HTMLElement | undefined = parts[comment.from];
  const last: HTMLElement | undefined = parts[comment.until];
  if (!first || !last || comment.plan !== versionIn(plan)) return undefined;
  const range: Range = document.createRange();
  range.setStart(...pointIn(first, comment.start));
  range.setEnd(...pointIn(last, comment.end));

  return range;
}
