import type { Role } from '../api/types';
import { ROLE_NAME } from '../lib/people';
import { CopyButton } from './CopyButton';

/** An unsent email in the person's own mail app: forge sends none. */
function draftTo(emails: string[]): string {
  const subject: string = encodeURIComponent('Your access to Grey Mother');
  const body: string = encodeURIComponent(
    `You can now sign in to Grey Mother: ${window.location.origin}\n\nUse Google with the email address this was sent to.`,
  );

  const to: string = emails.map(encodeURIComponent).join(',');
  const draft: string = `mailto:${to}?subject=${subject}&body=${body}`;

  return draft;
}

/** An invitation to hand over: who it is for, what they may do, and the address to send them. */
export function InvitationCard({ emails, role }: { emails: string[]; role: Role }) {
  return (
    <div>
      <div className="plate animate-pop mx-auto grid justify-items-center gap-1 px-8 py-9 text-center">
        <ul className="text-title font-semibold">
          {emails.map((email) => (
            <li key={email} className="[overflow-wrap:anywhere]">
              {email}
            </li>
          ))}
        </ul>
        <p className="font-serif text-[24px] leading-8 italic">invited as {ROLE_NAME[role]}</p>
        <i className="bg-dim my-4 h-px w-14" />
        <p className="font-mono text-body [overflow-wrap:anywhere] select-all">
          {window.location.origin}
        </p>
      </div>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <CopyButton
          text={window.location.origin}
          label="Copy link"
          failed="Could not copy. Select the address and copy it."
          className="btn-pri min-w-28"
          data-autofocus
        />
        <a className="btn" href={draftTo(emails)}>
          Write an email
        </a>
      </div>
      <p className="text-muted mt-3 text-center text-caption text-balance">
        No email was sent. Share this address with them. It only works for people you invited.
      </p>
    </div>
  );
}
