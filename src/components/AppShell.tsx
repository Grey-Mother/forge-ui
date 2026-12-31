import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, isRouteErrorResponse, useRouteError } from 'react-router';
import { isSignedOut } from '../api';
import { useCan, useMe, useSession, useTicketsQuietly } from '../api/queries';
import type { Me } from '../api/types';
import { setPref, usePref } from '../lib/prefs';
import { MOD_KEY, hasOpenDialog } from '../lib/shortcut';
import { holdToast, releaseToast, toast, useToast } from '../lib/toast';
import { AccountMenu } from './AccountMenu';
import { CommandBar } from './CommandBar';
import { CommentMode } from './CommentMode';
import { NotFound } from './NotFound';
import { StartAnywayDialog } from './StartAnywayDialog';
import { Icon, RAIL_ITEM, RailLabel } from './ui';

const NAV = [
  { to: '/', label: 'Home', icon: 'home' },
  { to: '/tickets', label: 'Board', icon: 'ticket' },
  { to: '/office', label: 'Office', icon: 'office' },
  { to: '/artifacts', label: 'Artifacts', icon: 'artifact' },
  { to: '/agents', label: 'Agents', icon: 'agent' },
  { to: '/members', label: 'Members', icon: 'people', needs: 'users:manage' },
  { to: '/mcp-servers', label: 'MCP servers', icon: 'server', needs: 'mcp-servers:manage' },
  { to: '/settings', label: 'Settings', icon: 'settings' },
] as const;

/** The board's link, with how many tickets wait for a person who can decide them. */
function BoardLabel({ name }: { name: string }) {
  const canDecide: boolean = useCan('gates:decide');
  const waiting = useTicketsQuietly().filter((t) => t.status === 'waiting').length;
  if (!waiting || !canDecide) return <RailLabel>{name}</RailLabel>;
  return (
    <>
      <span
        aria-hidden="true"
        className="text-bg ring-rail pointer-events-none absolute -top-px -right-0.5 grid h-4 min-w-4 place-items-center rounded-[5px] bg-(--tk-ask) px-1 font-mono text-micro leading-4 font-medium ring-2"
      >
        {/* NOTE: centred by the digits themselves, not by the font's line around them. */}
        <span className="[text-box:trim-both_cap_alphabetic]">{waiting}</span>
      </span>
      <RailLabel>
        {name} · {waiting} waiting for a person
      </RailLabel>
    </>
  );
}

/** A moon in light mode, a sun in dark. */
function ThemeToggle() {
  const dark = usePref('theme') === 'dark';
  return (
    <button
      type="button"
      aria-pressed={dark}
      onClick={() => setPref('theme', dark ? 'light' : 'dark')}
      className={RAIL_ITEM}
    >
      <Icon name={dark ? 'sun' : 'moon'} size={18} />
      <RailLabel>Dark mode</RailLabel>
    </button>
  );
}

function Toaster() {
  const { text, action, stays } = useToast();
  return (
    // NOTE: always in the page, or a screen reader misses the first message.
    <div
      role="status"
      className="pointer-events-none fixed bottom-5 left-1/2 z-50 max-w-[min(520px,92vw)] -translate-x-1/2 max-sm:bottom-19"
    >
      {text && (
        <div
          onPointerEnter={holdToast}
          onPointerLeave={releaseToast}
          onFocus={holdToast}
          onBlur={releaseToast}
          className="animate-pop pointer-events-auto flex min-h-10.5 items-center gap-2.5 rounded-[10px] bg-(--tk-card) py-1.5 pr-2 pl-3.5 text-[13.5px] shadow-[var(--tk-ring),var(--tk-lift)]"
        >
          <p className="min-w-0 pr-2 [overflow-wrap:anywhere]">{text}</p>
          {action && (
            <button
              type="button"
              onClick={() => {
                toast('');
                action.run();
              }}
              className="hover:bg-panel2 h-7.5 shrink-0 rounded-md px-2.5 font-medium transition-colors"
            >
              {action.label}
            </button>
          )}
          {stays && (
            <button
              type="button"
              aria-label="Close message"
              onClick={() => toast('')}
              className="tk-icon"
            >
              <Icon name="close" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function PageLoading() {
  return <div className="label animate-breathe p-6">loading…</div>;
}

/** Opens the command bar, as ⌘K does from anywhere. */
function SearchTrigger({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className={RAIL_ITEM}>
      <Icon name="search" size={18} />
      <RailLabel>
        Search forge <kbd className="font-mono text-micro opacity-60">{MOD_KEY} K</kbd>
      </RailLabel>
    </button>
  );
}

export function AppShell() {
  const [searching, setSearching] = useState(false);
  const me: Me | undefined = useMe();
  const nav = NAV.filter((item) => !('needs' in item) || me?.permissions.includes(item.needs));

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
    <div className="flex min-h-dvh">
      {/* NOTE: a slim rail on the left; on a phone, a bar along the bottom. An odd width, for its
          1px border: what is centred in it then starts on a whole pixel. */}
      <aside className="bg-rail border-line sticky top-0 z-20 flex h-dvh w-[57px] shrink-0 flex-col items-center gap-1 border-r py-3 max-sm:gap-0 [@media(max-height:400px)]:gap-0 [@media(max-height:400px)]:py-1 max-sm:fixed max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:h-14 max-sm:w-auto max-sm:flex-row max-sm:justify-around max-sm:border-t max-sm:border-r-0 max-sm:px-2 max-sm:py-0">
        <div className="border-line mb-1 border-b pb-2 max-sm:contents">
          <AccountMenu />
        </div>
        <nav
          aria-label="Main"
          className="flex flex-col gap-1 max-sm:contents [@media(max-height:400px)]:gap-0"
        >
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/'} className={RAIL_ITEM}>
              <Icon name={item.icon} size={17} />
              {item.to === '/tickets' ? (
                <BoardLabel name={item.label} />
              ) : (
                <RailLabel>{item.label}</RailLabel>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="flex-1 max-sm:hidden" />
        <SearchTrigger onOpen={() => setSearching(true)} />
        <ThemeToggle />
      </aside>
      <main className="min-w-0 flex-1 pb-6 max-sm:pb-20">
        <Suspense fallback={<PageLoading />}>
          <Outlet />
        </Suspense>
      </main>
      <Toaster />
      <StartAnywayDialog />
      {searching && <CommandBar onClose={() => setSearching(false)} />}
      {import.meta.env.DEV && <CommentMode />}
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
  if (!error || (isRouteErrorResponse(error) && error.status === 404)) return <NotFound />;
  return (
    <div className="grid h-dvh place-content-center gap-3 p-6 text-center">
      <h1 className="text-display font-bold">Something broke</h1>
      <p className="text-muted max-w-[60ch] text-body">
        {error instanceof Error ? error.message : 'An unexpected error.'}
      </p>
      <Link to="/tickets" className="btn mx-auto">
        Back to the board
      </Link>
    </div>
  );
}
