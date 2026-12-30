import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useNameOf } from '../api/queries';
import type { Gate, GateKind, Ticket } from '../api/types';
import { Block } from './Block';
import { ago, cx, plural } from '../lib/format';
import * as Insights from '../lib/insights';
import { useNow } from '../lib/now';
import { isAgentRun } from '../lib/passes';
import { STATION_LABEL } from '../lib/pipeline';

const EVENTS_SHOWN: number = 5;
const WORKING_SHOWN: number = 3;
const TICK_MS: number = 1000;

const ROW: string =
  'hover:bg-panel2 -mx-3 flex min-h-9.5 items-center gap-3 rounded-[10px] px-3 py-1';

function TicketRow({ ticket, children }: { ticket: Ticket; children: ReactNode }) {
  return (
    <li className="animate-pop">
      <Link to={`/tickets/${ticket.id}`} className={ROW}>
        {children}
      </Link>
    </li>
  );
}

const Nothing = ({ children }: { children: ReactNode }) => (
  <p className="text-muted mt-2">{children}</p>
);

/** Counts up while an agent works. */
function Timer({ since }: { since: string }) {
  const now: number = useNow(TICK_MS);
  const s: number = Math.max(0, Math.floor((now - Date.parse(since)) / TICK_MS));
  const two = (n: number): string => String(n).padStart(2, '0');
  const [h, m] = [Math.floor(s / 3600), Math.floor(s / 60) % 60];
  return <>{h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`}</>;
}

/** The tickets an agent has now. `isPending`: they are not all read yet. */
export function WorkingNow({ tickets, isPending }: { tickets: Ticket[]; isPending: boolean }) {
  const working = tickets.flatMap((ticket) => {
    const run = Insights.runNow(ticket);
    return run ? { ticket, run } : [];
  });
  return (
    <Block title="Working now" aside={working.length ? plural(working.length, 'agent') : undefined}>
      {!working.length && !isPending && <Nothing>No agent is working.</Nothing>}
      <ul className="mt-1">
        {working.slice(0, WORKING_SHOWN).map(({ ticket, run }) => (
          <TicketRow key={ticket.id} ticket={ticket}>
            <i
              className={cx(
                'bg-claude size-2 flex-none rounded-full',
                run.status === 'running' ? 'animate-pulse' : 'opacity-40',
              )}
            />
            <span title={ticket.title} className="min-w-0 flex-1 truncate font-medium">
              {ticket.title}
            </span>
            <span className="text-muted flex-none tabular-nums">
              {STATION_LABEL[run.station]}{' '}
              {run.started ? <Timer since={run.started} /> : 'starting'}
            </span>
          </TicketRow>
        ))}
      </ul>
    </Block>
  );
}

const ENDS = [
  { key: 'passed', label: 'Went on', color: 'bg-ok' },
  { key: 'sentBack', label: 'Sent back', color: 'bg-human' },
  { key: 'failed', label: 'Failed', color: 'bg-bad' },
] as const;

/** How the runs of each station ended. */
export function RunEnds({ tickets }: { tickets: Ticket[] }) {
  const outcomes = Insights.outcomesOf(tickets);
  const most: number = Math.max(1, ...outcomes.map((o) => o.passed + o.sentBack + o.failed));
  return (
    <Block title="How runs end">
      <ul className="mt-2">
        {outcomes.map((o) => (
          <li key={o.station} className="flex h-9 items-center gap-3">
            <span className="w-14 flex-none">{STATION_LABEL[o.station]}</span>
            <span className="flex min-w-0 flex-1 gap-0.5">
              {ENDS.map(
                ({ key, label, color }) =>
                  o[key] > 0 && (
                    <span
                      key={key}
                      title={`${label}: ${o[key]}`}
                      className={cx('h-3 rounded-[3px]', color)}
                      style={{ width: `${(o[key] / most) * 100}%` }}
                    />
                  ),
              )}
            </span>
            <span className="text-muted flex-none tabular-nums">
              <span className="sr-only">
                {ENDS.map(({ key, label }) => `${label} ${o[key]}`).join(', ')}, of{' '}
              </span>
              {plural(o.passed + o.sentBack + o.failed, 'run')}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-muted mt-auto flex flex-wrap gap-x-4 gap-y-1 pt-3 text-caption">
        {ENDS.map(({ key, label, color }) => (
          <span key={key} className="flex items-center gap-1.5">
            <i className={cx('size-2 rounded-[2px]', color)} />
            {label}
          </span>
        ))}
      </p>
    </Block>
  );
}

const THING: Record<GateKind, string> = {
  plan_approval: 'the plan',
  ui_check: 'the screens',
  code_review: 'the code',
  budget: 'more budget',
};
const DID: Record<Gate['status'], string> = {
  approved: 'approved',
  rejected: 'rejected',
  changes_requested: 'asked for changes to',
  open: 'was asked about',
};

/** An event in words, and the colour of its dot. */
function tell(event: Insights.FeedEvent, nameOf: (email: string) => string): [string, string] {
  const who = (by?: string): string => (by ? nameOf(by) : 'Someone');
  if (event.what === 'opened') return [`${who(event.by)} opened`, 'bg-dim'];
  if (event.what === 'shipped') return ['Shipped', 'bg-ok'];
  if (event.what === 'run' && !isAgentRun(event))
    return event.ok ? ['Posted to Slack', 'bg-ok'] : ['Could not post to Slack', 'bg-bad'];
  if (event.what === 'run')
    return event.ok
      ? [`${STATION_LABEL[event.station]} finished`, 'bg-claude']
      : [`${STATION_LABEL[event.station]} failed`, 'bg-bad'];
  return [`${who(event.by)} ${DID[event.decision]} ${THING[event.kind]}`, 'bg-human'];
}

/** What happened last, on every ticket. A new event drops in at the top. */
export function LiveFeed({ tickets }: { tickets: Ticket[] }) {
  const nameOf = useNameOf();
  return (
    <Block title="Live feed" className="md:col-span-2">
      <ul className="mt-1">
        {Insights.feedOf(tickets)
          .slice(0, EVENTS_SHOWN)
          .map((event) => {
            const [text, color] = tell(event, nameOf);
            return (
              <TicketRow key={event.id} ticket={event.ticket}>
                <i className={cx('size-2 flex-none rounded-full', color)} />
                <span className="flex min-w-0 flex-1 gap-x-2 max-sm:flex-col">
                  <span className="flex-none">{text}</span>
                  <span className="text-muted min-w-0 truncate">{event.ticket.title}</span>
                </span>
                <span className="text-muted flex-none tabular-nums">{ago(event.at)}</span>
              </TicketRow>
            );
          })}
      </ul>
    </Block>
  );
}
