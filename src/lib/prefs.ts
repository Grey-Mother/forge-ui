import { useSyncExternalStore } from 'react';

type Pref = 'theme' | 'log' | 'artifact' | 'sound' | 'visit';
const key = (p: Pref) => `forge-ui:${p}`;
const listeners = new Set<() => void>();
/** What storage did not take: it lasts until reload. */
const unsaved: Partial<Record<Pref, string>> = {};

export function getPref(p: Pref) {
  if (unsaved[p] !== undefined) return unsaved[p];
  try {
    return localStorage.getItem(key(p)) ?? '';
  } catch {
    return '';
  }
}

export function setPref(p: Pref, value: string) {
  try {
    localStorage.setItem(key(p), value);
    delete unsaved[p];
  } catch {
    unsaved[p] = value;
  }
  if (p === 'theme') document.documentElement.classList.toggle('dark', value === 'dark');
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
