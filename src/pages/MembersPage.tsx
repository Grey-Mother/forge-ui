import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link } from 'react-router';
import { useCan, useInviteUser, useMe, useUpdateUser, useUsers } from '../api/queries';
import { ROLES, type Me, type Role, type UpdateUser, type User } from '../api/types';
import { PersonPlan } from '../components/PersonPlan';
import { Avatar, Icon } from '../components/ui';
import { useDismiss } from '../lib/dismiss';
import { cx } from '../lib/format';
import { useNickname } from '../lib/nickname';
import * as People from '../lib/people';
import { useShortcut } from '../lib/shortcut';
import { toast } from '../lib/toast';

/** How many people show first, and how many more "Show more" brings. */
const PAGE: number = 8;
const H1 = 'text-[26px] leading-[1.15] font-semibold tracking-[-0.025em] outline-none';
const ROW = 'border-line flex min-h-17 items-center gap-3.5 border-t py-2.5 first:border-t-0';
const QUIET =
  'text-muted hover:bg-panel2 h-7.5 shrink-0 rounded-md px-2.25 text-[12.5px] font-medium transition-colors disabled:opacity-40';
const SHOWS_ON_ROW =
  'max-sm:hidden pointer-fine:opacity-0 group-focus-within:opacity-100 group-hover:opacity-100';

const messageFor = (email: string): string =>
  `You’re invited to Forge. Sign in with Google as ${email}: ${window.location.origin}`;

async function copies(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);

    return true;
  } catch {
    return false;
  }
}

const say = (text: string) => toast(text, { stays: true });

/** What takes a change back. Its words, where it does not put everything back as it was. */
interface WayBack {
  body: UpdateUser;
  label?: string;
  said?: string;
}

/** Changing people from the list: at once, with a way back in the toast. */
function useChanges(onChanged: () => void) {
  const update = useUpdateUser();
  const change = async (user: User, body: UpdateUser, said: string, back?: WayBack) => {
    try {
      await update.mutateAsync({ id: user.id, body });
      const undo = () => back && void change(user, back.body, back.said ?? 'It is back as it was.');
      toast(said, back && { action: { label: back.label ?? 'Undo', run: undo } });
      onChanged();
    } catch (error) {
      say(error instanceof Error ? People.accessRefusal(error, user) : People.NO_REASON);
    }
  };

  return { change, busyId: update.isPending ? update.variables.id : undefined };
}

// ---- inviting ----

/** What to say of an address before forge hears of it. */
function problemOf(email: string, known?: User): string | undefined {
  if (!email) return 'Enter an email address first.';
  if (!People.isEmail(email)) return 'That doesn’t look like an email address.';
  if (email.length > People.MAX_EMAIL)
    return `Forge takes up to ${People.MAX_EMAIL} characters in an address.`;
  if (known && People.isInvited(known)) return 'Already invited.';
  if (known && People.isActive(known)) return `${People.nameOf(known)} is already on the team.`;

  return undefined;
}

