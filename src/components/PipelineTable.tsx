import { useState } from 'react';
import { STATIONS, type TicketSummary } from '../api/types';
import { useNameOf } from '../api/queries';
import { isClosed, isWaiting, isWorking, standingOf } from '../lib/board';
import { keyHandler } from '../lib/cardPress';
import { ago, cx } from '../lib/format';
import { RISK_MEANS, STATION_LABEL, stationSteps, stepLabel, type Step } from '../lib/pipeline';
import type { Filtering } from './BoardToolbar';
import { EpicLabel } from './EpicLabel';
import { Avatar, ColumnIcon, Icon } from './ui';

// NOTE: by the table's own width, which an open ticket beside it takes from.
const GRID =
  'grid items-center gap-x-5 gap-y-2 px-2.5 grid-cols-[minmax(0,1fr)_410px_24px_118px_70px_72px] @max-[985px]:grid-cols-[minmax(0,1fr)_300px_24px_118px] @max-[985px]:[&>[data-extra]]:hidden @max-[680px]:grid-cols-[minmax(0,1fr)_118px]';
const PAGE: number = 8;

function StepMark({ state }: Step) {
  if (state === 'succeeded') return <ColumnIcon id="done" color="var(--color-ok)" size={16} />;
  if (state === 'running' || state === 'requested') return <span className="tk-blob size-4" />;
  if (state === 'waiting' || state === 'failed')
    return (
      <svg
        viewBox="0 0 16 16"
        aria-hidden="true"
        className={cx('text-bg size-4 rounded-full', state === 'failed' ? 'bg-bad' : 'bg-human')}
      >
        <path
          d="M8 4.6v4M8 11.3v.01"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    );

  return <span className="size-2.5 rounded-full border-[1.6px] border-(--tk-faint)" />;
}

/** The five stations as stops on a line, green as far as the ticket got. */
function Track({ ticket }: { ticket: TicketSummary }) {
  const steps: Step[] = stationSteps(ticket);
  return (
    <span
      role="img"
      aria-label={steps.map((s) => `${STATION_LABEL[s.station]}: ${stepLabel(s)}`).join(', ')}
      className="grid h-6 grid-cols-5 @max-[680px]:order-3 @max-[680px]:col-span-2"
    >
      {steps.map((step, i) => (
        <span
          key={step.station}
          title={`${STATION_LABEL[step.station]}: ${stepLabel(step)}`}
          className="relative grid place-items-center"
        >
          {i > 0 && (
            <i
              className={cx(
                'absolute top-[11px] right-[calc(50%+11px)] left-[calc(-50%+11px)] h-0.5 rounded-full',
                step.state === 'pending' ? 'bg-line' : 'bg-ok',
              )}
            />
          )}
          <StepMark {...step} />
        </span>
      ))}
    </span>
  );
}

interface Opening {
  /** The ticket open beside the rows. */
  selected?: string;
  onOpen: (id: string) => void;
}

type RowView = Opening & Filtering;

function Row({ ticket, selected, onOpen, ...filtering }: RowView & { ticket: TicketSummary }) {
  const nameOf = useNameOf();
  const open = (): void => onOpen(ticket.id);
  return (
    // NOTE: no button element, as the label in it is one.
    <div
      role="button"
      tabIndex={0}
      data-ticket
      data-card={ticket.id}
      aria-expanded={selected === ticket.id}
      onClick={open}
      onKeyDown={keyHandler(open)}
      className={cx(
        GRID,
        'hover:bg-panel2 aria-expanded:bg-panel2 min-h-[46px] w-full cursor-pointer rounded-lg text-left transition-colors duration-160 @max-[680px]:py-2.5',
      )}
    >
      <span className="flex min-w-0 items-baseline gap-2.5">
        <span className="text-muted flex-none font-mono text-[11.5px] font-medium">
          {ticket.key}
        </span>
        <span className="truncate text-subtitle font-medium">{ticket.title}</span>
        <EpicLabel ticket={ticket} {...filtering} />
      </span>
      <Track ticket={ticket} />
      <span
        title={ticket.risk ? RISK_MEANS[ticket.risk.level] : 'Risk not set, treated as R3'}
        className="text-muted font-mono text-[11.5px] @max-[680px]:hidden"
      >
        {ticket.risk?.level}
      </span>
      <span
        className={cx(
          'text-[12.5px] font-medium',
          isWaiting(ticket) ? 'text-(--tk-ask)' : 'text-muted',
        )}
      >
        <span className={cx(isWorking(ticket) && 'orbit-shimmer tk-shim')}>
          {standingOf(ticket)}
        </span>
      </span>
      <span data-extra title={ticket.user_id}>
        <Avatar name={ticket.user_id} label={nameOf(ticket.user_id)} />
        <span className="sr-only">by {nameOf(ticket.user_id)}</span>
      </span>
      <span data-extra className="text-muted text-[12.5px]">
        {ago(ticket.modified)}
      </span>
    </div>
  );
}

