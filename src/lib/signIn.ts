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
