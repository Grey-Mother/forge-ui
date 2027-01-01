import { useLayoutEffect, useRef, type RefObject } from 'react';
import { isStill } from './media';

const GLIDE = 'cubic-bezier(.22,1,.36,1)';
/** An outline that comes and goes round a card that just came in. */
const outlineOf = (color: string): Keyframe[] => [
  { outline: '1px solid transparent' },
  { outline: `1px solid color-mix(in srgb, var(${color}) 60%, transparent)`, offset: 0.25 },
  { outline: '1px solid transparent' },
];

interface Place {
  card: HTMLElement;
  lane: string;
  x: number;
  y: number;
  width: number;
  /** From the top of its lane's cards, scrolled or not. */
  top: number;
}

type Places = Map<string, Place>;

/** Where a card is on `board`, in its lane as that is scrolled. */
function placeOf(card: HTMLElement, lane: HTMLElement, board: HTMLElement): Place {
  let x: number = card.offsetLeft;
  let y: number = card.offsetTop - lane.scrollTop;
  for (
    let box: Element | null = card.offsetParent;
    box instanceof HTMLElement && box !== board;
    box = box.offsetParent
  ) {
    x += box.offsetLeft;
    y += box.offsetTop;
  }

  const name: string = lane.dataset.lane ?? '';

  return { card, lane: name, x, y, width: card.offsetWidth, top: card.offsetTop };
}

/** Where every card is on `board`, without the transforms on it. */
function placesOn(board: HTMLElement, was?: Places): Places {
  const places: Places = new Map();
  for (const lane of board.querySelectorAll<HTMLElement>('[data-lane]')) {
    const name: string = lane.dataset.lane ?? '';
    for (const card of lane.querySelectorAll<HTMLElement>('[data-card]')) {
      const id: string = card.dataset.card ?? '';
      const before: Place | undefined = was?.get(id);
      // NOTE: a scrolled lane goes back up to show who just arrived.
      if (before && before.lane !== name && card.offsetTop < lane.scrollTop) lane.scrollTop = 0;
      places.set(id, placeOf(card, lane, board));
    }
  }

  return places;
}

const FLIGHT_MS: number = 900;
/** How many steps the arc of a flight is drawn in, and how high it goes. */
const FLIGHT_STEPS: number = 24;
const FLIGHT_LIFT: number = 22;

/** The way from `from` to where the copy is, up and down again. */
function arcOf(from: Place, to: Place): Keyframe[] {
  const [dx, dy] = [from.x - to.x, from.y - to.y];

  return Array.from({ length: FLIGHT_STEPS + 1 }, (_, i) => {
    const p: number = i / FLIGHT_STEPS;
    const lift: number = FLIGHT_LIFT * Math.sin(Math.PI * p);

    return { transform: `translate(${dx * (1 - p)}px, ${dy * (1 - p) - lift}px)` };
  });
}

