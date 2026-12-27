/** What a comment says about the element it was left on: enough to find its source. */
export interface CommentTarget {
  /** The page's path and query. */
  page: string;
  /** The element's opening tag, with every attribute. */
  element: string;
  /** Its visible text, cut short. */
  text: string;
  /** The React components round it, nearest first. */
  components: string[];
}

interface Fiber {
  type: unknown;
  return: unknown;
}

const isFiber = (value: unknown): value is Fiber =>
  typeof value === 'object' && value !== null && 'type' in value && 'return' in value;

/** The named components that render `el`, nearest first. Names survive only in a dev build. */
export function componentsOf(el: Element, most = 4): string[] {
  const key: string | undefined = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  const names: string[] = [];
  let fiber: unknown = key ? Reflect.get(el, key) : null;
  while (isFiber(fiber) && names.length < most) {
    const { type } = fiber;
    if (typeof type === 'function' && type.name && !names.includes(type.name)) {
      names.push(type.name);
    }
    fiber = fiber.return;
  }
  return names;
}

export function describeElement(el: Element): CommentTarget {
  const shell: Node = el.cloneNode(false);
  // NOTE: a comment goes to a Claude session, and a token on the page must not go with it.
  const isSecret: boolean = !!el.closest('[data-secret]') || !!el.querySelector('[data-secret]');
  if (isSecret && shell instanceof Element) {
    shell.removeAttribute('href');
    shell.removeAttribute('value');
  }

  return {
    page: location.pathname + location.search,
    element: shell instanceof Element ? shell.outerHTML.replace(/<\/[^>]+>$/, '') : '',
    text: isSecret
      ? '(left out: it has a token)'
      : (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
    components: componentsOf(el),
  };
}

export interface Message {
  from: 'you' | 'claude';
  text: string;
  /** When, in epoch ms. */
  at: number;
  /** Claude could not do it: `text` says why. */
  failed?: boolean;
}

export const CARD_WIDTH = 320;
const EDGE = 12;

/** Where a pin's card goes: on the side of the pin with more room, and never past the window. */
export function cardAt({ x, y }: { x: number; y: number }) {
  const left: number = Math.max(EDGE, Math.min(x - CARD_WIDTH / 2, innerWidth - CARD_WIDTH - EDGE));
  const below: number = innerHeight - y - 16;
  const above: number = y - 16;
  return below >= above
    ? { left, top: y + 16, maxHeight: below - EDGE }
    : { left, bottom: innerHeight - y + 16, maxHeight: above - EDGE };
}
