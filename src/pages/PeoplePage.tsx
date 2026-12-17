import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useCan, useMe, useUpdateUser, useUsers } from '../api/queries';
import type { Me, UpdateUser, User } from '../api/types';
import { ConfirmRemoveDialog } from '../components/ConfirmRemoveDialog';
import { ChangeRoleDialog } from '../components/ChangeRoleDialog';
import { Dialog } from '../components/Dialog';
import { RoleMark } from '../components/Engraving';
import { InvitationCard } from '../components/InvitationCard';
import { InviteDialog } from '../components/InviteDialog';
import { Avatar, Icon, PageHeader } from '../components/ui';
import { cx } from '../lib/format';
import { ROLE_NAME, aRole, accessRefusal, nameOf } from '../lib/people';
import { toast } from '../lib/toast';

const isRemoved = (user: User): boolean => user.status === 'disabled';
const isInvited = (user: User): boolean => user.status === 'invited';

const day = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** The dialog that is open, and the person it is about. */
type Open = { kind: 'invite' } | { kind: 'role' | 'remove' | 'share'; user: User };

function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="border-dim text-muted rounded-full border px-1.5 font-mono text-micro leading-4">
      {children}
    </span>
  );
}

function Person({ user, me, added }: { user: User; me: Me; added: ReactNode }) {
  return (
    <div className="flex items-center gap-3 max-sm:items-start">
      <Avatar name={user.email} size={30} pending={isInvited(user)} />
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-subtitle font-semibold [overflow-wrap:anywhere]">
          {nameOf(user)}
          {user.id === me.id && <Badge>You</Badge>}
        </p>
        {user.name && (
          <p className="text-muted text-caption font-normal [overflow-wrap:anywhere]">
            {user.email}
          </p>
        )}
        <p className="text-muted mt-0.5 text-caption font-normal sm:hidden">{added}</p>
      </div>
    </div>
  );
}

const Added = ({ user }: { user: User }) => (
  <>
    <time dateTime={user.created} className="block whitespace-nowrap tabular-nums">
      {day(user.created)}
    </time>
    {user.invited_by && <span className="[overflow-wrap:anywhere]">by {user.invited_by}</span>}
  </>
);

function Role({ user, changes = false }: { user: User; changes?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 font-medium">
      <RoleMark role={user.role} />
      <span className={cx(changes && 'border-dim group-hover:border-ink border-b border-dotted')}>
        {ROLE_NAME[user.role]}
      </span>
    </span>
  );
}

interface RowProps {
  user: User;
  me: Me;
  /** What an admin can do with this person; left out for everyone else. */
  onOpen?: (open: Open) => void;
  onRestore: (user: User) => void;
  busy: boolean;
}

const QUIET = 'text-muted hover:bg-panel2 h-7 rounded-md px-2 text-caption transition-colors';

function RowActions({ user, onOpen, onRestore, busy }: Omit<RowProps, 'me'>) {
  const who: string = nameOf(user);
  if (isRemoved(user)) {
    const restore: string = `Restore as ${ROLE_NAME[user.role]}`;
    return (
      <button
        type="button"
        className="btn btn-sm"
        aria-label={`${restore}: ${who}`}
        aria-disabled={busy}
        onClick={() => !busy && onRestore(user)}
      >
        {restore}
      </button>
    );
  }
  const remove: string = isInvited(user) ? 'Withdraw invite' : 'Remove';
  return (
    <>
      {isInvited(user) && (
        <button
          type="button"
          className={cx(QUIET, 'hover:text-ink')}
          aria-label={`Share the address with ${who}`}
          onClick={() => onOpen?.({ kind: 'share', user })}
        >
          Share
        </button>
      )}
      <button
        type="button"
        className={cx(QUIET, 'hover:text-bad')}
        aria-label={`${remove} ${who}`}
        disabled={busy}
        onClick={() => onOpen?.({ kind: 'remove', user })}
      >
        {remove}
      </button>
    </>
  );
}

