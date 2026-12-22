import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useInvitePeople, useUpdateUser } from '../api/queries';
import type { Role, User } from '../api/types';
import { nudge } from '../lib/nudge';
import * as People from '../lib/people';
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
  const bad: string | undefined = emails.find((email) => !People.isEmail(email));
  const long: string | undefined = emails.find((email) => email.length > People.MAX_EMAIL);
  const check: string | undefined = bad && `Check this address: ${bad}`;
  const shorten: string | undefined =
    long && `This address is longer than ${People.MAX_EMAIL} characters: ${long}`;

  const problem: string | undefined = emails.length
    ? (check ?? shorten)
    : 'Enter a work email, like maya@example.com.';

  return problem;
}

function problemsOf(emails: string[], role?: Role): Invalid | undefined {
  const wrong: string | undefined = emailProblem(emails);
  const invalid: Invalid | undefined = invalidIf({
    ...(wrong && { emails: wrong }),
    ...(!role && { role: 'Choose a role.' }),
  });

  return invalid;
}

/** Why forge did not do it, in a dialog's footer. Always there, so a screen reader hears it. */
const Refusal = ({ children }: { children?: string }) => (
  <p role="alert" className="text-bad mr-auto text-caption empty:hidden">
    {children}
  </p>
);

function InviteForm({
  emails: start,
  pending,
  refusal,
  onInvite,
  onClose,
}: {
  /** The addresses it starts with. */
  emails?: string[];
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
    const pasted: string = String(new FormData(e.currentTarget).get('emails'));
    const emails: string[] = People.readEmails(pasted);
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
              // NOTE: back from the result the dialog is already open, so it does not focus this.
              autoFocus={!!start}
              defaultValue={start?.join('\n')}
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
          Restore as {People.ROLE_NAME[as]}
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

/** An address that can be sent again as it is: what came of it, and the button. */
function TryAgain({ said, busy, onRetry }: { said: string; busy: boolean; onRetry: () => void }) {
  return (
    <>
      <span>{said}</span>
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

/** Why someone was not invited, and what to do about it. */
function NotInvited({
  outcome,
  role,
  onRestored,
  ...again
}: {
  outcome: People.InviteOutcome;
  role: Role;
  busy: boolean;
  onRetry: () => void;
  onRestored: (user: User) => void;
}): ReactNode {
  const { email, user, message } = outcome;
  const refused: string = `${email} could not be invited. ${message}`;
  if (People.isUnsure(outcome)) return <TryAgain said={`${email}: ${message}`} {...again} />;
  if (!People.isTaken(outcome)) return <TryAgain said={refused} {...again} />;
  // NOTE: forge has the address, but who it is could not be read; trying again looks once more.
  if (!user) return <TryAgain said={refused} {...again} />;
  if (People.isRemoved(user))
    return (
      <>
        <span>{People.fullNameOf(user)} was removed.</span>
        <RestoreButtons user={user} role={role} onRestored={onRestored} />
      </>
    );

  const roleName: string = People.ROLE_NAME[user.role];
  const said: string = People.isInvited(user)
    ? `${email} is already invited as ${roleName}.`
    : `${People.fullNameOf(user)} already has access as ${roleName}.`;

  return said;
}

const people = (count: number): string => (count === 1 ? 'person' : 'people');

function headingOf(outcomes: People.InviteOutcome[]): string {
  const count: number = outcomes.filter(People.wasInvited).length;
  const some: string = `${count} ${people(count)} invited`;
  const none: string = outcomes.some(People.isUnsure)
    ? 'It is not clear who was invited'
    : 'Nobody new was invited';

  const heading: string = count ? some : none;

  return heading;
}

function InviteResult({
  outcomes,
  role,
  busy,
  refusal,
  onRetry,
  onMore,
  onClose,
}: {
  outcomes: People.InviteOutcome[];
  role: Role;
  busy: boolean;
  refusal?: string;
  onRetry: (email: string) => void;
  onMore: () => void;
  onClose: () => void;
}) {
  const [restored, setRestored] = useState<Record<string, User>>({});
  const invited: string[] = outcomes.filter(People.wasInvited).map(({ email }) => email);
  const others: People.InviteOutcome[] = outcomes.filter((o) => !People.wasInvited(o));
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
          {headingOf(outcomes)}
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
                    `${People.fullNameOf(back)} is invited again as ${People.ROLE_NAME[back.role]}.`
                  ) : (
                    <NotInvited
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
  const [result, setResult] = useState<{ outcomes: People.InviteOutcome[]; role: Role }>();
  const [start, setStart] = useState<string[]>();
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
            const left: People.InviteOutcome[] = result.outcomes.filter(People.canRetry);
            setStart(left.map(({ email }) => email));
            invite.reset();
            setResult(undefined);
          }}
          onClose={onClose}
        />
      ) : (
        <InviteForm
          emails={start}
          pending={invite.isPending}
          refusal={invite.error?.message}
          onInvite={send}
          onClose={onClose}
        />
      )}
    </Dialog>
  );
}