function InviteBox({
  users,
  mail,
  setMail,
  onClose,
}: {
  users: User[];
  mail: string;
  setMail: (mail: string) => void;
  onClose: () => void;
}) {
  const invite = useInviteUser();
  const restore = useUpdateUser();
  const box = useRef<HTMLFormElement>(null);
  const [role, setRole] = useState<Role>('member');
  const [said, setSaid] = useState<{ text: string; bad?: boolean }>();
  /** Someone invited whose message the browser did not copy: only that is tried again. */
  const [uncopied, setUncopied] = useState<string>();
  const email: string = mail.trim().toLowerCase();
  const known: User | undefined = users.find((user) => user.email.toLowerCase() === email);
  const ready: boolean = !problemOf(email, known) || uncopied === email;
  const busy: boolean = invite.isPending || restore.isPending;

  useEffect(() => {
    // NOTE: a press beside it closes it and keeps the address, for the next time it opens.
    const onDown = ({ target }: PointerEvent) => {
      const outside: boolean = target instanceof Element && !box.current?.contains(target);
      // NOTE: forge's answer shows here, so it stays until that is in.
      if (busy) return;
      if (outside && !(target as Element).closest('[data-invite]')) onClose();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [onClose, busy]);

  const copy = async () => {
    const copied: boolean = await copies(messageFor(email));
    setUncopied(copied ? undefined : email);
    if (!copied)
      return setSaid({
        text: `${email} is invited, but the message could not be copied. Send them this: ${messageFor(email)}`,
        bad: true,
      });
    setMail('');
    setSaid({ text: `Message copied. Paste it to ${email}.` });
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (uncopied === email) return copy();
    const problem: string | undefined = problemOf(email, known);
    if (problem) return setSaid({ text: problem, bad: true });
    try {
      // NOTE: forge keeps someone who was removed, and refuses to invite their address anew.
      if (known) await restore.mutateAsync({ id: known.id, body: { status: 'active', role } });
      else await invite.mutateAsync({ email, role });
      await copy();
    } catch (error) {
      setSaid({ text: error instanceof Error ? error.message : People.NO_REASON, bad: true });
    }
  };

  return (
    // NOTE: Escape from any of its fields closes it.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <form
      ref={box}
      onSubmit={(e) => void submit(e)}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        if (busy) return;
        setMail('');
        onClose();
      }}
      noValidate
      aria-label="Invite someone"
      className="animate-pop"
    >
      <div className="orbit-card orbit-card-new mt-3 mb-1.5 !rounded-[10px]">
        <div className="relative flex flex-wrap items-center gap-2.5 rounded-[8.5px] bg-(--tk-card) py-3 pr-3 pl-3.5">
          <span aria-hidden="true" className="orbit-blob size-4 shrink-0" />
          <input
            // The box opens by a button or a key for this field alone.
            autoFocus
            type="email"
            value={mail}
            readOnly={busy}
            onChange={(e) => {
              setMail(e.target.value);
              setSaid(undefined);
            }}
            placeholder="Email address"
            aria-label="Email address"
            aria-invalid={said?.bad}
            aria-describedby="invite-tip"
            autoComplete="off"
            className="placeholder:text-soft min-w-0 flex-[1_1_180px] bg-transparent text-[15px] outline-none"
          />
          <span
            role="group"
            aria-label="Role"
            className="bg-panel2 inline-flex rounded-[7px] p-[3px]"
          >
            {ROLES.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={role === r}
                title={People.ROLE_DOES[r]}
                onClick={() => {
                  setRole(r);
                  setSaid(undefined);
                }}
                className={cx(
                  'h-6.5 rounded-[5px] px-2.5 text-[12.5px] font-medium transition-colors',
                  role === r ? 'bg-bg text-ink shadow-card' : 'text-muted hover:text-ink',
                )}
              >
                {People.ROLE_NAME[r]}
              </button>
            ))}
          </span>
          <button
            type="submit"
            aria-disabled={busy}
            className={cx('tk-btn tk-pri !h-8', (!ready || busy) && 'opacity-40')}
          >
            {busy ? 'Inviting…' : uncopied === email ? 'Try again' : 'Copy message'}
          </button>
        </div>
      </div>
      <div className="flex min-h-6 items-center gap-3 px-0.5 pb-1 text-[12.5px]">
        <span
          id="invite-tip"
          aria-live="polite"
          className={cx(
            'min-w-0 flex-1 [overflow-wrap:anywhere]',
            said?.bad ? 'text-bad' : 'text-muted',
          )}
        >
          {said?.text ?? People.ROLE_DOES[role]}
        </span>
        <span className="text-muted shrink-0 max-sm:hidden">
          <kbd className="bg-panel2 rounded-[5px] px-1.5 py-0.5 font-sans text-micro font-medium">
            Esc
          </kbd>{' '}
          to close
        </span>
      </div>
    </form>
  );
}

// ---- a person ----

function OwnName({ me }: { me: Me }) {
  const { field } = useNickname(me, say);
  return (
    <input
      {...field}
      aria-label="Your name"
      title="Click to change your name"
      className="hover:bg-panel2 focus:bg-panel2 -ml-[7px] block max-w-full rounded-md bg-transparent px-[7px] text-[15px] leading-[1.4] font-medium outline-none [field-sizing:content]"
    />
  );
}

