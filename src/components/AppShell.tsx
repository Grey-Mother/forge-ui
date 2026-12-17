import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, isRouteErrorResponse, useRouteError } from 'react-router';
import { isSignedOut } from '../api';
import { useCan, useSession, useTicketsQuietly } from '../api/queries';
import { setPref, usePref } from '../lib/prefs';
import { hasOpenDialog } from '../lib/shortcut';
import { useToast } from '../lib/toast';
import { AccountMenu } from './AccountMenu';
import { CommandBar } from './CommandBar';
import { Icon } from './ui';

const NAV = [
  { to: '/', label: 'Board' },
  { to: '/tickets', label: 'Tickets' },
  { to: '/artifacts', label: 'Artifacts' },
  { to: '/agents', label: 'Agents' },
  { to: '/people', label: 'People' },
  { to: '/settings', label: 'Settings' },
] as const;

/** Tickets waiting for a person, shown on the Board link of someone who can decide them. */
function NeedsYou() {
  const canDecide: boolean = useCan('gates:decide');
  const waiting = useTicketsQuietly().filter((t) => t.status === 'waiting').length;
  if (!waiting || !canDecide) return null;
  return (
    <span
      className="bg-human/15 text-human rounded-full px-1.5 font-mono text-micro"
      title={`${waiting} waiting for a person`}
    >
      {waiting}
    </span>
  );
}

/** The board's round theme button: a moon in light mode, a sun in dark. */
function ThemeToggle() {
  const dark = usePref('theme') === 'dark';
  return (
    <button
      type="button"
      aria-pressed={dark}
      aria-label="Dark mode"
      title="Dark mode"
      onClick={() => setPref('theme', dark ? 'light' : 'dark')}
      className="btn group w-9 px-0"
    >
      <Icon
        name={dark ? 'sun' : 'moon'}
        className="text-muted group-hover:text-ink transition-transform duration-240 group-hover:-rotate-20"
      />
    </button>
  );
}

function Toaster() {
  const message = useToast();
  return (
    // NOTE: always in the page, or a screen reader misses the first message.
    <div
      role="status"
      className="pointer-events-none fixed bottom-5 left-1/2 z-50 max-w-[min(520px,92vw)] -translate-x-1/2"
    >
      {message && (
        <p className="bg-ink text-bg rounded-lg px-3 py-2 text-body shadow-lg">{message}</p>
      )}
    </div>
  );
}

function PageLoading() {
  return <div className="label animate-breathe p-6">loading…</div>;
}

/** The search box in the nav: it opens the command bar, as ⌘K does from anywhere. */
function SearchTrigger({ onOpen }: { onOpen: () => void }) {
  const mac: boolean = /Mac|iPhone|iPad/.test(navigator.userAgent);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="bg-panel2 text-soft hover:text-muted hover:bg-bg flex h-9 w-56 items-center gap-2 rounded-[9px] px-2.5 text-body transition-[background-color,box-shadow,color] [box-shadow:inset_0_0_0_1px_var(--color-line)] hover:[box-shadow:inset_0_0_0_1px_var(--color-dim),var(--shadow-card)] max-xl:w-8 max-xl:justify-center max-xl:px-0"
      aria-label="Search forge"
    >
      <Icon name="search" className="shrink-0" />
      <span className="flex-1 text-left max-xl:hidden">Search forge…</span>
      <kbd className="border-line rounded border px-1 font-mono text-micro max-xl:hidden">
        {mac ? '⌘' : 'Ctrl '}K
      </kbd>
    </button>
  );
}

export function AppShell() {
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      // NOTE: over another dialog it would lead away from the page, and from what is typed there.
      setSearching((on) => !on && !hasOpenDialog());
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="min-h-dvh">
      <header className="bg-bg/80 sticky top-0 z-10 flex h-[54px] items-center gap-4 px-[clamp(12px,1.6vw,28px)] backdrop-blur-md">
        <Link to="/" className="flex shrink-0 items-center gap-2.5">
          <img
            src="/logo.png"
            width="34"
            height="34"
            alt=""
            className="shadow-card rounded-full [image-rendering:pixelated]"
          />
          <span className="text-subtitle font-semibold max-sm:sr-only">
            Grey Mother
            <span className="text-muted text-subtitle font-mono font-normal">_forge</span>
          </span>
        </Link>
        <nav aria-label="Main" className="views min-w-0 overflow-x-auto [scrollbar-width:none]">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className="flex items-center gap-1.5 text-micro! tracking-[0.06em] uppercase"
            >
              {item.label}
              {item.to === '/' && <NeedsYou />}
            </NavLink>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-3">
          <SearchTrigger onOpen={() => setSearching(true)} />
          <ThemeToggle />
          <AccountMenu />
        </div>
      </header>
      <main className="pb-6">
        <Suspense fallback={<PageLoading />}>
          <Outlet />
        </Suspense>
      </main>
      <Toaster />
      {searching && <CommandBar open onClose={() => setSearching(false)} />}
    </div>
  );
}

/** A page failed, most often because forge did not answer. The shell stays up. */
export function PageError() {
  const error = useRouteError();
  const { error: session } = useSession();
  const wasOut = useRef(false);
  useEffect(() => {
    // NOTE: a page that failed because nobody was signed in loads again once someone is.
    if (isSignedOut(session)) wasOut.current = true;
    else if (!session && wasOut.current) window.location.reload();
  }, [session]);

  return (
    <div className="grid max-w-[60ch] gap-3 p-6">
      <h1 className="text-display font-bold">This page could not load</h1>
      <p className="text-muted text-body">
        {error instanceof Error ? error.message : 'An unexpected error.'}
      </p>
      <button type="button" className="btn w-fit" onClick={() => window.location.reload()}>
        Try again
      </button>
    </div>
  );
}

export function RouteError() {
  const error = useRouteError();
  const notFound = !error || (isRouteErrorResponse(error) && error.status === 404);
  return (
    <div className="grid h-dvh place-content-center gap-3 p-6 text-center">
      <h1 className="text-display font-bold">{notFound ? 'Nothing here' : 'Something broke'}</h1>
      <p className="text-muted max-w-[60ch] text-body">
        {notFound
          ? 'That page does not exist.'
          : error instanceof Error
            ? error.message
            : 'An unexpected error.'}
      </p>
      <Link to="/" className="btn mx-auto">
        Back to the board
      </Link>
    </div>
  );
}
