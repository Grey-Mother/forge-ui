import type { User } from '../api/types';
import { isInvited, nameOf } from '../lib/people';
import { Dialog } from './Dialog';

interface Words {
  title: string;
  text: string;
  keep: string;
  go: string;
}

/** What stops and what stays, for someone who has been here and for someone who never came. */
function wordsFor(user: User): Words {
  const name: string = nameOf(user);
  if (isInvited(user))
    return {
      title: 'Withdraw the invite?',
      text: `${user.email} won’t be able to sign in. You can restore it later.`,
      keep: 'Keep invite',
      go: 'Withdraw invite',
    };

  return {
    title: `Remove ${name}?`,
    text: `${user.email} is signed out everywhere and can’t sign in again. Their tickets and decisions stay. You can restore them later.`,
    keep: 'Keep access',
    go: 'Remove access',
  };
}

export function ConfirmRemoveDialog({
  user,
  busy,
  refusal,
  onConfirm,
  onClose,
}: {
  user: User;
  busy: boolean;
  refusal?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { title, text, keep, go } = wordsFor(user);
  return (
    <Dialog title={title} asks onClose={onClose} busy={busy} className="w-[min(440px,94vw)]">
      <div className="grid gap-2 p-4 text-body">
        <p className="[overflow-wrap:anywhere]">{text}</p>
        <p role="alert" className="text-bad empty:hidden">
          {refusal}
        </p>
      </div>
      <div className="border-line flex justify-end gap-2 border-t px-4 py-3">
        <button type="button" className="btn" data-autofocus onClick={onClose} disabled={busy}>
          {keep}
        </button>
        <button
          type="button"
          className="btn bg-bad text-bg"
          aria-disabled={busy}
          onClick={() => !busy && onConfirm()}
        >
          {go}
        </button>
      </div>
    </Dialog>
  );
}
