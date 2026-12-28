import type { LinkedTicket } from '../api/types';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { StatusBadge } from './ui';

export function TicketLinks({
  tickets,
  onFollow,
}: {
  tickets: LinkedTicket[];
  onFollow?: () => void;
}): ReactNode {
  return (
    <ul className="grid gap-1.5">
      {tickets.map(({ id, key, title, status }) => (
        <li key={id} className="flex items-baseline gap-3">
          <Link
            to={`/tickets/${id}`}
            onClick={onFollow}
            className="mr-auto min-w-0 text-body underline-offset-2 [overflow-wrap:anywhere] hover:underline"
          >
            <span className="text-muted font-mono text-caption">{key}</span> {title}
          </Link>
          <StatusBadge status={status} />
        </li>
      ))}
    </ul>
  );
}
