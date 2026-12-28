import type { MouseEvent, ReactNode } from 'react';
import type { TicketSummary } from '../api/types';
import { useTicketAction } from '../api/queries';
import { toast } from '../lib/toast';
import { Dialog } from './Dialog';

type Cancellable = Pick<TicketSummary, 'id' | 'key'>;

interface Cancelling {
  cancel: () => void;
  cancelling: boolean;
}

/** Cancelling the ticket in forge; the dialog closes once forge has answered. */
export function useCancelTicket(ticket: Cancellable, onClose: () => void): Cancelling {
  // NOTE: not from `mutate`, and with the key that was sent: the person may be on another page.
  const act: ReturnType<typeof useTicketAction> = useTicketAction({
    onSuccess: (_, sent) => toast(`${sent.ticket.key} cancelled.`),
  });

  const cancel = (): void =>
    act.mutate(
      { ticket, action: { kind: 'update', body: { status: 'cancelled' } } },
      { onSettled: onClose },
    );

  return { cancel, cancelling: act.isPending };
}

/** What forge does on a cancel, said before it is sent: it cannot be taken back. */
function CancelText(): ReactNode {
  return (
    <div className="grid gap-2 p-4 text-body">
      <p>Cancelling stops the ticket for good. Forge then:</p>
      <ul className="text-muted grid list-disc gap-1 pl-5">
        <li>ends the open run as failed,</li>
        <li>rejects the open gate in your name,</li>
        <li>closes the pull requests that are not merged.</li>
      </ul>
      <p className="text-muted">A cancelled ticket cannot be started again.</p>
    </div>
  );
}

interface CancelButtonsProps {
  cancelling: boolean;
  onKeep: () => void;
  onCancel: (e: MouseEvent<HTMLButtonElement>) => void;
}

function CancelButtons({ cancelling, onKeep, onCancel }: CancelButtonsProps): ReactNode {
  return (
    <div className="border-line flex justify-end gap-2 border-t px-4 py-3">
      <button type="button" className="btn" onClick={onKeep} disabled={cancelling}>
        Keep ticket
      </button>
      <button
        type="button"
        className="btn bg-bad text-white"
        disabled={cancelling}
        onClick={onCancel}
      >
        {cancelling ? 'Cancelling…' : 'Cancel ticket'}
      </button>
    </div>
  );
}

// NOTE: whoever opens it calls `useCancelTicket`, so it can disable its own button too.
export function CancelTicketDialog({
  ticket,
  cancelling,
  onCancel,
  onClose,
}: {
  ticket: Pick<TicketSummary, 'key'>;
  cancelling: boolean;
  onCancel: (e: MouseEvent<HTMLButtonElement>) => void;
  onClose: () => void;
}): ReactNode {
  return (
    <Dialog
      title={`Cancel ${ticket.key}?`}
      onClose={onClose}
      busy={cancelling}
      className="w-[min(460px,94vw)]"
    >
      <CancelText />
      <CancelButtons cancelling={cancelling} onKeep={onClose} onCancel={onCancel} />
    </Dialog>
  );
}
