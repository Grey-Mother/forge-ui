import { useEffect, useEffectEvent } from 'react';

/** The key that goes with K for search, as this computer calls it. */
export const MOD_KEY: string = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl';

/** Whether a modal is open: what is under it must not change, or text typed into it can be lost. */
export const hasOpenDialog = (): boolean => !!document.querySelector('dialog[open]');

/** Runs `run`, as it is at the time, on every key pressed on the page. */
function useKeyDown(run: (e: KeyboardEvent) => void): void {
  const onKey = useEffectEvent(run);
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    document.addEventListener('keydown', listener);

    return () => document.removeEventListener('keydown', listener);
  }, []);
}

/** Runs `run` on an Escape that nothing took before, nor belongs to an open dialog. */
export function useEscape(run: (e: KeyboardEvent) => void) {
  useKeyDown((e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && !hasOpenDialog()) run(e);
  });
}

/** Whether the keys now go into a field. */
export const isTyping = (): boolean =>
  /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '');

/** By its letter, or by its place on a keyboard that has no Latin letters. */
const isKey = (e: KeyboardEvent, key: string): boolean =>
  e.key.toLowerCase() === key || (e.key > '~' && e.code === `Key${key.toUpperCase()}`);

/** Runs `run` when `key` is pressed on its own: not while you type, nor with a dialog open. */
export function useShortcut(key: string, run: (e: KeyboardEvent) => void) {
  useKeyDown((e) => {
    if (!isKey(e, key) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (hasOpenDialog()) return;
    if (isTyping()) return;
    // Space presses the button that has the focus.
    if (key === ' ' && document.activeElement?.closest('button, a, summary')) return;
    e.preventDefault();
    run(e);
  });
}

/** The second press of a double-click, which may have begun on what was there before. */
export const isRepeat = ({ detail }: Pick<MouseEvent, 'detail'>): boolean => detail > 1;
