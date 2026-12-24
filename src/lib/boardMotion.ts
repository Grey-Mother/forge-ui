import { useLayoutEffect, useRef, type RefObject } from 'react';
import { isStill } from './media';

const GLIDE = 'cubic-bezier(.22,1,.36,1)';
/** A coral outline that comes and goes round a card that just flew in. */
const LANDED: Keyframe[] = [
  { outline: '1px solid transparent' },
  { outline: '1px solid color-mix(in srgb, var(--color-claude) 60%, transparent)', offset: 0.25 },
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
      places.set(id, { card, lane: name, x, y, width: card.offsetWidth, top: card.offsetTop });
    }
  }

  return places;
}

/** Flies a copy of the card from its old lane to its new one, in one arc over the board. */
function fly(sky: HTMLElement, from: Place, to: Place): void {
  const { card } = to;
  const copy: Node = card.cloneNode(true);
  if (!(copy instanceof HTMLElement)) return;
  copy.removeAttribute('data-card');
  copy.inert = true;
  Object.assign(copy.style, {
    position: 'absolute',
    left: `${to.x}px`,
    top: `${to.y}px`,
    width: `${to.width}px`,
  });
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
  sky.append(copy);
  card.style.visibility = 'hidden';
  const [dx, dy] = [from.x - to.x, from.y - to.y];
  const path: Keyframe[] = Array.from({ length: 25 }, (_, i) => {
    const p: number = i / 24;
    const lift: number = 22 * Math.sin(Math.PI * p);
    return { transform: `translate(${dx * (1 - p)}px, ${dy * (1 - p) - lift}px)` };
  });
  const flight: Animation = copy.animate(path, {
    duration: 900,
    easing: 'cubic-bezier(.45,0,.2,1)',
  });
  shadow.animate([{ opacity: 0 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], {
    duration: 900,
    easing: 'ease-in-out',
  });
  const land = () => {
    copy.remove();
    card.style.visibility = '';
  };
  flight.onfinish = () => {
    land();
    card.animate(LANDED, { duration: 1400, easing: 'ease-in-out' });
  };
  flight.oncancel = land;
}

/**
 * Cards glide when their lane's order changes, and fly when forge moves them to another lane.
 * `held` while a card is in the hand: the drag shows the moves itself.
 */
export function useCardMotion(
  board: RefObject<HTMLElement | null>,
  sky: RefObject<HTMLElement | null>,
  held: boolean,
): void {
  const last = useRef<Places>(undefined);
  // NOTE: no dependencies, since any render can move a card.
  useLayoutEffect(() => {
    if (!board.current || held || isStill()) {
      last.current = undefined;
      return;
    }

    const was: Places | undefined = last.current;
    const now: Places = placesOn(board.current, was);
    last.current = now;
    for (const [id, to] of now) {
      const from: Place | undefined = was?.get(id);
      if (!from || !sky.current || typeof to.card.animate !== 'function') continue;
      if (from.lane !== to.lane) fly(sky.current, from, to);
      else if (Math.abs(from.width - to.width) < 1 && Math.abs(from.top - to.top) > 1)
        to.card.animate(
          [{ transform: `translateY(${from.top - to.top}px)` }, { transform: 'none' }],
          { duration: 380, easing: GLIDE },
        );
    }
  });
}

/** Tears the open ticket's receipt in two, for a ticket that was rejected. */
export function tear(board: HTMLElement | null, sky: HTMLElement | null): void {
  const receipt = board?.querySelector<HTMLElement>('.tk-receipt');
  if (!board || !receipt || !sky || typeof receipt.animate !== 'function' || isStill()) return;
  const at: DOMRect = receipt.getBoundingClientRect();
  const origin: DOMRect = sky.getBoundingClientRect();
  const [width, height] = [at.width, at.height];
  const middle: number = Math.round(height * 0.46);
  /* One ragged line across the paper, shared by both halves. */
  const TEETH: number = 22;
  const rag: string[] = Array.from({ length: TEETH + 1 }, (_, i) => {
    const y: number = middle + (i % 2 ? 5 : -4) + Math.sin(i * 2.3) * 4 - i * 0.7;
    return `${(width * i) / TEETH}px ${y}px`;
  });
  const half = (clip: string[], frames: Keyframe[]) => {
    const paper: Node = receipt.cloneNode(true);
    if (!(paper instanceof HTMLElement)) return;
    paper.inert = true;
    Object.assign(paper.style, {
      position: 'absolute',
      left: `${at.left - origin.left}px`,
      top: `${at.top - origin.top}px`,
      width: `${width}px`,
      height: `${height}px`,
      clipPath: `polygon(${clip.join(', ')})`,
      transformOrigin: `100% ${middle}px`,
    });
    sky.append(paper);
    const fall: Animation = paper.animate(frames, { duration: 900, fill: 'forwards' });
    const land = () => {
      paper.remove();
      delete receipt.dataset.torn;
    };
    fall.onfinish = land;
    fall.oncancel = land;
  };
  const pull: string = 'cubic-bezier(.3,0,.3,1)';
  const drop: string = 'cubic-bezier(.5,0,.85,.5)';
  const flat: Keyframe = { transform: 'none', opacity: 1, easing: pull };
  half(
    ['0 0', '100% 0', ...rag.toReversed()],
    [
      flat,
      { transform: 'translateY(-6px) rotate(1.5deg)', opacity: 1, offset: 0.32, easing: drop },
      { transform: 'translate(70px,150px) rotate(9deg)', opacity: 0 },
    ],
  );
  half(
    [...rag, '100% 100%', '0 100%'],
    [
      flat,
      { transform: 'translateY(6px) rotate(-5deg)', opacity: 1, offset: 0.32, easing: drop },
      { transform: 'translate(-30px,380px) rotate(-16deg)', opacity: 0 },
    ],
  );
  receipt.dataset.torn = '';
}
