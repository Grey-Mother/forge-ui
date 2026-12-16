import type { TicketSummary } from '../api/types';
import { Dialog } from './Dialog';

/** Asked before a move to Done: it approves the code review, and forge then merges. */
export function ConfirmMergeDialog({
  ticket,
  onConfirm,
  onClose,
}: {
  ticket: Pick<TicketSummary, 'key'>;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      title={`Approve and merge ${ticket.key}?`}
      onClose={onClose}
      className="w-[min(460px,94vw)]"
    >
      <div className="grid gap-2 p-4 text-[13.5px]">
        <p>
          Moving {ticket.key} to Done approves its code review. Forge then merges its pull requests.
        </p>
        <p className="text-muted">A merge cannot be taken back from here.</p>
      </div>
      <div className="border-line flex justify-end gap-2 border-t px-4 py-3">
        <button type="button" className="btn" onClick={onClose}>
          Not yet
        </button>
        <button type="button" className="btn btn-pri" onClick={onConfirm}>
          Approve and merge
        </button>
      </div>
    </Dialog>
  );
}
