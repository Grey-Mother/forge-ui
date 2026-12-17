import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useInvitePeople, useUpdateUser } from '../api/queries';
import type { Role, User } from '../api/types';
import { nudge } from '../lib/nudge';
import {
  MAX_EMAIL,
  ROLE_NAME,
  isEmail,
  nameOf,
  readEmails,
  type InviteOutcome,
} from '../lib/people';
import { Dialog } from './Dialog';
import { Field, invalidIf, useProblems, type Invalid } from './Field';
import { InvitationCard } from './InvitationCard';
import { RolePicker } from './RolePicker';

interface Invite {
  emails: string[];
  role: Role;
}

/** What is wrong with the addresses, naming the first one that is. */
function emailProblem(emails: string[]): string | undefined {
  const bad: string | undefined = emails.find((email) => !isEmail(email));
  const long: string | undefined = emails.find((email) => email.length > MAX_EMAIL);
  if (!emails.length) return 'Enter a work email, like maya@example.com.';
  if (bad) return `Check this address: ${bad}`;
  if (long) return `This address is longer than ${MAX_EMAIL} characters: ${long}`;
  return undefined;
}

function problemsOf(emails: string[], role?: Role): Invalid | undefined {
  const wrong: string | undefined = emailProblem(emails);

  return invalidIf({
    ...(wrong && { emails: wrong }),
    ...(!role && { role: 'Choose a role.' }),
  });
}

/** Why forge did not do it, in a dialog's footer. Always there, so a screen reader hears it. */
const Refusal = ({ children }: { children?: string }) => (
  <p role="alert" className="text-bad mr-auto text-caption empty:hidden">
    {children}
  </p>
);

function InviteForm({
  pending,
  refusal,
  onInvite,
  onClose,
}: {
  pending: boolean;
  refusal?: string;
  onInvite: (invite: Invite) => void;
  onClose: () => void;
}) {
  const { problems, setProblems, onInput } = useProblems();
  const [role, setRole] = useState<Role>();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    const emails: string[] = readEmails(String(new FormData(e.currentTarget).get('emails')));
    const invalid: Invalid | undefined = problemsOf(emails, role);
    setProblems(invalid?.problems ?? {});
    if (invalid) nudge(e.currentTarget, invalid.problems);
    else if (role) onInvite({ emails, role });
  };

  return (
    <form onSubmit={submit} onInput={onInput} noValidate className="flex min-h-0 flex-col">
      <div className="grid gap-5 overflow-y-auto p-4">
        <Field
          name="emails"
          label={
            <span className="text-muted font-sans text-caption">Work emails, one per line</span>
          }
          problems={problems}
        >
          {(props) => (
            <textarea
              {...props}
              data-autofocus
              rows={3}
              required
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              className="field block field-sizing-content max-h-40 min-h-[4.75rem] w-full resize-none"
            />
          )}
        </Field>
        <RolePicker legend="What can they do?" value={role} onPick={setRole} problems={problems} />
      </div>
      <div className="border-line flex items-center gap-2 border-t px-4 py-3">
        {!refusal && (
          <p className="text-muted mr-auto text-caption">
            No email is sent. You share the address yourself.
          </p>
        )}
        <Refusal>{refusal}</Refusal>
        <button type="button" className="btn" onClick={onClose} disabled={pending}>
          Cancel
        </button>
        <button type="submit" className="btn btn-pri" aria-disabled={pending}>
          {pending ? 'Inviting…' : 'Invite'}
        </button>
      </div>
    </form>
  );
}

/** A removed person: back in as what they were, or as what this invite gives. */
function RestoreButtons({
  user,
  role,
  onRestored,
}: {
  user: User;
  role: Role;
  onRestored: (user: User) => void;
}) {
  const update = useUpdateUser();
  const roles: Role[] = user.role === role ? [role] : [user.role, role];
  return (
    <span className="flex flex-wrap gap-1.5">
      {roles.map((as) => (
        <button
          key={as}
          type="button"
          className="btn btn-sm"
          aria-disabled={update.isPending}
          onClick={() =>
            !update.isPending &&
            update.mutate(
              { id: user.id, body: { status: 'active', role: as } },
              { onSuccess: onRestored },
            )
          }
        >
          Restore as {ROLE_NAME[as]}
        </button>
      ))}
      {update.error && (
        <span role="alert" className="text-bad w-full text-caption">
          {update.error.message}
        </span>
      )}
    </span>
  );
}

