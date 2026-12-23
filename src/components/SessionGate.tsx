import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { isSignedOut } from '../api';
import { useSession } from '../api/queries';
import { isHome, keepPlace, takePlace } from '../lib/returnTo';
import {
  SIGN_IN_PARAMETER,
  followSignOut,
  isSignInReason,
  rememberPerson,
  type SignInReason,
} from '../lib/signIn';
import { toast } from '../lib/toast';
import { NoAnswer, SessionEnded, SignIn } from './SignIn';

/** Why the sign-in page shows, read once and taken out of the address, so a reload starts clean. */
function useReason(): SignInReason | undefined {
  const [params, setParams] = useSearchParams();
  const [value] = useState(params.get(SIGN_IN_PARAMETER));
  useEffect(() => {
    if (params.has(SIGN_IN_PARAMETER)) setParams({}, { replace: true });
  }, [params, setParams]);

  const reason: SignInReason | undefined = isSignInReason(value) ? value : undefined;

  return reason;
}

/**
 * Once someone is signed in, goes on to the page they asked for before that. Forge sends them to
 * the front page; on any other page they went there themselves, so the kept one is only dropped.
 */
function useReturnToPlace(signedIn: boolean) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const landed: boolean = isHome(pathname);
  useEffect(() => {
    const place: string | undefined = signedIn ? takePlace() : undefined;
    if (place && landed) void navigate(place, { replace: true });
  }, [signedIn, landed, navigate]);
}

/**
 * Loads the app anew when the account changes, as it can in another tab: one person's text is
 * never another's.
 */
function useReloadOnNewPerson(id?: string) {
  const [first, setFirst] = useState(id);
  if (id && !first) setFirst(id);
  useEffect(() => {
    if (first && id && id !== first) window.location.assign('/');
  }, [first, id]);
}

/** Whether the session of the person on the page is over. Only forge knowing them again ends that. */
function useEnded(known: boolean, error: Error | null): boolean {
  const [was, setWas] = useState(false);
  // NOTE: forge not answering while they are signed out must not look like a way back in.
  const ended: boolean = known && (isSignedOut(error) || (was && !!error));
  if (ended !== was) setWas(ended);

  return ended;
}

/** Says that the session is back, once the sign-in over the page has gone. */
function useWelcomeBack(ended: boolean) {
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !ended) toast('You are signed in again.');
    was.current = ended;
  }, [ended]);
}

/**
 * Shows the app to people who are signed in, and the sign-in page to everyone else. A session that
 * ends while a page is open leaves the page as it is, with the sign-in over it.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const { data: me, error, refetch } = useSession();
  const { pathname, search } = useLocation();
  const reason: SignInReason | undefined = useReason();
  const ended: boolean = useEnded(!!me, error);
  useReturnToPlace(!!me);
  useReloadOnNewPerson(me?.id);
  useWelcomeBack(ended);
  useEffect(followSignOut, []);
  useEffect(() => {
    if (me) rememberPerson(me);
  }, [me]);

  if (me)
    return (
      <>
        {children}
        {ended && <SessionEnded />}
      </>
    );

  if (isSignedOut(error))
    return <SignIn reason={reason} onLeave={() => keepPlace(pathname + search)} />;

  if (error) return <NoAnswer reason={error.message} onRetry={() => void refetch()} />;
  return (
    // NOTE: shows only after a second, since a word that is gone in a moment is a flicker.
    <p
      role="status"
      className="text-muted grid min-h-dvh animate-[pop_0.24s_1s_backwards] place-items-center text-body"
    >
      Loading…
    </p>
  );
}
