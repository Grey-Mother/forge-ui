import { useEffect, useRef, type ReactNode } from 'react';
import { SIGN_IN_URL } from '../api';
import { useWaitForSignIn } from '../api/queries';
import { Dialog } from './Dialog';
import { Seal } from './Engraving';

export type SignInReason = 'no_access' | 'failed' | 'signed_out';

interface Words {
  title: string;
  accent: string;
  text: string;
  small?: string;
}

/** What the sign-in page says: on a first visit, or after what happened last. */
const SAYS: Record<SignInReason | 'welcome', Words> = {
  welcome: {
    title: 'Sign in to',
    accent: 'Grey Mother.',
    text: 'Use your work account.',
    small: 'Only people an admin invited can sign in.',
  },
  no_access: {
    title: 'This account has',
    accent: 'no access.',
    text: 'Ask an admin for access, and tell them which email you used. If you have more than one Google account, try another.',
  },
  failed: {
    title: 'Sign-in did',
    accent: 'not finish.',
    text: 'Nothing was changed. Try again.',
    small: 'If it keeps happening, tell an admin.',
  },
  signed_out: {
    title: 'You are',
    accent: 'signed out.',
    text: 'Sign in again when you need to.',
    small: 'You are still signed in to Google in this browser.',
  },
};

// The "G" as Google's branding guidelines have it; only its size may change.
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

/** One card in the middle of an empty page. The heading takes the focus when it brings news. */
function Card({ words, news, children }: { words: Words; news: boolean; children: ReactNode }) {
  const { title, accent, text, small } = words;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (news) heading.current?.focus();
  }, [news]);

  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <title>{`${title} ${accent}`}</title>
      <div className="plate [box-shadow:var(--shadow-card),var(--shadow-lift-lg)] grid w-[min(400px,100%)] justify-items-center p-10 text-center max-[480px]:px-6">
        <Seal />
        <h1
          ref={heading}
          tabIndex={-1}
          className="mt-6 text-title font-medium text-balance outline-none"
        >
          {title}{' '}
          <em className="block font-serif text-[40px] leading-[1.15] font-normal">{accent}</em>
        </h1>
        <p className="text-muted mt-2 text-subtitle text-pretty">{text}</p>
        <div className="mt-7 grid w-full">{children}</div>
        {small && <p className="text-muted mt-4 text-caption">{small}</p>}
      </div>
    </main>
  );
}

/** The page for anyone forge does not know: one card, one button. */
export function SignIn({ reason, onLeave }: { reason?: SignInReason; onLeave: () => void }) {
  return (
    <Card words={SAYS[reason ?? 'welcome']} news={!!reason}>
      <a href={SIGN_IN_URL} onClick={onLeave} className="google-btn">
        <GoogleMark />
        Sign in with Google
      </a>
    </Card>
  );
}

/** Forge did not say who is asking, so there is no page to show yet. */
export function NoAnswer({ reason, onRetry }: { reason: string; onRetry: () => void }) {
  const words: Words = {
    title: 'Grey Mother is',
    accent: 'not answering.',
    text: 'We could not check who you are.',
    small: reason,
  };

  return (
    <Card words={words} news>
      <button type="button" className="btn h-11" onClick={onRetry}>
        Try again
      </button>
    </Card>
  );
}

/** Over a page whose session ended. Signing in happens in another tab, so nothing typed is lost. */
export function SessionEnded() {
  useWaitForSignIn();
  return (
    <Dialog title="You have been signed out" asks className="w-[min(420px,94vw)]">
      <div className="grid gap-5 p-5">
        <p className="text-subtitle">Sign in again to carry on. What you typed is still here.</p>
        <a
          href={SIGN_IN_URL}
          target="_blank"
          rel="noopener"
          data-autofocus
          aria-describedby="sign-in-tab"
          className="google-btn"
        >
          <GoogleMark />
          Sign in with Google
        </a>
        <p id="sign-in-tab" className="text-muted text-center text-caption">
          Opens a new tab. Come back here when you are done.
        </p>
      </div>
    </Dialog>
  );
}