/** A shadow under the copy that comes and goes with its height. */
function castShadow(copy: HTMLElement, duration: number): void {
  const shadow: HTMLElement = document.createElement('span');
  Object.assign(shadow.style, {
    position: 'absolute',
    inset: '0',
    zIndex: '-1',
    borderRadius: 'inherit',
    boxShadow: 'var(--tk-lift)',
    opacity: '0',
  });
  copy.append(shadow);
  shadow.animate([{ opacity: 0 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], {
    duration,
    easing: 'ease-in-out',
  });
}

/** Puts a copy of `element`, out of reach, on the layer over the board. */
function copyTo(
  sky: HTMLElement,
  element: HTMLElement,
  style: Partial<CSSStyleDeclaration>,
): HTMLElement | undefined {
  const copy: Node = element.cloneNode(true);
  if (!(copy instanceof HTMLElement)) return undefined;
  copy.removeAttribute('data-card');
  copy.inert = true;
  Object.assign(copy.style, { position: 'absolute', ...style });
  sky.append(copy);

  return copy;
}

interface Way {
  steps: Keyframe[];
  duration: number;
  easing?: string;
  /** The colour token of the outline once it is there. */
  outline: string;
}

/** From its old lane to its new one, in one arc over the board. */
const flightOf = (from: Place, to: Place): Way => ({
  steps: arcOf(from, to),
  duration: FLIGHT_MS,
  easing: 'cubic-bezier(.45,0,.2,1)',
  outline: '--color-claude',
});

/** A new ticket: put down a little crooked, then straightened. */
const LANDING: Way = {
  steps: [
    { opacity: 0, transform: 'translate(12px,-34px) rotate(-6deg)', easing: GLIDE },
    { opacity: 1, transform: 'rotate(-3.5deg)', offset: 0.5, easing: 'cubic-bezier(.4,0,.2,1)' },
    { opacity: 1, transform: 'none' },
  ],
  duration: 620,
  outline: '--color-ink',
};

/** Brings a copy of the card to its place over the board, and shows the card itself once it is there. */
function bring(sky: HTMLElement, to: Place, { steps, outline, ...timing }: Way): void {
  const { card } = to;
  const copy: HTMLElement | undefined = copyTo(sky, card, {
    left: `${to.x}px`,
    top: `${to.y}px`,
    width: `${to.width}px`,
  });

  if (!copy) return;
  castShadow(copy, timing.duration);
  card.style.visibility = 'hidden';
  const flight: Animation = copy.animate(steps, timing);

  const land = () => {
    copy.remove();
    card.style.visibility = '';
  };
  flight.onfinish = () => {
    land();
    card.animate(outlineOf(outline), { duration: 1400, easing: 'ease-in-out' });
  };
  flight.oncancel = land;
}

/** Whether a card only went up or down: one whose width changed too was laid out anew. */
const hasShifted = (from: Place, to: Place): boolean =>
  Math.abs(from.width - to.width) < 1 && Math.abs(from.top - to.top) > 1;

/** Whether all of a card shows in its lane. The layer over the board would show one that is scrolled away. */
function isInView({ card, top }: Place): boolean {
  const lane = card.closest<HTMLElement>('[data-lane]');
  if (!lane) return false;
  const bottom: number = top + card.offsetHeight;

  return top >= lane.scrollTop && bottom <= lane.scrollTop + lane.clientHeight;
}

/** Shows a card's way from where it was: a flight to another lane, or a glide in its own. */
function moveCard(sky: HTMLElement, from: Place, to: Place): void {
  if (from.lane !== to.lane) bring(sky, to, flightOf(from, to));
  else if (hasShifted(from, to))
    to.card.animate([{ transform: `translateY(${from.top - to.top}px)` }, { transform: 'none' }], {
      duration: 380,
      easing: GLIDE,
    });
}

/**
 * Cards glide when their lane's order changes, and fly when forge moves them to another lane. The
 * card of a new ticket lands: one that was not in `ids`, every ticket there is, shown or not.
 * `held` while a card is in the hand: the drag shows the moves itself.
 */
export function useCardMotion(
  board: RefObject<HTMLElement | null>,
  sky: RefObject<HTMLElement | null>,
  held: boolean,
  ids: string[],
): void {
  const last = useRef<Places>(undefined);
  const known = useRef<Set<string>>(undefined);
  // NOTE: no dependencies, since any render can move a card.
  useLayoutEffect(() => {
    if (!board.current || held || isStill()) {
      last.current = undefined;
      return;
    }

    const was: Places | undefined = last.current;
    const now: Places = placesOn(board.current, was);
    last.current = now;
    const old: Set<string> | undefined = known.current;
    known.current = new Set(ids);
    for (const [id, to] of now) {
      if (!sky.current || typeof to.card.animate !== 'function') return;
      const from: Place | undefined = was?.get(id);
      if (from) moveCard(sky.current, from, to);
      // NOTE: a card that a filter or another tab hid is not new.
      else if (old && !old.has(id) && isInView(to)) bring(sky.current, to, LANDING);
    }
  });
}

const TEETH: number = 22;

/** One ragged line across a paper that wide, around `middle`: the edge both halves share. */
const ragOf = (width: number, middle: number): string[] =>
  Array.from({ length: TEETH + 1 }, (_, i) => {
    const y: number = middle + (i % 2 ? 5 : -4) + Math.sin(i * 2.3) * 4 - i * 0.7;

    return `${(width * i) / TEETH}px ${y}px`;
  });

const FALL_MS: number = 900;
/** Both halves are first pulled apart, then they drop. */
const DROP: Keyframe = { opacity: 1, offset: 0.32, easing: 'cubic-bezier(.5,0,.85,.5)' };
const FLAT: Keyframe = { transform: 'none', opacity: 1, easing: 'cubic-bezier(.3,0,.3,1)' };
const TOP_FALLS: Keyframe[] = [
  FLAT,
  { ...DROP, transform: 'translateY(-6px) rotate(1.5deg)' },
  { transform: 'translate(70px,150px) rotate(9deg)', opacity: 0 },
];

const BOTTOM_FALLS: Keyframe[] = [
  FLAT,
  { ...DROP, transform: 'translateY(6px) rotate(-5deg)' },
  { transform: 'translate(-30px,380px) rotate(-16deg)', opacity: 0 },
];

/** Drops one half of the receipt, a copy of it that `style` clips and places. */
function dropHalf(
  sky: HTMLElement,
  receipt: HTMLElement,
  style: Partial<CSSStyleDeclaration>,
  falls: Keyframe[],
): void {
  const half: HTMLElement | undefined = copyTo(sky, receipt, style);
  if (!half) return;
  const fall: Animation = half.animate(falls, { duration: FALL_MS, fill: 'forwards' });
  const land = (): void => {
    half.remove();
    delete receipt.dataset.torn;
  };

  fall.onfinish = land;
  fall.oncancel = land;
}

/** How far down the receipt tears. */
const TEAR_AT: number = 0.46;

/** Tears the open ticket's receipt in two, for a ticket that was rejected. */
export function tear(board: HTMLElement | null, sky: HTMLElement | null): void {
  const receipt = board?.querySelector<HTMLElement>('.tk-receipt');
  if (!receipt || !sky || typeof receipt.animate !== 'function' || isStill()) return;
  const at: DOMRect = receipt.getBoundingClientRect();
  const origin: DOMRect = sky.getBoundingClientRect();
  const middle: number = Math.round(at.height * TEAR_AT);
  const rag: string[] = ragOf(at.width, middle);
  const styleOf = (clip: string[]): Partial<CSSStyleDeclaration> => ({
    left: `${at.left - origin.left}px`,
    top: `${at.top - origin.top}px`,
    width: `${at.width}px`,
    height: `${at.height}px`,
    clipPath: `polygon(${clip.join(', ')})`,
    transformOrigin: `100% ${middle}px`,
  });

  dropHalf(sky, receipt, styleOf(['0 0', '100% 0', ...rag.toReversed()]), TOP_FALLS);
  dropHalf(sky, receipt, styleOf([...rag, '100% 100%', '0 100%']), BOTTOM_FALLS);
  receipt.dataset.torn = '';
}