/** The person's role, and the menu that changes it. */
function RoleMenu({
  user,
  up,
  busy,
  onPick,
  children,
}: {
  user: User;
  /** Opens above the button: near the end of the list there is no room under it. */
  up: boolean;
  busy: boolean;
  onPick: (role: Role) => void;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [close] = useState(() => () => setOpen(false));
  const box = useDismiss(open, close);
  useEffect(() => {
    if (open) box.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus();
  }, [open, box]);
  const onArrow = (e: KeyboardEvent<HTMLDivElement>) => {
    const by: number | undefined = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const items: HTMLElement[] = [
      ...e.currentTarget.querySelectorAll<HTMLElement>('[role=menuitemradio]'),
    ];
    const at: number = items.findIndex((item) => item === document.activeElement);
    items[(at + by + items.length) % items.length]?.focus();
  };
  const role: string = People.ROLE_NAME[user.role];
  return (
    <div ref={box} className="relative -mr-2.25 w-23 shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Role of ${People.nameOf(user)}: ${role}`}
        disabled={busy}
        onClick={() => setOpen(!open)}
        className="hover:bg-panel2 aria-expanded:bg-panel2 flex h-7.5 w-full items-center justify-between gap-1.5 rounded-md px-2.25 text-[12.5px] font-medium transition-colors disabled:opacity-40"
      >
        {role}
        <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true" className="text-muted">
          <path
            d="M3.5 6 8 10.5 12.5 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open && (
        <div
          role="menu"
          tabIndex={-1}
          aria-label={`Role of ${People.nameOf(user)}`}
          onKeyDown={onArrow}
          className={cx(
            'tk-pop animate-pop absolute right-0 z-10 w-70 rounded-[10px] p-[5px]',
            up ? 'bottom-full mb-1' : 'top-full mt-1',
          )}
        >
          {ROLES.map((r) => (
            <button
              key={r}
              type="button"
              role="menuitemradio"
              aria-checked={r === user.role}
              onClick={() => {
                box.current?.querySelector<HTMLElement>('[aria-expanded]')?.focus();
                close();
                if (r !== user.role) onPick(r);
              }}
              className="hover:bg-panel2 focus:bg-panel2 flex w-full gap-2.5 rounded-[7px] px-2.5 py-2.25 text-left"
            >
              <Icon
                name="check"
                size={13}
                className={cx('mt-[3px] shrink-0', r !== user.role && 'opacity-0')}
              />
              <span>
                <span className="block text-body font-medium">{People.ROLE_NAME[r]}</span>
                <span className="text-muted mt-px block text-[12.5px]">{People.ROLE_DOES[r]}</span>
              </span>
            </button>
          ))}
          {children(close)}
        </div>
      )}
    </div>
  );
}

function Person({
  user,
  me,
  up,
  busy,
  change,
  onPlanRemoved,
}: {
  user: User;
  me: Me;
  up: boolean;
  busy: boolean;
  onPlanRemoved: () => void;
  change: ReturnType<typeof useChanges>['change'];
}) {
  const name: string = People.nameOf(user);
  const isMe: boolean = user.id === me.id;
  const invited: boolean = People.isInvited(user);
  const leave: string = invited ? 'Cancel invite' : 'Remove';
  // NOTE: forge signs who is removed out and drops their tokens, AI plan and name at once, and nothing
  // brings those back: so it takes a second press, and what follows is not called an undo.
  const [sure, setSure] = useState(false);
  const remove = () => {
    if (invited)
      return void change(user, { status: 'disabled' }, `Invite to ${user.email} cancelled.`, {
        body: { status: 'active' },
      });
    if (!sure) return setSure(true);
    void change(user, { status: 'disabled' }, `${name} is removed and signed out.`, {
      body: { status: 'active' },
      label: 'Let back in',
      said: `${user.email} can sign in again. Their tokens, AI plan and name are gone.`,
    });
  };
  const copyAgain = async () => {
    if (await copies(messageFor(user.email))) toast(`Message copied. Paste it to ${user.email}.`);
    else say(`The message could not be copied. Send them this: ${messageFor(user.email)}`);
  };

  return (
    <li aria-label={name} className={cx(ROW, 'group')}>
      <Avatar name={user.email} label={name} size={40} initials={!invited} pending={invited} />
      <div className="flex min-w-0 flex-1 items-center gap-6 max-sm:block">
        <div className="min-w-0 sm:flex-[0_0_240px]">
          {isMe ? (
            <OwnName key={me.nickname} me={me} />
          ) : (
            <p className="truncate text-[15px] leading-[1.4] font-medium">
              {invited ? user.email : name}
            </p>
          )}
          {user.ai_credentials?.map((plan) => (
            <PersonPlan key={plan.provider} user={user} plan={plan} onRemoved={onPlanRemoved} />
          ))}
        </div>
        <p title={user.email} className="text-muted min-w-0 flex-1 truncate text-body">
          {invited ? 'Invited, not signed in yet' : name !== user.email && user.email}
        </p>
      </div>
      {isMe ? (
        <span title="You can’t change your own access." className="text-muted w-23 text-[12.5px]">
          {People.ROLE_NAME[user.role]}
        </span>
      ) : (
        <>
          {invited && (
            <button
              type="button"
              aria-label={`Copy the message to ${name} again`}
              onClick={() => void copyAgain()}
              className={cx(QUIET, SHOWS_ON_ROW)}
            >
              Copy again
            </button>
          )}
          <button
            type="button"
            aria-label={sure ? `Really remove ${name}?` : `${leave}: ${name}`}
            title={sure ? 'Signs them out and deletes their tokens, AI plan and name' : undefined}
            disabled={busy}
            onClick={remove}
            onBlur={() => setSure(false)}
            className={cx(QUIET, SHOWS_ON_ROW, sure ? 'text-bad' : 'hover:text-bad')}
          >
            {invited ? 'Cancel' : sure ? 'Really remove?' : 'Remove'}
          </button>
          <RoleMenu
            user={user}
            up={up}
            busy={busy}
            onPick={(role) =>
              void change(user, { role }, `${name} is now ${People.aRole(role)}.`, {
                body: { role: user.role },
              })
            }
          >
            {(close) => (
              // NOTE: on a phone the row has no room for these.
              <div className="sm:hidden">
                {invited && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      close();
                      void copyAgain();
                    }}
                    className="hover:bg-panel2 w-full rounded-[7px] py-2.25 pr-2.5 pl-8.25 text-left text-body font-medium"
                  >
                    Copy message again
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (invited || sure) close();
                    remove();
                  }}
                  onBlur={() => setSure(false)}
                  className="text-bad hover:bg-panel2 w-full rounded-[7px] py-2.25 pr-2.5 pl-8.25 text-left text-body font-medium"
                >
                  {sure ? 'Really remove?' : leave}
                </button>
              </div>
            )}
          </RoleMenu>
        </>
      )}
    </li>
  );
}

