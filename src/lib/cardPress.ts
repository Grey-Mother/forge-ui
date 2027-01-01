import type { DraggableSyntheticListeners } from '@dnd-kit/core';
import type { KeyboardEvent, SyntheticEvent } from 'react';

/** A card opens its ticket, so what has a press of its own keeps it from the card. */
export const hold = (e: SyntheticEvent): void => e.stopPropagation();

const isEnter = (e: KeyboardEvent): boolean => e.key === 'Enter';

type CardKeyHandler = (e: KeyboardEvent<HTMLDivElement>) => void;

/** Enter on the card itself opens it, and Space too where it cannot be dragged. */
export function keyHandler(
  open: () => void,
  dragging: boolean = false,
  listeners?: DraggableSyntheticListeners,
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
