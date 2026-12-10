import { Link } from 'react-router';
import type { TicketSummary } from '../api/types';
import { ago, cx } from '../lib/format';
import { StationBar } from './StationTrack';
import { Avatar, PriorityTag, RiskBadge, StatusBadge, Tag } from './ui';

export function TicketCard({ ticket }: { ticket: TicketSummary }) {
  const quiet = ticket.status === 'ready' || ticket.status === 'done';
  return (
    <Link
      to={`/tickets/${ticket.id}`}
      className={cx(
        'bg-panel shadow-card hover:shadow-lift animate-pop block rounded-[10px] px-3 pt-3 pb-2.5 transition-shadow duration-300',
        ticket.status === 'waiting' && 'ring-human/50 ring-1',
      )}
    >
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
      <h3 className="mt-1.5 text-sm leading-snug font-medium [overflow-wrap:anywhere]">
        {ticket.title}
      </h3>
      {ticket.description !== ticket.title && (
        <p className="text-muted mt-0.5 line-clamp-2 text-[13px] leading-normal [overflow-wrap:anywhere]">
          {ticket.description}
        </p>
      )}
      {!quiet && (
        <div className="mt-2">
          <StatusBadge status={ticket.status} />
        </div>
      )}
      <div className="mt-2">
        <StationBar ticket={ticket} />
      </div>
      <div className="border-line mt-2.5 flex items-center justify-between gap-2 border-t pt-2">
        <span className="text-muted flex min-w-0 items-center gap-1.5 text-[12.5px]">
          <Avatar name={ticket.user_id} />
          <span className="truncate">{ticket.user_id}</span>
        </span>
        <time
          dateTime={ticket.modified}
          className="text-soft shrink-0 font-mono text-[11px] whitespace-nowrap"
        >
          {ago(ticket.modified)}
        </time>
      </div>
    </Link>
  );
}
