import { Suspense } from 'react';
import { Link, NavLink, Outlet, isRouteErrorResponse, useRouteError } from 'react-router';
import { useTicketsQuietly } from '../api/queries';
import { cx } from '../lib/format';
import { setPref, usePref } from '../lib/prefs';
import { useToast } from '../lib/toast';
import { Avatar, Icon } from './ui';

const NAV = [
  { to: '/', label: 'Board', icon: 'board' },
  { to: '/pipeline', label: 'Pipeline', icon: 'pipeline' },
  { to: '/tickets', label: 'Tickets', icon: 'list' },
  { to: '/designs', label: 'Designs', icon: 'design' },
  { to: '/artifacts', label: 'Artifacts', icon: 'artifact' },
  { to: '/agents', label: 'Agents', icon: 'agent' },
  { to: '/settings', label: 'Settings', icon: 'settings' },
] as const;

/** Tickets waiting for a person, shown on the Pipeline link. */
function NeedsYou() {
  const waiting = useTicketsQuietly().filter((t) => t.status === 'waiting').length;
  if (!waiting) return null;
  return (
    <span
      className="bg-human/15 text-human ml-auto rounded-full px-1.5 font-mono text-[10.5px]"
      title={`${waiting} waiting for a person`}
    >
      {waiting}
    </span>
  );
}

/** Who forge sees you as (X-User-Id). Set in Settings. */
function Me() {
  const me = usePref('me');
  return (
    <Link to="/settings" className="hover:bg-panel2 flex items-center gap-2 rounded-lg px-2 py-1.5">
      <Avatar name={me} />
      <span className={cx('truncate text-[13px]', me ? 'text-muted' : 'text-human')}>
        {me || 'Who are you?'}
      </span>
    </Link>
  );
}

function ThemeToggle() {
  const light = usePref('theme') === 'light';
  return (
    <button
      type="button"
      onClick={() => setPref('theme', light ? 'dark' : 'light')}
      className="btn-ghost w-full justify-start"
    >
      <Icon name={light ? 'moon' : 'sun'} />
      {light ? 'Dark theme' : 'Light theme'}
    </button>
  );
}

function Toaster() {
  const message = useToast();
  return (
    <div
      role="status"
      className={cx(
        'bg-ink text-bg fixed bottom-5 left-1/2 z-50 max-w-[min(520px,92vw)] -translate-x-1/2 rounded-lg px-3 py-2 text-[13px] shadow-lg',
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

export function AppShell() {
  return (
    <div className="grid h-dvh grid-cols-[208px_minmax(0,1fr)]">
      <aside className="bg-rail border-line flex flex-col gap-1 border-r p-3">
        <Link to="/" className="mb-3 flex items-center gap-2.5 rounded-lg px-1.5 py-1">
          <img
            src="/logo.png"
            width="34"
            height="34"
            alt=""
            className="rounded-full [image-rendering:pixelated]"
          />
          <span className="leading-tight">
            <span className="block text-[15px] font-medium">Grey Mother</span>
            <span className="text-soft font-mono text-[12px] tracking-tight">_forge</span>
          </span>
        </Link>
        <nav aria-label="Main" className="grid gap-0.5">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                cx(
                  'flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] transition-colors',
                  isActive ? 'bg-panel2 text-ink' : 'text-muted hover:bg-panel hover:text-ink',
                )
              }
            >
              <Icon name={item.icon} size={15} />
              {item.label}
              {item.to === '/pipeline' && <NeedsYou />}
            </NavLink>
          ))}
        </nav>
        <div className="border-line mt-auto grid gap-0.5 border-t pt-2">
          <Me />
          <ThemeToggle />
        </div>
      </aside>
      <main className="overflow-auto">
        <Suspense fallback={<PageLoading />}>
          <Outlet />
        </Suspense>
      </main>
      <Toaster />
    </div>
  );
}

/** A page failed, most often because forge did not answer. The shell stays up. */
export function PageError() {
  const error = useRouteError();
  return (
    <div className="grid max-w-[60ch] gap-3 p-6">
      <h1 className="text-xl font-medium">This page could not load</h1>
      <p className="text-muted text-[13px]">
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
      <h1 className="text-xl font-medium">{notFound ? 'Nothing here' : 'Something broke'}</h1>
      <p className="text-muted max-w-[60ch] text-[13px]">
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
