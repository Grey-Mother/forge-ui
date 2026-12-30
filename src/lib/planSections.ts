import { isStill } from './media';
import { headingsOf, type Heading } from './planComments';

/** The parts of a plan that the build agent works from. A person decides on the others. */
const FOR_BUILDER: RegExp = /^(current state|changes per repository|steps|tests)\b/i;

export const isForBuilder = (title: string): boolean => FOR_BUILDER.test(title.trim());

/** The plan's sections: its headings of the second level. */
export function sectionsOf(markdown: string): Heading[] {
  const lines: string[] = markdown.split('\n');

  return headingsOf(markdown).filter(({ line }) => /^##\s/.test(lines[line - 1] ?? ''));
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

/** The room left above a line the plan scrolls to. */
const LINE_ROOM: number = 14;

/** Scrolls the plan in `box` to a line of its Markdown, and opens the section it is in. */
export function goToLine(box: HTMLElement | null, line: number): void {
  const part = box?.querySelector<HTMLElement>(`[data-line="${line}"]`);
  if (!box || !part) return;
  const section: HTMLDetailsElement | null = part.closest('details');
  if (section) section.open = true;
  const top: number =
    part.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - LINE_ROOM;

  box.scrollTo({ top, behavior: isStill() ? 'auto' : 'smooth' });
}
