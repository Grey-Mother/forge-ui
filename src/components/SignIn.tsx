import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SIGN_IN_URL } from '../api';
import { useWaitForSignIn } from '../api/queries';
import { lastPerson, type SignInReason } from '../lib/signIn';
import { Dialog } from './Dialog';
import { SignInScene } from './SignInScene';

interface Words {
  title: string;
  text: string;
  small?: string;
}

/** What the sign-in page says: on a first visit, or after what happened last. */
const SAYS: Record<SignInReason | 'welcome', Words> = {
  welcome: {
    title: 'Welcome to Forge',
    text: 'Your agents are already at work.',
    small: 'New here? Ask your team for an invite.',
  },
  no_access: {
    title: 'You’re not invited yet',
    text: 'Ask your team to invite the email you used, then try again.',
  },
  failed: {
    title: 'Sign-in did not finish',
    text: 'Nothing was changed. Try again.',
    small: 'If it keeps happening, tell an admin.',
  },
  signed_out: {
    title: 'You are signed out',
    text: 'Sign in again when you need to.',
    small: 'You are still signed in to Google in this browser.',
  },
};

/** The welcome for someone who signed in here before. Google's page lets anyone else pick theirs. */
const welcomeBack = (name: string): Words => ({
  title: `Welcome back, ${name}`,
  text: SAYS.welcome.text,
  small: `Not ${name}? Choose your account on the next page.`,
});

const BUTTON: string =
  'bg-ink text-bg mt-6 inline-flex h-9 items-center gap-[9px] rounded-lg px-3.5 text-body font-medium transition-opacity duration-150 hover:opacity-[.86]';

// NOTE: the "G" as Google's branding guidelines have it; only its size may change.
/* eslint-disable no-restricted-syntax -- Google's own colours */
function GoogleMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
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
/* eslint-enable no-restricted-syntax */

/** The words under the big agent. The heading takes the focus when it brings news. */
function Message({ words, news, children }: { words: Words; news: boolean; children: ReactNode }) {
  const { title, text, small } = words;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (news) heading.current?.focus();
  }, [news]);

  return (
    <div className="sign-in-swap flex flex-col items-center">
      <title>{title}</title>
      <h1
        ref={heading}
        tabIndex={-1}
        className="text-[32px] leading-[1.15] font-[600] tracking-[-.03em] text-balance outline-none [overflow-wrap:anywhere]"
      >
        {title}
      </h1>
      <p className="text-muted mt-2 text-balance">{text}</p>
      {children}
      {small && <p className="text-muted mt-3.5 text-body">{small}</p>}
    </div>
  );
}

/** The page for anyone forge does not know: one button. */
export function SignIn({ reason, onLeave }: { reason?: SignInReason; onLeave: () => void }) {
  const [person] = useState(lastPerson);
  const welcome: Words = person ? welcomeBack(person.name) : SAYS.welcome;
  const refused: boolean = reason === 'no_access';
  const bad: boolean = refused || reason === 'failed';

  return (
    <SignInScene pose={bad ? 'sad' : 'idle'} person={reason ? undefined : person}>
      <Message words={reason ? SAYS[reason] : welcome} news={!!reason}>
        <a
          href={SIGN_IN_URL}
          onClick={onLeave}
          data-wake
          className={refused ? BUTTON : `${BUTTON} pl-2`}
        >
          {!refused && (
            // eslint-disable-next-line no-restricted-syntax -- Google's mark goes on white, in dark mode too
            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-white">
              <GoogleMark size={13} />
            </span>
          )}
          {refused ? 'Use another account' : 'Continue with Google'}
        </a>
      </Message>
    </SignInScene>
  );
}

/** Forge did not say who is asking, so there is no page to show yet. */
export function NoAnswer({ reason, onRetry }: { reason: string; onRetry: () => void }) {
  const words: Words = {
    title: 'Forge is not answering',
    text: 'We could not check who you are.',
    small: reason,
  };

  return (
    <SignInScene pose="sad">
      <Message words={words} news>
        <button type="button" className={BUTTON} onClick={onRetry}>
          Try again
        </button>
      </Message>
    </SignInScene>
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
