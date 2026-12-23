import type { Me } from '../api/types';
import { nameColor } from './format';
import { takePlace } from './returnTo';

/** Says in the sign-in page's address why it shows. Forge sends people there with it too. */
export const SIGN_IN_PARAMETER: string = 'signin';
export const SIGN_IN_REASONS = ['no_access', 'failed', 'signed_out'] as const;
export type SignInReason = (typeof SIGN_IN_REASONS)[number];
export const isSignInReason = (value: string | null): value is SignInReason =>
  SIGN_IN_REASONS.some((reason) => reason === value);

const SIGNED_OUT: SignInReason = 'signed_out';
const SIGNED_OUT_URL: string = `/?${SIGN_IN_PARAMETER}=${SIGNED_OUT}`;
// NOTE: one channel to send and to listen on, since a channel never hears itself.
const tabs: BroadcastChannel = new BroadcastChannel('forge-ui:sign-out');

/** Loads the app anew, so nothing one person read or typed here is left for the next. */
function leave(): void {
  takePlace();
  window.location.assign(SIGNED_OUT_URL);
}

/** Leaves in this tab and in every other one, once the session is over at forge. */
export function leaveEverywhere(): void {
  tabs.postMessage(SIGNED_OUT);
  leave();
}

/** Leaves here too when the person signs out in another tab. Returns how to stop listening. */
export function followSignOut(): () => void {
  tabs.addEventListener('message', leave);

  return () => tabs.removeEventListener('message', leave);
}

const PERSON_KEY = 'forge-ui:last-person';

/** What the sign-in page shows of who was here last. Not their email: anyone at the browser sees it. */
export interface LastPerson {
  name: string;
  initials: string;
  /** Of their avatar, as everywhere in the app. */
  color: string;
}

const isLastPerson = (value: unknown): value is LastPerson =>
  typeof value === 'object' &&
  value !== null &&
  ['name', 'initials'].every((key) => typeof Reflect.get(value, key) === 'string') &&
  /^#[0-9a-f]{6}$/i.test(String(Reflect.get(value, 'color')));

/** The first letters of the first and the last word: "MC". */
function initialsOf(name: string): string {
  const words: string[] = name.trim().split(/\s+/);
  const ends: string[] = words.length > 1 ? [words[0] ?? '', words.at(-1) ?? ''] : words;

  return ends
    .map((word) => [...word][0] ?? '')
    .join('')
    .toUpperCase();
}

/** Keeps what to call the person in this browser, to greet them the next time they sign in. */
export function rememberPerson({ nickname, name, email }: Me): void {
  const full: string = name?.trim() || nickname?.trim() || '';
  const called: string = nickname?.trim() || full.split(/\s+/)[0] || '';
  const person: LastPerson = { name: called, initials: initialsOf(full), color: nameColor(email) };
  try {
    if (called) localStorage.setItem(PERSON_KEY, JSON.stringify(person));
    else localStorage.removeItem(PERSON_KEY);
  } catch {
    // NOTE: without storage the page greets everyone alike.
  }
}

/** Who signed in last in this browser. */
export function lastPerson(): LastPerson | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PERSON_KEY) ?? 'null');

    return isLastPerson(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