const placeOf = (t: TicketSummary): number => STATIONS.indexOf(t.station);

/** The board's other look: one row per ticket along the stations, the furthest first. */
export function PipelineTable({ tickets, ...view }: RowView & { tickets: TicketSummary[] }) {
  const [shown, setShown] = useState(PAGE);
  const [showsDone, setShowsDone] = useState(false);
  // NOTE: the done rows stay until they have folded away.
  const [keepsDone, setKeepsDone] = useState(false);
  const done: TicketSummary[] = tickets.filter((t) => t.status === 'done');
  const rows: TicketSummary[] = tickets
    .filter((t) => t.status !== 'done')
    .sort(
      (a, b) =>
        Number(isClosed(a)) - Number(isClosed(b)) ||
        placeOf(b) - placeOf(a) ||
        Number(isWaiting(b)) - Number(isWaiting(a)),
    );
  const waiting: number = rows.slice(shown).filter(isWaiting).length;

  return (
    <section
      aria-label="All tickets by station"
      className="@container min-h-0 flex-1 overflow-y-auto pb-6 [scrollbar-gutter:stable]"
    >
      <div
        aria-hidden="true"
        className={cx(
          GRID,
          'bg-bg text-muted sticky top-0 z-2 h-[34px] text-caption @max-[680px]:hidden',
        )}
      >
        <span />
        <span className="grid grid-cols-5 text-center">
          {STATIONS.map((s) => (
            <span key={s}>{STATION_LABEL[s]}</span>
          ))}
        </span>
        <span />
        <span />
        <span data-extra className="whitespace-nowrap">
          Created by
        </span>
        <span data-extra>Modified</span>
      </div>
      {done.length > 0 && (
        <button
          type="button"
          aria-expanded={showsDone}
          onClick={() => {
            setShowsDone(!showsDone);
            setKeepsDone(true);
          }}
          className="hover:bg-panel2 flex h-10 w-full items-center gap-[9px] rounded-lg px-2.5 font-medium"
        >
          <ColumnIcon id="done" color="var(--color-ok)" size={16} />
          {done.length} done
          <Icon
            name="chevron"
            size={10}
            className={cx('text-muted transition-transform duration-160', showsDone && 'rotate-90')}
          />
        </button>
      )}
      {keepsDone && (
        <div
          className="tk-unfold"
          inert={!showsDone}
          onAnimationEnd={() => setKeepsDone(showsDone)}
        >
          <div className="min-h-0">
            {done.map((t) => (
              <Row key={t.id} ticket={t} {...view} />
            ))}
          </div>
        </div>
      )}
      {/* NOTE: a box for each page, so only the rows that "Show more" adds unfold. */}
      {Array.from({ length: shown / PAGE }, (_, page) => (
        <div key={page} className={cx(page > 0 && 'tk-unfold')}>
          <div className="min-h-0">
            {rows.slice(page * PAGE, (page + 1) * PAGE).map((t) => (
              <Row key={t.id} ticket={t} {...view} />
            ))}
          </div>
        </div>
      ))}
      {rows.length > shown && (
        <button
          type="button"
          title={`${rows.length - shown} more`}
          onClick={() => setShown(shown + PAGE)}
          className="hover:bg-panel2 text-muted mt-1.5 flex h-11 w-full items-center gap-[9px] rounded-lg px-2.5 font-medium"
        >
          <Icon name="down" size={14} className="mx-px" />
          Show more
          {waiting > 0 && (
            <span className="inline-flex items-center gap-1 font-mono text-caption text-(--tk-ask)">
              <Icon name="person" />
              {waiting}
            </span>
          )}
        </button>
      )}
    </section>
  );
}
