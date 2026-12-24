import { Link } from 'react-router';
import type { TicketSummary } from '../api/types';
import { STATIONS } from '../api/types';
import { STEP_COLOR, StationBar } from './StationTrack';
import { NeedsPerson } from './GateDialog';
import { Who } from './Who';
import { Empty, RiskBadge, StatusBadge } from './ui';
import { isClosed, isWaitingForChecks } from '../lib/board';
import { ago, ticketTransition } from '../lib/format';
import { STATION_LABEL, STEP_LABEL } from '../lib/pipeline';

/**
 * The board's pipeline view: one row per ticket, with where it stands at each station. A station
 * opens the ticket with that station picked; "needs a person" opens the gate's decision.
 */
export function PipelineTable({
  tickets,
  onDecide,
}: {
  tickets: TicketSummary[];
  onDecide: (ticket: TicketSummary) => void;
}) {
  const live = tickets.filter((t) => t.status !== 'done' && !isClosed(t));
  const shipped = tickets.filter((t) => t.status === 'done');
  const closed = tickets.filter(isClosed);
  // Furthest along first, so the table reads like the line; shipped and closed tickets last.
  const rows = [...live]
    .sort((a, b) => STATIONS.indexOf(b.station) - STATIONS.indexOf(a.station))
    .concat(shipped, closed);

  return (
    <div className="grid gap-3 p-3.5">
      <section aria-label="All tickets by station" className="overflow-x-auto">
        {rows.length ? (
          <table className="w-full min-w-[900px] border-collapse">
            <thead>
              <tr>
                <th className="th rounded-tl-xl">Ticket</th>
                <th className="th">Risk</th>
                <th className="th w-[30%]">
                  <div className="grid min-w-44 grid-cols-5 gap-1">
                    {STATIONS.map((s) => (
                      <span key={s}>{STATION_LABEL[s]}</span>
                    ))}
                  </div>
                </th>
                <th className="th">Status</th>
                <th className="th">Created by</th>
                <th className="th rounded-tr-xl text-right">Changed</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr
                  key={t.id}
                  data-ticket
                  style={{ viewTransitionName: ticketTransition(t.id) }}
                  className="hover:bg-panel2/60 [view-transition-class:ticket] [&:last-child>td]:border-b-0"
                >
                  <td className="td w-[36%] max-w-0">
                    <Link to={`/tickets/${t.id}`} className="block">
                      <span className="block truncate font-semibold">{t.title}</span>
                      <span className="label">{[t.key, ...t.tags].join(' · ')}</span>
                    </Link>
                  </td>
                  <td className="td">
                    <RiskBadge risk={t.risk} />
                  </td>
                  <td className="td">
                    <StationBar ticket={t} href={(s) => `/tickets/${t.id}?station=${s}`} />
                  </td>
                  <td className="td">
                    {t.gate ? (
                      <NeedsPerson kind={t.gate.kind} onDecide={() => onDecide(t)} />
                    ) : (
                      <StatusBadge status={t.status} checking={isWaitingForChecks(t)} />
                    )}
                    <span className="label block">at {t.station}</span>
                  </td>
                  <td className="td">
                    <span className="text-muted text-caption">
                      <Who email={t.user_id} />
                    </span>
                  </td>
                  <td className="td label text-right whitespace-nowrap">{ago(t.modified)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="p-4">
            <Empty>No tickets match</Empty>
          </div>
        )}
      </section>
      <div className="label flex flex-wrap gap-x-4 gap-y-1">
        {(['succeeded', 'running', 'waiting', 'failed', 'pending'] as const).map((s) => (
          <span key={s}>
            <i
              className="mr-1.5 inline-block h-2 w-4 rounded-sm align-middle"
              style={{ background: STEP_COLOR[s], opacity: s === 'succeeded' ? 0.5 : 1 }}
            />
            {STEP_LABEL[s]}
          </span>
        ))}
      </div>
    </div>
  );
}
