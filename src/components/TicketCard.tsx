import { useNameOf, useSeveralOrganizations } from '../api/queries';
import type { TicketSummary } from '../api/types';
import { isClosed, isWaiting, isWaitingForChecks } from '../lib/board';
import { ago, cx } from '../lib/format';
import { NeedsPerson } from './GateDialog';
import { InlineMarkdown } from './Markdown';
import { PrChip, PriorityTag, RiskBadge, StatusBadge, StatusIcon, Tag } from './ui';

interface CardProps {
  ticket: TicketSummary;
  onDecide?: (ticket: TicketSummary) => void;
}

function CardTop({ ticket }: { ticket: TicketSummary }) {
  const [tag, ...more] = ticket.tags;
  return (
    <div className="@container flex items-center gap-2">
      <span className="shrink-0 font-mono text-micro font-semibold whitespace-nowrap">
        {ticket.key}
      </span>
      {tag && <Tag name={tag} />}
      {more.length > 0 && (
        <span className="label shrink-0" title={more.join(', ')}>
          +{more.length}
        </span>
      )}
      <span className="ml-auto flex shrink-0 items-center gap-2">
        <PriorityTag prio={ticket.priority} />
        {ticket.risk && <RiskBadge risk={ticket.risk} />}
      </span>
    </div>
  );
}

/** What the ticket needs: its gate's decision, its status, or nothing but when it changed. */
function CardCue({ ticket, onDecide }: CardProps) {
  if (ticket.gate && onDecide)
    return <NeedsPerson kind={ticket.gate.kind} onDecide={() => onDecide(ticket)} />;
  // NOTE: where a ticket is shows in its column; only what needs attention gets a cue.
  const checking: boolean = isWaitingForChecks(ticket);
  if (isWaiting(ticket) || isClosed(ticket) || checking)
    return <StatusBadge status={ticket.status} checking={checking} />;
  return (
    <time
      dateTime={ticket.modified}
      className="text-soft shrink-0 font-mono text-micro whitespace-nowrap"
    >
      {ago(ticket.modified)}
    </time>
  );
}

function CardFoot({ ticket, onDecide }: CardProps) {
  const nameOf = useNameOf();
  // NOTE: with one organization every card would say the same, so it shows only once forge has several.
  const several: boolean = useSeveralOrganizations();
  const organization: string | undefined = several ? ticket.organization : undefined;
  return (
    <div className="border-line mt-2.5 flex items-center justify-between gap-2 border-t pt-2">
      {/* NOTE: no avatar, which on a card reads as the person assigned to it. */}
      <span
        className="text-muted truncate text-caption"
        title={[organization && `In ${organization}`, `Created by ${ticket.user_id}`]
          .filter(Boolean)
          .join('. ')}
      >
        {organization && <span className="font-mono">{organization} · </span>}
        by {nameOf(ticket.user_id)}
      </span>
      <CardCue ticket={ticket} onDecide={onDecide} />
    </div>
  );
}

/**
 * The card's content. The board wraps it in a sortable element that opens the ticket; with
 * `onDecide`, its "needs a person" opens the gate's decision.
 */
export function TicketCard({ ticket, onDecide }: CardProps) {
  return (
    <>
      <CardTop ticket={ticket} />
      <h3 className="mt-2 flex items-start gap-2 text-subtitle leading-snug font-semibold [overflow-wrap:anywhere]">
        <span className="mt-[3px] flex">
          <StatusIcon status={ticket.status} />
        </span>
        <span className={cx(ticket.status === 'done' && 'text-muted')}>{ticket.title}</span>
      </h3>
      {ticket.description !== ticket.title && (
        <p className="text-muted mt-0.5 line-clamp-2 pl-[22px] text-body leading-normal [overflow-wrap:anywhere]">
          <InlineMarkdown>{ticket.description}</InlineMarkdown>
        </p>
      )}
      {!!ticket.pull_requests?.length && (
        <div className="mt-2 flex flex-wrap gap-1.5 pl-[22px]">
          {ticket.pull_requests.slice(0, 3).map((pr) => (
            <PrChip key={pr.url} pr={pr} />
          ))}
        </div>
      )}
      <CardFoot ticket={ticket} onDecide={onDecide} />
    </>
  );
}
