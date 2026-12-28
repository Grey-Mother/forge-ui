import type { LinkedTicket } from '../api/types';
import { useSyncExternalStore } from 'react';

export interface StartAsk {
  id: string;
  what: string;
  unfinished: LinkedTicket[];
  start: () => void;
}

// NOTE: a list, as two quick drags can both be refused before the first is answered.
let asks: StartAsk[] = [];
const listeners: Set<() => void> = new Set();

function change(next: StartAsk[]): void {
  asks = next;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const unsubscribe = (): boolean => listeners.delete(listener);

  return unsubscribe;
}

export function askStartAnyway(ask: Omit<StartAsk, 'id'>): void {
  const id: string = crypto.randomUUID();
  const next: StartAsk[] = [...asks, { ...ask, id }];
  change(next);
}

export function settleStartAsk({ id }: StartAsk): void {
  const next: StartAsk[] = asks.filter((ask) => ask.id !== id);
  change(next);
}

export const dropStartAsks = (): void => change([]);

export const useStartAsk = (): StartAsk | undefined =>
  useSyncExternalStore(subscribe, () => asks[0]);
