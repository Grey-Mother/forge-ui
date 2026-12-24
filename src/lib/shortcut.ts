import { useEffect, useEffectEvent } from 'react';

/** Whether a modal is open: what is under it must not change, or text typed into it can be lost. */
export const hasOpenDialog = (): boolean => !!document.querySelector('dialog[open]');

/** Runs `run` on an Escape that nothing took before, nor belongs to an open dialog. */
export function useEscape(run: (e: KeyboardEvent) => void) {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape' && !e.defaultPrevented && !hasOpenDialog()) run(e);
  });

  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);
}

/** Runs `run` when `key` is pressed on its own: not while you type, nor with a dialog open. */
export function useShortcut(key: string, run: (e: KeyboardEvent) => void) {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key.toLowerCase() !== key || e.metaKey || e.ctrlKey || e.altKey) return;
    if (hasOpenDialog()) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '')) return;
    e.preventDefault();
    run(e);
  });

  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);
}
