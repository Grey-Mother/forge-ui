import type { TicketSummary } from '../api/types';
import { isClosed, isWaiting } from '../lib/board';
import { ago } from '../lib/format';
import { Avatar, PriorityTag, RiskBadge, StatusBadge, Tag } from './ui';

function CardTop({ ticket }: { ticket: TicketSummary }) {
  return (
    <div className="flex items-center gap-2">
      <span className="shrink-0 font-mono text-[11px] font-medium whitespace-nowrap">
        {ticket.key}
      </span>
      {ticket.tags.slice(0, 2).map((tag) => (
        <Tag key={tag} name={tag} />
      ))}
      <span className="ml-auto flex shrink-0 items-center gap-2">
        <PriorityTag prio={ticket.priority} />
        {ticket.risk && <RiskBadge risk={ticket.risk} />}
      </span>
    </div>
  );
}

function CardFoot({ ticket }: { ticket: TicketSummary }) {
  // NOTE: where a ticket is shows in its column; only what needs attention gets a cue.
  const cue: boolean = isWaiting(ticket) || isClosed(ticket);
  return (
    <div className="border-line mt-2.5 flex items-center justify-between gap-2 border-t pt-2">
      <span className="text-muted flex min-w-0 items-center gap-1.5 text-[12.5px]">
        <Avatar name={ticket.user_id} />
        <span className="truncate">{ticket.user_id}</span>
      </span>
      {cue ? (
        <StatusBadge status={ticket.status} />
      ) : (
        <time
          dateTime={ticket.modified}
          className="text-soft shrink-0 font-mono text-[11px] whitespace-nowrap"
        >
          {ago(ticket.modified)}
        </time>
      )}
    </div>
  );
}

/** The card's content. The board wraps it in a sortable element that opens the ticket. */
export function TicketCard({ ticket }: { ticket: TicketSummary }) {
  return (
    <>
      <CardTop ticket={ticket} />
      <h3 className="mt-1.5 text-sm leading-snug font-medium [overflow-wrap:anywhere]">
        {ticket.title}
      </h3>
      {ticket.description !== ticket.title && (
        <p className="text-muted mt-0.5 line-clamp-2 text-[13px] leading-normal [overflow-wrap:anywhere]">
          {ticket.description}
        </p>
      )}
      <CardFoot ticket={ticket} />
    </>
  );
}
