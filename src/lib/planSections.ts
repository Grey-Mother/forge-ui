import { isStill } from './media';

/** The parts of a plan that the build agent works from. A person decides on the others. */
const FOR_BUILDER: RegExp = /^(current state|changes per repository|steps|tests)\b/i;

export const isForBuilder = (title: string): boolean => FOR_BUILDER.test(title.trim());

const HEADING: RegExp = /^##(?=\s)/;
/** One of the first or second level: where a section ends. */
const ANY_HEADING: RegExp = /^##?(?=\s)/;

export interface Heading {
  line: number;
  text: string;
}

/** A heading's words, without the `#`s that may close it. A regex for both is slow on many spaces. */
function headingText(line: string): string {
  const text: string = line.replace(ANY_HEADING, '').trim();
  let end: number = text.length;
  while (text[end - 1] === '#') end -= 1;
  const words: string = text.slice(0, end).trimEnd();
  const isClosed: boolean = words.length < end || !words;

  return isClosed ? words : text;
}

function headingsOf(markdown: string, mark: RegExp): Heading[] {
  let fenced: boolean = false;
  const headings: Heading[] = [];
  markdown.split('\n').forEach((text, i) => {
    if (/^\s*(```|~~~)/.test(text)) fenced = !fenced;
    const found: string = !fenced && mark.test(text) ? headingText(text) : '';
    if (found) headings.push({ line: i + 1, text: found.replace(/[`*_]/g, '') });
  });

  return headings;
}

/** The plan's sections: its headings of the second level, by their line in its Markdown. */
export const sectionsOf = (markdown: string): Heading[] => headingsOf(markdown, HEADING);

/** The Markdown under the heading `title`, in any case, or nothing when there is none. */
export function sectionText(markdown: string, title: string): string | undefined {
  const named: string = title.toLowerCase();
  const start: Heading | undefined = sectionsOf(markdown).find(
    ({ text }) => text.toLowerCase() === named,
  );

  if (!start) return undefined;
  const end: Heading | undefined = headingsOf(markdown, ANY_HEADING).find(
    ({ line }) => line > start.line,
  );

  const until: number | undefined = end && end.line - 1;
  const lines: string[] = markdown.split('\n').slice(start.line, until);
  const text: string | undefined = lines.join('\n').trim() || undefined;

  return text;
}

interface HastNode {
  type?: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

const wordsOf = ({ value, children }: HastNode): string =>
  value ?? (children ?? []).map(wordsOf).join('');

/** Puts each section in a <details>, closed when it is for the build agent. */
function foldSections(root: HastNode): void {
  const folded: HastNode[] = [];
  let section: HastNode | undefined;
  for (const node of root.children ?? []) {
    if (node.tagName === 'h1') section = undefined;
    if (node.tagName === 'h2') {
      section = {
        type: 'element',
        tagName: 'details',
        properties: { open: !isForBuilder(wordsOf(node)) },
        children: [{ type: 'element', tagName: 'summary', properties: {}, children: [node] }],
      };

      folded.push(section);
    } else (section?.children ?? folded).push(node);
  }

  root.children = folded;
}

/** `foldSections` as a rehype plugin. It keeps the order of the parts, which comments count by. */
export const rehypeSections = () => foldSections;

/** The title of the folded section that `words` start in, if they do. */
export function foldedAt({ startContainer }: Range): Element | undefined {
  const section = startContainer.parentElement?.closest('details:not([open])');
  const title: Element | null | undefined = section?.querySelector('summary');
  const isHidden: boolean = !!title && !title.contains(startContainer);

  return isHidden ? title! : undefined;
}

/** The room left above a line the plan scrolls to. */
const LINE_ROOM: number = 14;

/** Scrolls the plan in `box` to one of its parts, and opens the section it is in. */
export function goToPart(box: HTMLElement, part: HTMLElement): void {
  const section: HTMLDetailsElement | null = part.closest('details');
  if (section) section.open = true;
  const top: number =
    part.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - LINE_ROOM;

  box.scrollTo({ top, behavior: isStill() ? 'auto' : 'smooth' });
}

/** `goToPart` by a line of the plan's Markdown. */
export function goToLine(box: HTMLElement | null, line: number): void {
  const part = box?.querySelector<HTMLElement>(`[data-line="${line}"]`);
  if (box && part) goToPart(box, part);
}
