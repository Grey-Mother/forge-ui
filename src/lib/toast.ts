import { useSyncExternalStore } from 'react';

export interface Toast {
  text: string;
  /** What can be done about it, such as taking it back. */
  action?: { label: string; run: () => void };
  /** Bad news stays until it is closed; good news leaves by itself. */
  stays?: boolean;
}

const NOTHING: Toast = { text: '' };
const SHOWN_MS: number = 6000;
let current: Toast = NOTHING;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Keeps the toast while it is pointed at, so its button does not leave from under the pointer. */
export const holdToast = () => clearTimeout(timer);

export function releaseToast() {
  clearTimeout(timer);
  if (current.text && !current.stays) timer = setTimeout(() => toast(''), SHOWN_MS);
}

export function toast(text: string, more: Omit<Toast, 'text'> = {}) {
  current = text ? { text, ...more } : NOTHING;
  releaseToast();
  listeners.forEach((l) => l());
}

export const useToast = (): Toast => useSyncExternalStore(subscribe, () => current);
