import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useCan, useNameOf, useSeveralOrganizations } from '../api/queries';
import type { GateKind, Priority, TicketSummary } from '../api/types';
import {
  isWaitingForChecks,
  isReadyToStart,
  isStartedByHand,
  standingOf,
  isStopped,
  isWaiting,
  isWorking,
  isClosed,
} from '../lib/board';
import { hold } from '../lib/cardPress';
import { cx, dateTime, shortDay } from '../lib/format';
import { waitedText, waitsText } from '../lib/links';
import { RISK_MEANS, doingOf } from '../lib/pipeline';
import { rem } from '../lib/scale';
import { swarm } from '../lib/swarm';
import type { Filtering } from './BoardToolbar';
import { EpicLabel } from './EpicLabel';
import { InlineMarkdown } from './Markdown';
import { Avatar, Icon } from './ui';

const LEVEL: Record<Priority, number> = { critical: 4, high: 3, medium: 2, low: 1 };
const LEVEL_COLOR: Record<Priority, string> = {
  critical: 'var(--color-bad)',
  high: 'var(--color-human)',
  medium: 'var(--color-warn)',
  low: 'var(--color-plan)',
};

function PriorityLevel({ prio }: { prio: Priority }) {
  return (
    <span
      role="img"
      aria-label={`${prio} priority`}
      title={`${prio} priority`}
      className="ml-0.5 inline-flex h-3 w-[18px] flex-none items-end gap-0.5"
    >
      {[1, 2, 3, 4].map((i) => (
        <i
          key={i}
          className="w-[3px] rounded-[1px]"
          style={{
            height: rem(i * 3),
            background: i <= LEVEL[prio] ? LEVEL_COLOR[prio] : 'var(--color-ink)',
            opacity: i <= LEVEL[prio] ? 1 : 0.18,
          }}
        />
      ))}
    </span>
  );
}

function CardTop({ ticket: { id, key, risk, priority } }: { ticket: TicketSummary }) {
  return (
    <div className="flex h-4 items-center gap-2">
      <Link
        to={`/tickets/${id}`}
        aria-label={`Open the page of ${key}`}
        title="Open full ticket"
        draggable={false}
        onClick={hold}
        className="text-muted hover:text-ink mr-auto inline-flex items-center gap-1 font-mono text-[11.5px] font-medium underline-offset-2 hover:underline"
      >
        {key}
        <Icon name="arrow" size={9} />
      </Link>
      {risk && (
        <span
          title={risk.reason ?? RISK_MEANS[risk.level]}
          className="text-muted inline-flex flex-none items-center gap-1 font-mono text-[11.5px]"
        >
          <Icon name="shield" size={16} strokeWidth="1.5" className="text-(--tk-text)" />
          {risk.level}
        </span>
      )}
      {priority && <PriorityLevel prio={priority} />}
    </div>
  );
}

const REVIEW: Record<GateKind, string> = {
  plan_approval: 'Review plan',
  ui_check: 'Check the UI',
  code_review: 'Review code',
  budget: 'Review budget',
};

const FOOT = 'mx-[-14px] mt-0.5 mb-[-13px] flex h-[43px] items-center gap-2 px-3.5 font-medium';

const NOTE: string = 'border-line mt-0.5 border-t pt-2.5 text-[12.5px] font-medium';

/** Opens what the ticket's gate asks a person to look at. */
export type OpenAsk = (ticket: TicketSummary) => void;

const ASK: string = 'border-line text-(--tk-ask) rounded-b-lg border-t bg-(--tk-ask-bg)';

/** What the ticket waits for. For who can decide it is a button of its own, straight to it. */
function CardAsk({ ticket, onAsk }: { ticket: TicketSummary; onAsk?: OpenAsk }) {
  const canDecide: boolean = useCan('gates:decide');
  const ask: string | undefined = canDecide && ticket.gate ? REVIEW[ticket.gate.kind] : undefined;
  const content: ReactNode = (
    <>
      <Icon name="person" size={16} />
      <span className="min-w-0 flex-1 truncate">{ask ?? doingOf(ticket)}</span>
      {canDecide && (
        <Icon
          name="right"
          size={14}
          className="transition-transform duration-160 group-hover/ask:translate-x-0.5"
        />
      )}
    </>
  );

  if (!ask || !onAsk) return <div className={cx(FOOT, ASK)}>{content}</div>;

  return (
    <button
      type="button"
      aria-label={`${ask} of ${ticket.key}`}
      // NOTE: only the click is kept from the card, so a drag can still start here.
      onClick={(e) => {
        e.stopPropagation();
        onAsk(ticket);
      }}
      className={cx(FOOT, ASK, 'group/ask hover:bg-human/15 text-left transition-colors')}
    >
      {content}
    </button>
  );
}

