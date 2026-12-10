import { useId, useRef } from 'react';
import type { Person, PlanComment, Ticket } from '../api/types';
import { httpsUrl, planChip, prNumber, refsOf, ticketKey } from '../lib/board';
import { ago, cx, plural } from '../lib/format';
import { Avatar, Icon, PartTag, PriorityTag } from './ui';

function PlanChipButton({
  ticket,
  comments,
  onPlan,
}: {
  ticket: Ticket;
  comments: PlanComment[];
  onPlan: () => void;
}) {
  const chip = planChip(ticket, comments);
  if (!chip) return null;
  const notes = 'comments' in chip && chip.comments ? ` · ${plural(chip.comments, 'comment')}` : '';
  const base =
    'inline-flex max-w-full items-center gap-1 rounded-md text-left font-mono text-[11px]';
  if (chip.kind === 'planning')
    return (
      <span className={cx(base, 'text-claude')}>
        <Icon name="spark" size={11} className="animate-spin [animation-duration:2.4s]" />
        planning…
      </span>
    );
  if (chip.kind === 'failed') return <span className={cx(base, 'text-bad')}>plan failed</span>;
  const open = (e: React.MouseEvent) => {
    e.stopPropagation();
    onPlan();
  };
  if (chip.kind === 'ready')
    return (
      <button
        type="button"
        onClick={open}
        className={cx(base, 'text-claude bg-claude/12 hover:bg-claude/20 px-2 py-1 font-medium')}
      >
        <Icon name="spark" size={11} />
        Plan ready · review{notes}
      </button>
    );
  return (
    <button
      type="button"
      onClick={open}
      className={cx(
        base,
        'bg-panel2 border-line hover:border-dim border px-1.5 py-0.5',
        chip.kind === 'design-pending' ? 'text-bad' : 'text-ink',
      )}
    >
      {chip.kind === 'queued' && (
        <>
          <Icon name="spark" size={11} className="text-claude" />
          approved · queued
        </>
      )}
      {chip.kind === 'design-pending' && 'design update pending'}
      {chip.kind === 'plan' && (
        <>
          <Icon name="doc" size={11} className="text-muted" />
          plan{notes}
        </>
      )}
    </button>
  );
}

function AssignMenu({
  ticket,
  people,
  onAssign,
}: {
  ticket: Ticket;
  people: Person[];
  onAssign: (who: string) => void;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const withClaude = ticket.claude === true && ticket.col === 'doing';
  // The native popover gives light dismiss, Escape and the top layer; only its place is ours.
  const place = () => {
    const r = button.current?.getBoundingClientRect();
    const m = menu.current;
    if (!r || !m) return;
    m.style.left = `${Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8))}px`;
    const below = r.bottom + 6;
    m.style.top = `${below + m.offsetHeight > innerHeight ? Math.max(8, r.top - m.offsetHeight - 6) : below}px`;
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        popoverTarget={id}
        onClick={(e) => e.stopPropagation()}
        aria-label={`Assignee ${ticket.who || 'none'}${withClaude ? ', with Claude' : ''}. Change`}
        title={ticket.who || 'Assign'}
        className="text-muted hover:text-ink hover:bg-panel2 -ml-0.5 inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-full p-0.5 pr-2 text-[12.5px]"
      >
        <span className="inline-flex shrink-0 items-center">
          <Avatar name={ticket.who} />
          {withClaude && (
            <span
              title="Claude is building this"
              className="bg-claude animate-breathe -ml-1.5 grid size-[22px] place-items-center rounded-full text-white"
            >
              <Icon name="spark" size={11} />
            </span>
          )}
        </span>
        {withClaude ? <span className="text-ink">with Claude</span> : ticket.who || 'Assign'}
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="menu"
        aria-label="Assign to"
        onToggle={place}
        className="bg-panel text-ink shadow-lift fixed m-0 w-48 rounded-xl p-1"
      >
        {[...people.map((p) => p.name), ''].map((name) => (
          <button
            key={name}
            type="button"
            role="menuitemradio"
            aria-checked={(ticket.who ?? '') === name}
            onClick={(e) => {
              e.stopPropagation();
              menu.current?.hidePopover();
              if ((ticket.who ?? '') !== name) onAssign(name);
            }}
            className="hover:bg-panel2 focus-visible:bg-panel2 flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13.5px]"
          >
            <Avatar name={name} />
            <span>{name || 'Unassigned'}</span>
            {(ticket.who ?? '') === name && <Icon name="check" className="ml-auto" />}
          </button>
        ))}
      </div>
    </>
  );
}

export interface TicketCardProps {
  ticket: Ticket;
  partColor?: string;
  comments: PlanComment[];
  people: Person[];
  onPlan: () => void;
  onAssign: (who: string) => void;
}

/** The card's content. The board wraps it in a sortable element that opens the ticket. */
export function TicketCard({
  ticket,
  partColor,
  comments,
  people,
  onPlan,
  onAssign,
}: TicketCardProps) {
  const key = ticketKey(ticket);
  const pr = httpsUrl(ticket.pr);
  const num = prNumber(pr);
  const refs = refsOf(ticket).length;
  const done = ticket.col === 'done';
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 overflow-hidden">
          {key && (
            <span className="shrink-0 font-mono text-[11px] font-medium whitespace-nowrap">
              {key}
            </span>
          )}
          <PartTag name={ticket.part} color={partColor} />
        </span>
        <PriorityTag prio={ticket.prio} />
      </div>
      <h3
        className={cx(
          'mt-1.5 text-sm leading-snug font-medium tracking-tight [overflow-wrap:anywhere]',
          done && 'text-muted',
        )}
      >
        {ticket.title}
      </h3>
      {ticket.desc && (
        <p className="text-muted mt-0.5 line-clamp-2 text-[13px] leading-normal [overflow-wrap:anywhere]">
          {ticket.desc}
        </p>
      )}
      <div className="border-line mt-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t pt-2">
        <AssignMenu ticket={ticket} people={people} onAssign={onAssign} />
        <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          <PlanChipButton ticket={ticket} comments={comments} onPlan={onPlan} />
          {refs > 0 && (
            <span className="text-muted font-mono text-[11px] whitespace-nowrap">
              {plural(refs, 'design')}
            </span>
          )}
          {pr && (
            <a
              href={pr}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              aria-label={`Pull request${num ? ` #${num}` : ''}, opens in a new tab`}
              className="bg-panel2 border-line hover:border-dim inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 font-mono text-[11px]"
            >
              PR
              <Icon name="arrow" size={10} />
            </a>
          )}
          <time className="text-soft inline-flex items-center gap-1 font-mono text-[11px] whitespace-nowrap">
            {done && <Icon name="check" size={12} className="text-ok" strokeWidth={2.4} />}
            {ago(ticket.updatedAt)}
          </time>
        </span>
      </div>
    </>
  );
}
