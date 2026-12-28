import { useSyncExternalStore } from 'react';
import type { LinkedTicket } from '../api/types';

export interface StartAsk {
  id: string;
  /** What was to start, such as "GM-7". */
  what: string;
  unfinished: LinkedTicket[];
  /** Sends the same start again, told to go ahead. */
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

  return () => listeners.delete(listener);
}

export const askStartAnyway = (ask: Omit<StartAsk, 'id'>): void =>
  change([...asks, { ...ask, id: crypto.randomUUID() }]);

export const settleStartAsk = ({ id }: StartAsk): void => change(asks.filter((a) => a.id !== id));

export const dropStartAsks = (): void => change([]);

export const useStartAsk = (): StartAsk | undefined =>
  useSyncExternalStore(subscribe, () => asks[0]);