/** The agent at work. Poke it and it calls its crew; where nothing may move, the card opens. */
function CardWork({ ticket }: { ticket: TicketSummary }) {
  return (
    <div className="border-line mt-0.5 flex min-h-[29px] items-center gap-[7px] border-t pt-2.5 text-[12.5px] whitespace-nowrap">
      <span
        data-swarm=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-1 overflow-hidden rounded-lg"
      />
      <button
        type="button"
        aria-label="Poke the agent"
        tabIndex={-1}
        onMouseDown={hold}
        onClick={(e) => swarm(e.currentTarget) && e.stopPropagation()}
        className="relative mx-0.5 size-3.5 flex-none rounded-full before:absolute before:-inset-2 before:content-['']"
      >
        <span className="tk-blob size-3.5" />
      </button>
      <span className="orbit-shimmer tk-shim">{doingOf(ticket)}</span>
    </div>
  );
}

function CardFoot({ ticket, onAsk }: { ticket: TicketSummary; onAsk?: OpenAsk }) {
  if (isWorking(ticket)) return <CardWork ticket={ticket} />;
  if (isStopped(ticket))
    return (
      <div className={cx(FOOT, 'border-line text-bad border-t')}>
        <Icon name="no" />
        Stopped
      </div>
    );
  if (isWaiting(ticket)) return <CardAsk ticket={ticket} onAsk={onAsk} />;
  if (isStartedByHand(ticket))
    return <div className={cx(NOTE, 'text-muted')}>{standingOf(ticket)}</div>;
  if (isReadyToStart(ticket))
    return <div className={cx(NOTE, 'text-ok')}>{standingOf(ticket)}</div>;
  // NOTE: no agent to show while the checks run.
  if (!isClosed(ticket) && !isWaitingForChecks(ticket)) return null;
  return <div className={cx(NOTE, 'text-muted')}>{doingOf(ticket)}</div>;
}

// NOTE: plain text: the card is a button, so these are not links.
function CardLinks({ ticket }: { ticket: TicketSummary }): ReactNode {
  const texts: (string | undefined)[] = [waitsText(ticket), waitedText(ticket)];
  const notes: ReactNode[] = texts.map(
    (text) =>
      text && (
        <p key={text} title={text} className="text-muted flex-none truncate text-[12.5px]">
          {text}
        </p>
      ),
  );

  return notes;
}

/** How much of a description shows before what the search found in it. */
const BEFORE_MATCH: number = 24;

/** A ticket's description, where it helps: before it starts, or when the search is in it. */
function aboutOf({ key, title, description, status }: TicketSummary, q: string): string {
  const needle: string = q.trim().toLowerCase();
  const at: number = needle ? description.toLowerCase().indexOf(needle) : -1;
  if (at >= 0 && !`${key} ${title}`.toLowerCase().includes(needle))
    return at > BEFORE_MATCH ? `…${description.slice(at - BEFORE_MATCH)}` : description;

  return status === 'ready' && description !== title ? description : '';
}

/** The card's content. The board wraps it in a sortable element that opens the ticket. */
export function TicketCard({
  ticket,
  q = '',
  onAsk,
  ...filtering
}: Partial<Filtering> & {
  ticket: TicketSummary;
  q?: string;
  /** Without it, as on a card being dragged, what the ticket waits for is only text. */
  onAsk?: OpenAsk;
}) {
  const nameOf = useNameOf();
  const about: string = aboutOf(ticket, q);
  // NOTE: with one organization every card would say the same, so it shows only once forge has several.
  const several: boolean = useSeveralOrganizations();
  const organization: string | undefined = several ? ticket.organization : undefined;
  return (
    <>
      <CardTop ticket={ticket} />
      <h3
        title={ticket.title}
        className="line-clamp-2 text-subtitle leading-[1.35] font-medium [overflow-wrap:anywhere]"
      >
        {ticket.title}
      </h3>
      {about && (
        <p className="text-muted line-clamp-2 flex-none text-[12.5px] leading-[16.5px] [overflow-wrap:anywhere] [&_code]:border-0 [&_code]:bg-transparent [&_code]:p-0">
          <InlineMarkdown>{about}</InlineMarkdown>
        </p>
      )}
      <CardLinks ticket={ticket} />
      <span
        title={`${organization ? `In ${organization}. ` : ''}Created by ${ticket.user_id} on ${dateTime(ticket.created)}`}
        className="text-muted mt-auto flex h-[18px] min-w-0 items-center gap-[7px] text-[12.5px] whitespace-nowrap"
      >
        <Avatar name={ticket.user_id} label={nameOf(ticket.user_id)} size={18} initials />
        <span className="sr-only">by {nameOf(ticket.user_id)},</span>
        <time dateTime={ticket.created}>{shortDay(ticket.created)}</time>
        <span className="ml-auto flex min-w-0 items-center gap-[7px]">
          {organization && (
            <span className="min-w-0 truncate font-mono text-[11.5px]">{organization}</span>
          )}
          <EpicLabel ticket={ticket} {...filtering} />
        </span>
      </span>
      <CardFoot ticket={ticket} onAsk={onAsk} />
    </>
  );
}
