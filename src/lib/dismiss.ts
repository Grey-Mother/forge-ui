import { useEffect, useRef, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';

/**
 * Closes what `box` holds on a press outside it, on Escape, or when the focus moves on out of it,
 * while it is open. Escape gives the focus back to the button that opened it.
 */
export function useDismiss<Box extends HTMLElement = HTMLDivElement>(
  open: boolean,
  close: () => void,
) {
  const box = useRef<Box>(null);
  useEffect(() => {
    const held = box.current;
    if (!open || !held) return;
    const isOutside = (target: EventTarget | null): boolean =>
      target instanceof Node && !held.contains(target);

    const onDown = (e: PointerEvent) => isOutside(e.target) && close();
    const onLeave = (e: FocusEvent) => isOutside(e.relatedTarget) && close();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // NOTE: the page has Escape keys of its own, which must not run as well.
      e.preventDefault();
      held.querySelector<HTMLElement>('[aria-expanded=true]')?.focus();
      close();
    };

    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    held.addEventListener('focusout', onLeave);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
      held.removeEventListener('focusout', onLeave);
    };
  }, [open, close]);

  return box;
}

/**
 * Closes a <dialog> on a click on its backdrop. Text selected in the dialog and let go outside it
 * is a click on the dialog too, so the press must have been on the backdrop as well.
 */
export function useBackdrop(close: () => void) {
  const pressed = useRef(false);
  const onPointerDown = (e: ReactPointerEvent) => {
    pressed.current = e.target === e.currentTarget;
  };

  const onClick = (e: MouseEvent) => {
    if (pressed.current && e.target === e.currentTarget) close();
  };

  return { onPointerDown, onClick };
}
