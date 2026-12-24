import { useState } from 'react';
import { useMe, useSignOut } from '../api/queries';
import { useDismiss } from '../lib/dismiss';
import { cx } from '../lib/format';
import { ROLE_NAME, nameOf } from '../lib/people';
import { Avatar, Icon, RAIL_ITEM, RailLabel } from './ui';

const ITEM =
  'hover:bg-panel2 flex h-[34px] w-full items-center rounded-[7px] px-2.5 text-left text-body font-medium transition-colors duration-160 max-sm:h-11';

/** Who is signed in, their role, and the way out. */
export function AccountMenu() {
  const me = useMe();
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);
  const [close] = useState(() => () => setOpen(false));
  const box = useDismiss(open, close);
  if (!me) return null;

  return (
    <div ref={box} className="relative max-sm:order-last">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`Account: ${nameOf(me)}`}
        onClick={() => setOpen(!open)}
        className={RAIL_ITEM}
      >
        <Avatar name={me.email} label={nameOf(me)} size={28} initials />
        <RailLabel>{nameOf(me)}</RailLabel>
      </button>
      {open && (
        <div className="tk-pop absolute top-0 left-full z-30 ml-5 w-max max-w-[260px] min-w-[180px] rounded-[10px] p-[5px] max-sm:top-auto max-sm:right-0 max-sm:bottom-full max-sm:left-auto max-sm:mb-3.5 max-sm:ml-0">
          <div className="border-line mb-[5px] border-b px-2.5 pt-1.5 pb-2.5">
            <p
              dir="auto"
              className={cx(
                'truncate text-left text-body font-medium',
                // NOTE: someone without a name shows as their email, which stays as it is.
                !nameOf(me).includes('@') && 'capitalize',
              )}
            >
              {nameOf(me)}
            </p>
            <p className="text-muted flex items-center gap-1.5 text-caption">
              <Icon name="crown" size={14} strokeWidth="1.4" />
              {ROLE_NAME[me.role]}
            </p>
          </div>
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
      )}
    </div>
  );
}
