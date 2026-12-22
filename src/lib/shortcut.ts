import { useEffect, useEffectEvent } from 'react';

/** Runs `run` when `key` is pressed on its own: not while you type, nor with a dialog open. */
export function useShortcut(key: string, run: (e: KeyboardEvent) => void) {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key.toLowerCase() !== key || e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.querySelector('dialog[open]')) return;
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
