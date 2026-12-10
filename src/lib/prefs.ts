import { useSyncExternalStore } from 'react';

// Per-browser preferences: who you are on the board, and the theme.
type Pref = 'me' | 'theme';
const key = (p: Pref) => `forge-ui:${p}`;
const listeners = new Set<() => void>();

function read(p: Pref) {
  try {
    return localStorage.getItem(key(p)) ?? '';
  } catch {
    return '';
  }
}

export function setPref(p: Pref, value: string) {
  try {
    localStorage.setItem(key(p), value);
  } catch {
    // Storage is blocked: the choice lasts until reload.
  }
  if (p === 'theme') document.documentElement.classList.toggle('light', value === 'light');
  listeners.forEach((l) => l());
}

export function usePref(p: Pref) {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => read(p),
  );
}
