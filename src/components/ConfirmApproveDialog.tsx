import type { TicketSummary } from '../api/types';
import type { ReactNode } from 'react';
import { Dialog } from './Dialog';

// NOTE: asked before a move to Build that would leave comments on the plan unsent.
export function ConfirmApproveDialog({
  ticket,
  warning,
  onConfirm,
  onClose,
}: {
  ticket: Pick<TicketSummary, 'key'>;
  warning: string;
  onConfirm: () => void;
  onClose: () => void;
}): ReactNode {
  return (
    <Dialog
      title={`Approve the plan of ${ticket.key}?`}
      onClose={onClose}
      className="w-[min(460px,94vw)]"
    >
      <p className="p-4 text-body">{warning}</p>
      <div className="border-line flex justify-end gap-2 border-t px-4 py-3">
        <button type="button" className="btn" onClick={onClose}>
          Not yet
        </button>
        <button type="button" className="btn btn-pri" onClick={onConfirm}>
          Approve anyway
        </button>
      </div>
    </Dialog>
  );
}
