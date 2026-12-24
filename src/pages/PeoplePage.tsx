import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useCan, useMe, useNameOf, useUpdateUser, useUsers } from '../api/queries';
import type { Me, UpdateUser, User } from '../api/types';
import { ConfirmRemoveDialog } from '../components/ConfirmRemoveDialog';
import { ChangeRoleDialog } from '../components/ChangeRoleDialog';
import { Dialog } from '../components/Dialog';
import { RoleMark } from '../components/Engraving';
import { InvitationCard } from '../components/InvitationCard';
import { InviteDialog } from '../components/InviteDialog';
import { PersonPlan } from '../components/PersonPlan';
import { Avatar, Icon, PageHeader } from '../components/ui';
import { cx, day } from '../lib/format';
import {
  NO_REASON,
  ROLE_NAME,
  aRole,
  accessRefusal,
  fullNameOf,
  isActive,
  isAdmin,
  isInvited,
  isRemoved,
  nameOf,
} from '../lib/people';
import { hasOpenDialog } from '../lib/shortcut';
import { toast } from '../lib/toast';

/** The dialog that is open, and the person it is about. */
type Open =
  | { kind: 'invite' }
  | { kind: 'role' | 'remove'; user: User }
  | { kind: 'share'; user: User; restored?: boolean };

const invitedAgain = (user: User): string => `${fullNameOf(user)} is invited again`;

function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="border-dim text-muted rounded-full border px-1.5 font-mono text-micro leading-4">
      {children}
    </span>
  );
}

function Person({
  user,
  me,
  added,
  children,
}: {
  user: User;
  me: Me;
  added: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 max-sm:items-start">
      <Avatar name={user.email} label={nameOf(user)} size={30} pending={isInvited(user)} />
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-subtitle font-semibold [overflow-wrap:anywhere]">
          {nameOf(user)}
          {user.id === me.id && <Badge>You</Badge>}
        </p>
        {nameOf(user) !== user.email && (
          <p className="text-muted text-caption font-normal [overflow-wrap:anywhere]">
            {user.email}
          </p>
        )}
        <p className="text-muted mt-0.5 text-caption font-normal sm:hidden">{added}</p>
        {children}
      </div>
    </div>
  );
}

function InvitedBy({ email }: { email: string }) {
  const name: string = useNameOf()(email);
  return (
    <span title={email} className="[overflow-wrap:anywhere]">
      by {name}
    </span>
  );
}

const Added = ({ user }: { user: User }) => (
  <>
    <time dateTime={user.created} className="block whitespace-nowrap tabular-nums">
      {day(user.created)}
    </time>
    {user.invited_by && <InvitedBy email={user.invited_by} />}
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
  onPlanRemoved: () => void;
  busy: boolean;
}

const QUIET = 'text-muted hover:bg-panel2 h-7 rounded-md px-2 text-caption transition-colors';

type RowActionsProps = Pick<RowProps, 'user' | 'onOpen' | 'onRestore' | 'busy'>;

