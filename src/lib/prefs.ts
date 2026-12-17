import { useSyncExternalStore } from 'react';

// Per-browser preferences.
type Pref = 'theme';
const key = (p: Pref) => `forge-ui:${p}`;
const listeners = new Set<() => void>();

export function getPref(p: Pref) {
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
  document.documentElement.classList.toggle('dark', value === 'dark');
  listeners.forEach((l) => l());
}

export function usePref(p: Pref) {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => getPref(p),
  );
}