function Row({ user, me, onOpen, onRestore, busy }: RowProps) {
  const isMe: boolean = user.id === me.id;
  const admin: boolean = !!onOpen && !isMe;
  const actions: ReactNode = isMe ? (
    <span className="text-muted px-2 text-caption font-normal">
      You can’t change your own access.
    </span>
  ) : (
    <RowActions user={user} onOpen={onOpen} onRestore={onRestore} busy={busy} />
  );
  // NOTE: on a phone there is room for two columns, so the last two go under the person.
  return (
    <tr>
      <th scope="row" className="td w-[42%] text-left font-normal max-sm:w-full">
        <Person user={user} me={me} added={<Added user={user} />} />
        {onOpen && <div className="mt-1 ml-[34px] flex flex-wrap sm:hidden">{actions}</div>}
      </th>
      <td className="td whitespace-nowrap max-sm:align-top">
        {admin && !isRemoved(user) ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onOpen?.({ kind: 'role', user })}
            className="hover:bg-panel2 group -ml-2 inline-flex h-8 items-center gap-2 rounded-lg px-2 transition-colors"
          >
            <span className="sr-only">Change the role of {nameOf(user)}: </span>
            <Role user={user} changes />
          </button>
        ) : (
          <Role user={user} />
        )}
      </td>
      <td className="td text-muted text-caption max-sm:hidden">
        <Added user={user} />
      </td>
      {onOpen && (
        <td className="td max-sm:hidden">
          <div className="flex items-center justify-end">{actions}</div>
        </td>
      )}
    </tr>
  );
}

const HEAD = 'th text-ink';

type TableProps = Omit<RowProps, 'user' | 'busy'> & {
  caption: string;
  users: User[];
  busyId?: string;
  /** What the date of each person says. */
  since?: string;
};