function RowActions({ user, onOpen, onRestore, busy }: RowActionsProps) {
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

function Row({ user, me, onOpen, onRestore, onPlanRemoved, busy }: RowProps) {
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
        <Person user={user} me={me} added={<Added user={user} />}>
          {user.ai_credentials?.map((plan) => (
            <PersonPlan key={plan.provider} user={user} plan={plan} onRemoved={onPlanRemoved} />
          ))}
        </Person>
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

const ONLY_ADMINS: string = 'Only admins can change this.';

/** Who someone without the permission can ask: the admins who can sign in. */
function whoToAsk(users: User[]): string {
  const admins: string[] = users.filter((user) => isActive(user) && isAdmin(user)).map(nameOf);
  if (!admins.length) return ONLY_ADMINS;
  const names: string = new Intl.ListFormat('en', { type: 'disjunction' }).format(admins);
  const ask: string = `${ONLY_ADMINS} Ask ${names}.`;

  return ask;
}

function ledeFor(canManage: boolean, users?: User[]): string {
  if (canManage) return 'Invite people and choose what they can do.';
  if (!users) return ONLY_ADMINS;
  const lede: string = whoToAsk(users);

  return lede;
}

/**
 * Changing people from the list. A refused change shows in its dialog, as `update.error`; a refused
 * restore has no dialog, so it shows in a toast.
 */
function useChanges(onDone: () => void, onRestored: (user: User) => void) {
  const update = useUpdateUser();
  const change = async (user: User, body: UpdateUser, said: (after: User) => string) => {
    try {
      const after: User = await update.mutateAsync({ id: user.id, body });
      const done: string = said(after);
      toast(done);
      onDone();
    } catch {
      // NOTE: the dialog stays open, and says why.
    }
  };

  const restore = async (user: User) => {
    try {
      const restored: User = await update.mutateAsync({ id: user.id, body: { status: 'active' } });
      onRestored(restored);
    } catch (error) {
      const reason: string = error instanceof Error ? accessRefusal(error, user) : NO_REASON;
      toast(reason);
    }
  };

  return { update, change, restore };
}

/** Takes the focus to the page's heading when what had it before a dialog is gone. */
function useFocusAfterDialog(open: boolean) {
  const heading = useRef<HTMLDivElement>(null);
  const hadDialog = useRef(false);
  useEffect(() => {
    // NOTE: a removed person's row takes its buttons along.
    if (hadDialog.current && !open && document.activeElement === document.body)
      heading.current?.focus();

    hadDialog.current = open;
  }, [open]);

  return heading;
}

/** Everyone in their lists: who has access, who is only invited and who was removed. */
function PeopleLists(row: Omit<TableProps, 'caption' | 'users'>) {
  const { data: users, error, isPending, refetch } = useUsers();
  if (isPending)
    return (
      <p role="status" className="text-muted p-4 text-body">
        Loading people…
      </p>
    );

  if (!users)
    return (
      <div role="alert" className="panel grid justify-items-start gap-3 p-5 text-body">
        <p className="font-semibold">People could not load.</p>
        <p className="text-muted">{error.message}</p>
        <button type="button" className="btn" onClick={() => void refetch()}>
          Try again
        </button>
      </div>
    );

  const invited: User[] = users.filter(isInvited);
  const removed: User[] = users.filter(isRemoved);

  return (
    <>
      <Group
        caption="Have access"
        about="They have signed in."
        users={users.filter(isActive)}
        {...row}
      />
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
  );
}

/** The address to hand to someone invited. After a restore, the title says that it worked. */
function ShareDialog({
  user,
  restored = false,
  onClose,
}: {
  user: User;
  restored?: boolean;
  onClose: () => void;
}) {
  const title: string = restored ? invitedAgain(user) : 'Share the address';
  return (
    <Dialog title={title} asks={restored} onClose={onClose} className="w-[min(480px,94vw)]">
      <div className="overflow-y-auto p-5">
        <InvitationCard emails={[user.email]} role={user.role} />
      </div>
    </Dialog>
  );
}

function PeopleDialogs({
  open,
  update,
  change,
  onClose,
}: Pick<ReturnType<typeof useChanges>, 'update' | 'change'> & {
  open: Open;
  onClose: () => void;
}) {
  const refusalFor = (user: User): string | undefined =>
    update.error ? accessRefusal(update.error, user) : undefined;

  switch (open.kind) {
    case 'invite':
      return <InviteDialog onClose={onClose} />;
    case 'share':
      return <ShareDialog user={open.user} restored={open.restored} onClose={onClose} />;
    case 'role':
      return (
        <ChangeRoleDialog
          user={open.user}
          busy={update.isPending}
          refusal={refusalFor(open.user)}
          onClose={onClose}
          onSave={(role) =>
            void change(
              open.user,
              { role },
              (after) => `${fullNameOf(after)} is now ${aRole(after.role)}.`,
            )
          }
        />
      );
    case 'remove':
      return (
        <ConfirmRemoveDialog
          user={open.user}
          busy={update.isPending}
          refusal={refusalFor(open.user)}
          onClose={onClose}
          onConfirm={() =>
            void change(open.user, { status: 'disabled' }, () =>
              isInvited(open.user)
                ? 'The invite was withdrawn.'
                : `${fullNameOf(open.user)} was removed.`,
            )
          }
        />
      );
    default: {
      const unknown: never = open;

      return unknown;
    }
  }
}

export function Component() {
  const me = useMe();
  const canManage: boolean = useCan('users:manage');
  const { data: users } = useUsers();
  const [open, setOpen] = useState<Open>();
  const heading = useFocusAfterDialog(!!open);
  const close = () => setOpen(undefined);
  const { update, change, restore } = useChanges(close, (user) => {
    // NOTE: the answer can come while another dialog is open, with text in it.
    if (hasOpenDialog()) toast(`${invitedAgain(user)}.`);
    else setOpen({ kind: 'share', user, restored: true });
  });

  const openDialog = (next: Open) => {
    update.reset();
    setOpen(next);
  };

  if (!me) return null;
  const busyId: string | undefined = update.isPending ? update.variables.id : undefined;

  return (
    <>
      <title>People · Grey Mother</title>
      <div ref={heading} tabIndex={-1} className="outline-none">
        <PageHeader title="Who has" accent="access." lede={ledeFor(canManage, users)}>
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
        <PeopleLists
          me={me}
          onOpen={canManage ? openDialog : undefined}
          onRestore={(user) => void restore(user)}
          onPlanRemoved={() => heading.current?.focus()}
          busyId={busyId}
        />
      </div>
      {open && <PeopleDialogs open={open} update={update} change={change} onClose={close} />}
    </>
  );
}
