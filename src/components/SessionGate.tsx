import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { isSignedOut } from '../api';
import { useSession } from '../api/queries';
import { keepPlace, takePlace } from '../lib/returnTo';
import { toast } from '../lib/toast';
import { NoAnswer, SessionEnded, SignIn, type SignInReason } from './SignIn';

const PARAMETER = 'signin';
const REASONS: readonly string[] = ['no_access', 'failed', 'signed_out'];
const isReason = (value: string | null): value is SignInReason =>
  value !== null && REASONS.includes(value);

/** Why the sign-in page shows, read once and taken out of the address, so a reload starts clean. */
function useReason(): SignInReason | undefined {
  const [params, setParams] = useSearchParams();
  const [reason] = useState(params.get(PARAMETER));
  useEffect(() => {
    if (params.has(PARAMETER)) setParams({}, { replace: true });
  }, [params, setParams]);

  return isReason(reason) ? reason : undefined;
}

/**
 * Once someone is signed in, goes on to the page they asked for before that. If the account then
 * changes, as it can in another tab, the app loads anew: one person's text is never another's.
 */
function usePerson(id?: string) {
  const navigate = useNavigate();
  const [first, setFirst] = useState<string>();
  if (id && !first) setFirst(id);
  useEffect(() => {
    const place: string | undefined = first ? takePlace() : undefined;
    if (place) void navigate(place, { replace: true });
  }, [first, navigate]);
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
  usePerson(me?.id);
  useWelcomeBack(ended);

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
    <p role="status" className="text-muted grid min-h-dvh place-items-center text-body">
      Loading…
    </p>
  );
}
