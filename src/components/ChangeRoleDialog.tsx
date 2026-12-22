import { useState, type FormEvent } from 'react';
import type { Role, User } from '../api/types';
import { nameOf } from '../lib/people';
import { Dialog } from './Dialog';
import { RolePicker } from './RolePicker';

/** The same four roles as in an invite, with the one the person has picked. */
export function ChangeRoleDialog({
  user,
  busy,
  refusal,
  onSave,
  onClose,
}: {
  user: User;
  busy: boolean;
  refusal?: string;
  onSave: (role: Role) => void;
  onClose: () => void;
}) {
  const [role, setRole] = useState(user.role);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (role === user.role) onClose();
    else onSave(role);
  };

  return (
    <Dialog
      title={`Change role: ${nameOf(user)}`}
      asks
      onClose={onClose}
      busy={busy}
      className="w-[min(480px,94vw)]"
    >
      <form onSubmit={submit} className="flex min-h-0 flex-col">
        <div className="grid gap-3 overflow-y-auto p-4">
          <p className="text-muted text-body [overflow-wrap:anywhere]">{user.email}</p>
          <RolePicker
            legend="What can they do?"
            value={role}
            onPick={setRole}
            problems={{}}
            focused
          />
        </div>
        <div className="border-line flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
          <p
            role="alert"
            className="text-bad mr-auto min-w-0 text-body [overflow-wrap:anywhere] empty:hidden"
          >
            {refusal}
          </p>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-pri" aria-disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
