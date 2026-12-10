import { Link } from 'react-router';
import { useTickets } from '../api/queries';
import type { Station, TicketSummary } from '../api/types';
import { STATIONS } from '../api/types';
import { STEP_COLOR, StationBar } from '../components/StationTrack';
import { Avatar, Empty, PageHeader, RiskBadge, Stat, StatusBadge } from '../components/ui';
import { isClosed } from '../lib/board';
import { ago } from '../lib/format';
import { STATION_LABEL, STEP_LABEL, currentStep } from '../lib/pipeline';

const STATION_NOTE: Record<Station, string> = {
  intake: 'Submitted, not started',
  plan: 'Plan agent drafts, a person approves',
  build: 'Code agent builds, opens the PR',
  review: 'Review agents read, a person merges',
  deploy: 'Merged',
};
const LANE_SIZE = 6;

function Lane({ station, tickets }: { station: Station; tickets: TicketSummary[] }) {
  const working = tickets.filter((t) => t.status === 'in_progress').length;
  const waiting = tickets.filter((t) => t.status === 'waiting').length;
  return (
    <section
      aria-label={`${STATION_LABEL[station]} station`}
      className="border-line flex min-w-0 flex-col gap-2 border-r p-3 last:border-r-0"
    >
      <header>
        <div className="flex items-baseline gap-2">
          <h3 className="text-sm font-medium">{STATION_LABEL[station]}</h3>
          <span className="label tabular-nums">{tickets.length}</span>
        </div>
        <p className="label mt-0.5">{STATION_NOTE[station]}</p>
        <p className="mt-1 flex min-h-4 gap-2 font-mono text-[11px]">
          {working > 0 && <span className="text-claude">{working} running</span>}
          {waiting > 0 && <span className="text-human">{waiting} need a person</span>}
        </p>
      </header>
      <ul className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5">
        {tickets.slice(0, LANE_SIZE).map((t) => {
          const { state } = currentStep(t);
          return (
            <li key={t.id}>
              <Link
                to={`/tickets/${t.id}`}
                title={`${t.title} · ${STEP_LABEL[state]}`}
                className="bg-panel2 hover:shadow-card flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5"
              >
                <i
                  className={`size-2 shrink-0 rounded-full ${state === 'running' ? 'animate-breathe' : ''}`}
                  style={{
                    background: station === 'intake' ? 'var(--color-soft)' : STEP_COLOR[state],
                  }}
                />
                <span className="shrink-0 font-mono text-[11px] font-medium whitespace-nowrap">
                  {t.key}
                </span>
                <span className="text-muted min-w-0 truncate text-[12.5px]">{t.title}</span>
                <span className="ml-auto">
                  <Avatar name={t.user_id} size={18} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {tickets.length > LANE_SIZE && (
        <span className="label">+ {tickets.length - LANE_SIZE} more below</span>
      )}
      {!tickets.length && <span className="label py-2">empty</span>}
    </section>
  );
}

export function Component() {
  const tickets = useTickets();
  const live = tickets.filter((t) => t.status !== 'done' && !isClosed(t));
  const shipped = tickets.filter((t) => t.status === 'done');
  const closed = tickets.filter(isClosed);
  const at = (s: Station) => (s === 'deploy' ? shipped : live.filter((t) => t.station === s));
  // Furthest along first, so the table reads like the line; shipped and closed tickets last.
  const rows = [...live]
    .sort((a, b) => STATIONS.indexOf(b.station) - STATIONS.indexOf(a.station))
    .concat(shipped, closed);

  return (
    <>
      <PageHeader
        title="Factory"
        accent="floor."
        lede="Every ticket in forge and the station it is at. Forge moves them; this page refreshes every few seconds."
      />
      <div className="grid gap-4 px-6 pb-8">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="in the factory" value={live.length} />
          <Stat
            label="agents working"
            value={live.filter((t) => t.status === 'in_progress').length}
            tone="var(--color-claude)"
          />
          <Stat
            label="need a person"
            value={live.filter((t) => t.status === 'waiting').length}
            tone="var(--color-human)"
          />
          <Stat label="shipped" value={shipped.length} tone="var(--color-ok)" />
        </div>

        <section aria-label="Stations" className="panel overflow-x-auto">
          <div className="grid min-w-[980px] grid-cols-5">
            {STATIONS.map((s) => (
              <Lane key={s} station={s} tickets={at(s)} />
            ))}
          </div>
        </section>

        <section aria-label="All tickets by station" className="panel overflow-x-auto">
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
                  <th className="th">Owner</th>
                  <th className="th rounded-tr-xl text-right">Changed</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={t.id} className="hover:bg-panel2/60 [&:last-child>td]:border-b-0">
                    <td className="td w-[36%] max-w-0">
                      <Link to={`/tickets/${t.id}`} className="block">
                        <span className="block truncate font-medium">{t.title}</span>
                        <span className="label">{[t.key, ...t.tags].join(' · ')}</span>
                      </Link>
                    </td>
                    <td className="td">
                      <RiskBadge risk={t.risk} />
                    </td>
                    <td className="td">
                      <StationBar ticket={t} />
                    </td>
                    <td className="td">
                      <StatusBadge status={t.status} />
                      <span className="label block">at {t.station}</span>
                    </td>
                    <td className="td">
                      <span className="text-muted flex items-center gap-1.5 text-[12.5px]">
                        <Avatar name={t.user_id} size={20} />
                        {t.user_id}
                      </span>
                    </td>
                    <td className="td label text-right whitespace-nowrap">{ago(t.modified)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-4">
              <Empty>No tickets in forge yet</Empty>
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
    </>
  );
}
