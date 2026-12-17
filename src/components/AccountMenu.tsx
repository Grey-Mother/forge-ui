import { useState } from 'react';
import { useMe, useSignOut } from '../api/queries';
import { useDismiss } from '../lib/dismiss';
import { ROLE_NAME, fullRole, nameOf } from '../lib/people';
import { RoleMark } from './Engraving';
import { Avatar } from './ui';

const ITEM =
  'hover:bg-panel2 flex h-9 w-full items-center rounded-md px-2.5 text-left text-body transition-colors';

/** Who is signed in, what their role lets them do, and the way out. */
export function AccountMenu() {
  const me = useMe();
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);
  const [close] = useState(() => () => setOpen(false));
  const box = useDismiss(open, close);
  if (!me) return null;

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`Account: ${nameOf(me)}`}
        onClick={() => setOpen(!open)}
        className="hover:bg-panel2 flex h-9 items-center gap-2 rounded-full py-0.5 pr-2.5 pl-1.5 transition-colors max-xl:pr-1.5"
      >
        <Avatar name={me.email} size={24} />
        <span dir="auto" className="text-muted max-w-40 truncate text-caption max-xl:hidden">
          {nameOf(me)}
        </span>
      </button>
      {open && (
        <div className="bg-bg animate-pop absolute top-full right-0 z-30 mt-2 w-[260px] rounded-xl [box-shadow:var(--shadow-card),var(--shadow-lift-lg)]">
          <div className="px-4 pt-4 pb-3.5">
            <p dir="auto" className="truncate text-left text-subtitle font-semibold">
              {nameOf(me)}
            </p>
            {me.name && <p className="text-muted truncate text-caption">{me.email}</p>}
          </div>
          <div className="border-line flex gap-2.5 border-y px-4 py-3">
            <RoleMark role={me.role} />
            <p className="text-muted text-caption">
              <b className="text-ink font-semibold">{ROLE_NAME[me.role]}.</b> {fullRole(me.role)}
            </p>
          </div>
          <div className="p-[5px]">
            <button
              type="button"
              className={ITEM}
              aria-disabled={signOut.isPending}
              onClick={() => !signOut.isPending && signOut.mutate()}
            >
              {signOut.isPending ? 'Signing out…' : 'Sign out'}
            </button>
            <p role="alert" className="text-bad px-2.5 text-caption">
              {signOut.isError && (
                <span className="block pb-2">You are still signed in. Try again.</span>
              )}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
