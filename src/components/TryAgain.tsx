import { useCan, useTicketAction } from '../api/queries';
import type { Ticket } from '../api/types';
import { isRefused } from '../lib/board';
import { STATION_LABEL } from '../lib/pipeline';

/** Starts the station a stopped ticket stands at once more; its earlier work stays. */
export function TryAgain({ ticket }: { ticket: Ticket }) {
  const act = useTicketAction();
  const canWrite: boolean = useCan('tickets:write');
  // NOTE: forge opens a code review then: another review of the same code would change nothing.
  const refused: boolean = isRefused(ticket);
  if (!canWrite) return null;
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="tk-btn tk-pri"
        disabled={act.isPending}
        onClick={() =>
          act.mutate({
            ticket,
            action: { kind: 'update', body: { status: 'in_progress' } },
            patch: refused ? {} : { status: 'in_progress' },
          })
        }
      >
        {act.isPending ? 'Starting…' : refused ? 'Ask a person' : 'Try again'}
      </button>
      <p className="text-muted min-w-0 flex-1 text-body">
        {refused
          ? 'Opens a code review: an approver sends it back to Build or approves it.'
          : `Starts ${STATION_LABEL[ticket.station]} again.`}
      </p>
    </div>
  );
}