function PeopleTable({ caption, users, busyId, since = 'Added', ...row }: TableProps) {
  return (
    // NOTE: fixed, so the columns of the lists under each other line up.
    <table className="w-full border-collapse sm:table-fixed">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th className={`${HEAD} sm:w-[42%]`}>Person</th>
          <th className={`${HEAD} sm:w-[16%]`}>Role</th>
          <th className={`${HEAD} max-sm:hidden`}>{since}</th>
          {row.onOpen && (
            <th className={`${HEAD} max-sm:hidden`}>
              <span className="sr-only">Actions</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {users.map((user) => (
          <Row key={user.id} user={user} busy={busyId === user.id} {...row} />
        ))}
      </tbody>
    </table>
  );
}

/** One list in its own panel, under its name, how many are in it and what they have in common. */
function Group({ about, ...table }: TableProps & { about: string }) {
  const id: string = useId();
  return (
    <section aria-labelledby={id} className="panel overflow-hidden">
      <div className="border-dim flex flex-wrap items-baseline gap-x-2.5 border-b-3 border-double px-3.5 py-3">
        <h2 id={id} className="text-subtitle font-semibold">
          {table.caption}{' '}
          <span className="text-muted font-mono text-caption font-normal tabular-nums">
            {table.users.length}
          </span>
        </h2>
        <p className="text-muted text-caption">{about}</p>
      </div>
      <PeopleTable {...table} />
    </section>
  );
}

/** Who someone without the permission can ask: the admins who can sign in. */
function whoToAsk(users: User[]): string {
  const admins: string[] = users
    .filter(({ role, status }) => role === 'admin' && status === 'active')
    .map(nameOf);
  if (!admins.length) return 'Only admins can change this.';

  const names: string = new Intl.ListFormat('en', { type: 'disjunction' }).format(admins);
  return `Only admins can change this. Ask ${names}.`;
}

/** Changing people from the list: what is in flight, and what to say when it is done. */
function useChanges(onDone: () => void, onShare: (user: User) => void) {
  const update = useUpdateUser();
  const change = (user: User, body: UpdateUser, said: (after: User) => string) =>
    update.mutate(
      { id: user.id, body },
      {
        onSuccess: (after) => {
          toast(said(after));
          onDone();
        },
      },
    );
  // NOTE: the promise, not mutate's callbacks: restoring a second person would drop the first's.
  const restore = async (user: User) => {
    try {
      onShare(await update.mutateAsync({ id: user.id, body: { status: 'active' } }));
      toast(`${nameOf(user)} is invited again.`);
    } catch (error) {
      toast(error instanceof Error ? accessRefusal(error, user) : 'It did not work.');
    }
  };

  return { update, change, restore };
}

export function Component() {
  const me = useMe();
  const canManage: boolean = useCan('users:manage');
  const { data: users, error, isPending, refetch } = useUsers();
  const [open, setOpen] = useState<Open>();
  const close = () => setOpen(undefined);
  const { update, change, restore } = useChanges(close, (user) =>
    // NOTE: the answer can come while another dialog is open, with text in it.
    setOpen((now) => now ?? { kind: 'share', user }),
  );
  const openDialog = (next: Open) => {
    update.reset();
    setOpen(next);
  };

  const heading = useRef<HTMLDivElement>(null);
  const hadDialog = useRef(false);
  useEffect(() => {
    // NOTE: a removed person's row takes its buttons along, so the focus goes to the page's heading.
    if (hadDialog.current && !open && document.activeElement === document.body)
      heading.current?.focus();
    hadDialog.current = !!open;
  }, [open]);

  if (!me) return null;
  const here: User[] = users?.filter(({ status }) => status === 'active') ?? [];
  const invited: User[] = users?.filter(isInvited) ?? [];
  const removed: User[] = users?.filter(isRemoved) ?? [];
  const busyId: string | undefined = update.isPending ? update.variables.id : undefined;
  const row = {
    me,
    onOpen: canManage ? openDialog : undefined,
    onRestore: (user: User) => void restore(user),
    busyId,
  };
  const about: User | undefined = open && 'user' in open ? open.user : undefined;
  const refusal: string | undefined =
    about && update.error ? accessRefusal(update.error, about) : undefined;

  return (
    <>
      <title>People · Grey Mother</title>
      <div ref={heading} tabIndex={-1} className="outline-none">
        <PageHeader
          title="Who has"
          accent="access."
          lede={
            canManage
              ? 'Invite people and choose what they can do.'
              : users
                ? whoToAsk(here)
                : 'Only admins can change this.'
          }
        >
          {canManage && (
            <button
              type="button"
              className="btn btn-pri"
              onClick={() => openDialog({ kind: 'invite' })}
            >
              <Icon name="plus" />
              Invite people
            </button>
          )}
        </PageHeader>
      </div>
      <div className="grid gap-4 px-6 pb-10 max-sm:px-3">
        {isPending ? (
          <p role="status" className="text-muted p-4 text-body">
            Loading people…
          </p>
        ) : !users ? (
          <div role="alert" className="panel grid justify-items-start gap-3 p-5 text-body">
            <p className="font-semibold">People could not load.</p>
            <p className="text-muted">{error?.message}</p>
            <button type="button" className="btn" onClick={() => void refetch()}>
              Try again
            </button>
          </div>
        ) : (
          <>
            <Group caption="Have access" about="They have signed in." users={here} {...row} />
            {invited.length > 0 && (
              <Group
                caption="Pending invites"
                about="They can sign in, but have not yet."
                since="Invited"
                users={invited}
                {...row}
              />
            )}
            {removed.length > 0 && (
              <details className="panel overflow-hidden">
                <summary className="text-muted hover:text-ink cursor-pointer px-3.5 py-3 text-body select-none">
                  Removed ({removed.length})
                </summary>
                <div className="border-line border-t">
                  <PeopleTable caption="Removed people" users={removed} {...row} />
                </div>
              </details>
            )}
          </>
        )}
      </div>
      {open?.kind === 'invite' && <InviteDialog onClose={close} />}
      {open?.kind === 'share' && (
        <Dialog title="Share the address" onClose={close} className="w-[min(480px,94vw)]">
          <div className="overflow-y-auto p-5">
            <InvitationCard emails={[open.user.email]} role={open.user.role} />
          </div>
        </Dialog>
      )}
      {open?.kind === 'role' && (
        <ChangeRoleDialog
          user={open.user}
          busy={update.isPending}
          refusal={refusal}
          onClose={close}
          onSave={(role) =>
            change(open.user, { role }, (after) => `${nameOf(after)} is now ${aRole(after.role)}.`)
          }
        />
      )}
      {open?.kind === 'remove' && (
        <ConfirmRemoveDialog
          user={open.user}
          busy={update.isPending}
          refusal={refusal}
          onClose={close}
          onConfirm={() =>
            change(open.user, { status: 'disabled' }, () =>
              isInvited(open.user)
                ? 'The invite was withdrawn.'
                : `${nameOf(open.user)} was removed.`,
            )
          }
        />
      )}
    </>
  );
}