const Skeleton = () => (
  <div role="status" aria-label="Loading members">
    {[132, 96, 118, 84, 124].map((width) => (
      <div key={width} className={ROW}>
        <span className="orbit-sk size-10 rounded-full" />
        <span className="orbit-sk h-3 rounded" style={{ width }} />
      </div>
    ))}
  </div>
);

/** People who were removed, kept out of the way, with the way back in. */
function Removed({
  users,
  busyId,
  change,
}: {
  users: User[];
  busyId?: string;
  change: ReturnType<typeof useChanges>['change'];
}) {
  if (!users.length) return null;
  return (
    <details className="border-line mt-6 border-t pt-3">
      <summary className="text-muted hover:text-ink w-fit cursor-pointer text-body font-medium select-none">
        Removed ({users.length})
      </summary>
      <ul className="mt-2">
        {users.map((user) => (
          <li key={user.id} className={ROW}>
            <Avatar name={user.email} label={People.nameOf(user)} size={40} pending />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-medium">{People.nameOf(user)}</p>
              <p className="text-muted truncate text-body">{user.email}</p>
            </div>
            <button
              type="button"
              className={QUIET}
              disabled={busyId === user.id}
              aria-label={`Restore ${People.nameOf(user)} as ${People.ROLE_NAME[user.role]}`}
              onClick={() =>
                void change(
                  user,
                  { status: 'active' },
                  `${People.nameOf(user)} can sign in again as ${People.aRole(user.role)}.`,
                  { body: { status: 'disabled' } },
                )
              }
            >
              Restore as {People.ROLE_NAME[user.role]}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

function ForAdmins() {
  return (
    <div className="grid min-h-[70vh] place-content-center justify-items-center gap-2 px-6 text-center">
      <h1 className={H1}>Members is for admins</h1>
      <p className="text-muted text-subtitle text-balance">
        Ask an admin if you need someone added.
      </p>
      <Link to="/tickets" className="tk-btn tk-pri mt-3.5">
        Back to the board
      </Link>
    </div>
  );
}

function Members({ me }: { me: Me }) {
  const { data: users = [], error, isPending, refetch } = useUsers();
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [inviting, setInviting] = useState(false);
  const [closeInvite] = useState(() => () => setInviting(false));
  const [mail, setMail] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { change, busyId } = useChanges(() => {
    // NOTE: a removed person's row takes the button that had the focus along.
    setTimeout(() => document.activeElement === document.body && heading.current?.focus());
  });
  useShortcut('/', () => search.current?.focus());
  useShortcut('i', () => setInviting(true));

  const needle: string = q.trim().toLowerCase();
  const found: User[] = users.filter(
    (user) => !needle || `${user.email} ${People.nameOf(user)}`.toLowerCase().includes(needle),
  );
  // You first, then who has yet to come, so a new invite is not under "Show more".
  const place = (user: User): number => (user.id === me.id ? 0 : People.isInvited(user) ? 1 : 2);
  const here: User[] = found
    .filter((user) => !People.isRemoved(user))
    .sort((a, b) => place(a) - place(b));
  const removed: User[] = found.filter(People.isRemoved);
  const shown: User[] = here.slice(0, limit);
  const active: number = users.filter(People.isActive).length;
  const count: string = needle
    ? `${here.filter(People.isActive).length} of ${active}`
    : `${active}`;

  return (
    <div className="px-7 pt-5.5 pb-10 max-sm:px-4 max-sm:pt-4">
      <header className="bg-bg sticky top-0 z-10 -my-2.5 flex min-h-8.5 flex-wrap items-center gap-2 py-2.5">
        <h1 ref={heading} tabIndex={-1} className={H1}>
          Members
        </h1>
        <span className="text-muted flex-1 font-mono text-caption">{!isPending && count}</span>
        <label className="bg-panel2 text-muted flex h-8.5 w-55 items-center gap-2 rounded-[7px] px-2.5 max-sm:order-last max-sm:w-full">
          <Icon name="search" size={13} />
          <input
            ref={search}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setLimit(PAGE);
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              setQ('');
              e.currentTarget.blur();
            }}
            placeholder="Filter by name or email"
            aria-label="Filter people by name or email"
            aria-keyshortcuts="/"
            autoComplete="off"
            spellCheck={false}
            className="text-ink placeholder:text-soft min-w-0 flex-1 bg-transparent text-body outline-none"
          />
          <kbd className="bg-bg rounded-[5px] px-1.5 py-0.5 font-sans text-micro font-medium max-sm:hidden">
            /
          </kbd>
        </label>
        <button
          type="button"
          data-invite
          aria-expanded={inviting}
          aria-keyshortcuts="I"
          onClick={() => setInviting(!inviting)}
          className={cx('tk-btn', inviting ? 'bg-panel2' : 'tk-pri')}
        >
          <Icon
            name="plus"
            size={12}
            className={cx('transition-transform duration-240', inviting && 'rotate-45')}
          />
          {inviting ? 'Close' : 'Invite'}
          {!inviting && <kbd className="tk-kbd font-sans max-sm:hidden">I</kbd>}
        </button>
      </header>
      {inviting && <InviteBox users={users} mail={mail} setMail={setMail} onClose={closeInvite} />}
      <div className="mt-4">
        {isPending && <Skeleton />}
        {error && !users.length && (
          <div role="alert" className="grid justify-items-start gap-3 py-6">
            <p className="text-[15px] font-medium">Members could not load.</p>
            <p className="text-muted text-body">{error.message}</p>
            <button type="button" className="tk-btn tk-pri" onClick={() => void refetch()}>
              Try again
            </button>
          </div>
        )}
        <ul aria-label="Members">
          {shown.map((user, i) => (
            <Person
              key={user.id}
              user={user}
              me={me}
              up={i > 3 && i >= shown.length - 3}
              busy={busyId === user.id}
              change={change}
              onPlanRemoved={() => heading.current?.focus()}
            />
          ))}
        </ul>
        {needle && !here.length && !removed.length && (
          <div className="grid justify-items-start gap-3 py-6">
            <p role="status" className="text-[15px] font-medium">
              Nobody matches.
            </p>
            <button type="button" className="tk-btn tk-pri !h-8" onClick={() => setQ('')}>
              Show everyone
            </button>
          </div>
        )}
        {here.length > limit && (
          <button
            type="button"
            onClick={() => setLimit(limit + PAGE)}
            className="text-muted hover:bg-panel2 mt-1.5 flex h-9.5 w-full items-center gap-3.5 rounded-lg text-left text-body font-medium transition-colors"
          >
            <span className="grid w-10 place-items-center">
              <Icon name="arrow" className="rotate-135" />
            </span>
            Show more
          </button>
        )}
        <Removed users={removed} busyId={busyId} change={change} />
      </div>
    </div>
  );
}

export function Component() {
  const me = useMe();
  const canManage: boolean = useCan('users:manage');
  if (!me) return null;
  return (
    <>
      <title>Members · Grey Mother</title>
      {canManage ? <Members me={me} /> : <ForAdmins />}
    </>
  );
}
