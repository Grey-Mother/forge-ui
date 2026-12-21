import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, isRouteErrorResponse, useRouteError } from 'react-router';
import { useTicketsQuietly } from '../api/queries';
import { cx } from '../lib/format';
import { setPref, usePref } from '../lib/prefs';
import { useToast } from '../lib/toast';
import { CommandBar } from './CommandBar';
import { CommentMode } from './CommentMode';
import { Avatar, Icon } from './ui';

const NAV = [
  { to: '/', label: 'Board', icon: 'board' },
  { to: '/tickets', label: 'Tickets', icon: 'ticket' },
  { to: '/artifacts', label: 'Artifacts', icon: 'artifact' },
  { to: '/agents', label: 'Agents', icon: 'agent' },
  { to: '/settings', label: 'Settings', icon: 'settings' },
] as const;

const RAIL_ITEM =
  'group text-muted hover:bg-panel2 hover:text-ink aria-[current=page]:bg-panel2 aria-[current=page]:text-ink relative grid size-8 shrink-0 place-items-center rounded-md transition-colors max-sm:size-10 max-sm:shrink [&_svg]:stroke-[1.25]';

/** The name of a rail item: always there for a screen reader, seen on hover and on keyboard focus. */
function RailLabel({ children }: { children: ReactNode }) {
  return (
    <span className="bg-ink text-bg pointer-events-none absolute left-full ml-2 rounded-md px-2 py-1 text-caption whitespace-nowrap opacity-0 transition-opacity group-hover:opacity-100 group-hover:delay-300 group-focus-visible:opacity-100 max-sm:sr-only">
      {children}
    </span>
  );
}

/** The board's link, with how many tickets wait for a person. */
function BoardLabel({ name }: { name: string }) {
  const waiting = useTicketsQuietly().filter((t) => t.status === 'waiting').length;
  if (!waiting) return <RailLabel>{name}</RailLabel>;
  return (
    <>
      <span
        aria-hidden="true"
        className="bg-human ring-rail absolute -top-0.5 -right-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full px-1 font-mono text-[9px] text-black leading-none font-semibold ring-2"
      >
        {waiting}
      </span>
      <RailLabel>
        {name} · {waiting} waiting for a person
      </RailLabel>
    </>
  );
}

/** Who forge sees you as (X-User-Id). Set in Settings. */
function Me() {
  const me = usePref('me');
  return (
    <Link to="/settings" className={RAIL_ITEM}>
      <Avatar name={me} size={24} />
      <RailLabel>{me || 'Who are you?'}</RailLabel>
    </Link>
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
  const message = useToast();
  return (
    <div
      role="status"
      className={cx(
        'bg-ink text-bg fixed bottom-5 left-1/2 z-50 max-sm:bottom-19 max-w-[min(520px,92vw)] -translate-x-1/2 rounded-lg px-3 py-2 text-body shadow-lg',
        !message && 'hidden',
      )}
    >
      {message}
    </div>
  );
}

function PageLoading() {
  return <div className="label animate-breathe p-6">loading…</div>;
}

/** Opens the command bar, as ⌘K does from anywhere. */
function SearchTrigger({ onOpen }: { onOpen: () => void }) {
  const mac: boolean = /Mac|iPhone|iPad/.test(navigator.userAgent);
  return (
    <button type="button" onClick={onOpen} className={RAIL_ITEM}>
      <Icon name="search" size={18} />
      <RailLabel>
        Search forge <kbd className="font-mono text-micro opacity-60">{mac ? '⌘' : 'Ctrl '}K</kbd>
      </RailLabel>
    </button>
  );
}

/** Whose forge this is, from the page's head: COMPANY_NAME where the UI runs. */
const company = (): string =>
  document.querySelector<HTMLMetaElement>('meta[name="company"]')?.content || 'forge';

export function AppShell() {
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      setSearching((on) => !on);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex min-h-dvh">
      {/* NOTE: a slim rail on the left; on a phone, a bar along the bottom. */}
      <aside className="bg-rail border-line sticky top-0 z-20 flex h-dvh w-14 shrink-0 flex-col items-center gap-1 border-r py-3 max-sm:gap-0 [@media(max-height:400px)]:gap-0 [@media(max-height:400px)]:py-1 max-sm:fixed max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:h-14 max-sm:w-auto max-sm:flex-row max-sm:justify-around max-sm:border-t max-sm:border-r-0 max-sm:px-2 max-sm:py-0">
        <Link
          to="/"
          className="group relative mb-2 grid place-items-center rounded-full max-sm:hidden"
        >
          <img
            src="/logo.png"
            width="32"
            height="32"
            alt=""
            className="shadow-card rounded-full [image-rendering:pixelated]"
          />
          <RailLabel>
            Grey Mother<span className="font-mono opacity-60">_{company()}</span>
          </RailLabel>
        </Link>
        <nav
          aria-label="Main"
          className="flex flex-col gap-1 max-sm:contents [@media(max-height:400px)]:gap-0"
        >
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/'} className={RAIL_ITEM}>
              <Icon name={item.icon} size={18} />
              {item.to === '/' ? (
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
        <div className="border-line mt-1 border-t pt-2 max-sm:contents">
          <Me />
        </div>
      </aside>
      <main className="min-w-0 flex-1 pb-6 max-sm:pb-20">
        <Suspense fallback={<PageLoading />}>
          <Outlet />
        </Suspense>
      </main>
      <Toaster />
      {searching && <CommandBar open onClose={() => setSearching(false)} />}
      {import.meta.env.DEV && <CommentMode />}
    </div>
  );
}

/** A page failed, most often because forge did not answer. The shell stays up. */
export function PageError() {
  const error = useRouteError();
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