/** Why someone was not invited, and what to do about it. */
function Other({
  outcome: { email, kind, user, message },
  role,
  busy,
  onRetry,
  onRestored,
}: {
  outcome: InviteOutcome;
  role: Role;
  busy: boolean;
  onRetry: () => void;
  onRestored: (user: User) => void;
}): ReactNode {
  if (kind === 'taken' && user?.status === 'disabled')
    return (
      <>
        <span>{nameOf(user)} was removed.</span>
        <RestoreButtons user={user} role={role} onRestored={onRestored} />
      </>
    );
  if (kind === 'taken' && user)
    return user.status === 'invited'
      ? `${email} is already invited as ${ROLE_NAME[user.role]}.`
      : `${nameOf(user)} already has access as ${ROLE_NAME[user.role]}.`;
  return (
    <>
      <span>
        {email} could not be invited. {message}
      </span>
      <button
        type="button"
        className="btn btn-sm"
        aria-disabled={busy}
        onClick={() => !busy && onRetry()}
      >
        Try again
      </button>
    </>
  );
}

const headingOf = (count: number): string =>
  count ? `${count} ${count === 1 ? 'person' : 'people'} invited` : 'Nobody new was invited';

function InviteResult({
  outcomes,
  role,
  busy,
  refusal,
  onRetry,
  onMore,
  onClose,
}: {
  outcomes: InviteOutcome[];
  role: Role;
  busy: boolean;
  refusal?: string;
  onRetry: (email: string) => void;
  onMore: () => void;
  onClose: () => void;
}) {
  const [restored, setRestored] = useState<Record<string, User>>({});
  const invited: string[] = outcomes.filter((o) => o.kind === 'invited').map((o) => o.email);
  const others: InviteOutcome[] = outcomes.filter((o) => o.kind !== 'invited');
  const heading = useRef<HTMLHeadingElement>(null);
  // NOTE: the form or the button that had the focus is gone, and this says how it went.
  useEffect(() => heading.current?.focus(), [outcomes, restored]);

  return (
    <>
      <div className="grid gap-5 overflow-y-auto p-5">
        <h3
          ref={heading}
          tabIndex={-1}
          className="text-title text-center font-semibold outline-none"
        >
          {headingOf(invited.length)}
        </h3>
        {invited.length > 0 && <InvitationCard emails={invited} role={role} />}
        {others.length > 0 && (
          <ul className="border-line grid border-t text-body">
            {others.map((outcome) => {
              const back: User | undefined = restored[outcome.email];
              return (
                <li
                  key={outcome.email}
                  className="border-line flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b py-2.5 [overflow-wrap:anywhere]"
                >
                  {back ? (
                    `${nameOf(back)} is invited again as ${ROLE_NAME[back.role]}.`
                  ) : (
                    <Other
                      outcome={outcome}
                      role={role}
                      busy={busy}
                      onRetry={() => onRetry(outcome.email)}
                      onRestored={(user) =>
                        setRestored((all) => ({ ...all, [outcome.email]: user }))
                      }
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="border-line flex items-center justify-end gap-2 border-t px-4 py-3">
        <Refusal>{refusal}</Refusal>
        <button type="button" className="btn" onClick={onMore} disabled={busy}>
          Invite more
        </button>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>
          Done
        </button>
      </div>
    </>
  );
}

/** Inviting people, then handing out the address: forge sends no email. */
export function InviteDialog({ onClose }: { onClose: () => void }) {
  const invite = useInvitePeople();
  const [result, setResult] = useState<{ outcomes: InviteOutcome[]; role: Role }>();
  const send = ({ emails, role }: Invite) =>
    invite.mutate(
      { emails, role },
      {
        onSuccess: (fresh) =>
          setResult((was) => ({
            role,
            // NOTE: trying one address again leaves how the others went.
            outcomes: was
              ? was.outcomes.map((o) => fresh.find((f) => f.email === o.email) ?? o)
              : fresh,
          })),
      },
    );

  return (
    <Dialog
      title="Invite people"
      onClose={onClose}
      busy={invite.isPending}
      className="w-[min(560px,94vw)]"
    >
      {result ? (
        <InviteResult
          {...result}
          busy={invite.isPending}
          onRetry={(email) => send({ emails: [email], role: result.role })}
          refusal={invite.error?.message}
          onMore={() => {
            invite.reset();
            setResult(undefined);
          }}
          onClose={onClose}
        />
      ) : (
        <InviteForm
          pending={invite.isPending}
          refusal={invite.error?.message}
          onInvite={send}
          onClose={onClose}
        />
      )}
    </Dialog>
  );
}
