import { Link } from 'react-router';
import { useList } from '../api/queries';
import type { Station, Ticket } from '../api/types';
import { STATIONS } from '../api/types';
import { STEP_COLOR, StationBar } from '../components/StationTrack';
import { Avatar, Empty, PageHeader, RiskBadge, Stat, StatusBadge } from '../components/ui';
import { ticketKey } from '../lib/board';
import { ago } from '../lib/format';
import { STATION_LABEL, STEP_LABEL, stationSteps } from '../lib/pipeline';

const STATION_NOTE: Record<Station, string> = {
  intake: 'Submitted, not started',
  plan: 'Plan agent drafts, a person approves',
  build: 'Code agent builds, opens the PR',
  review: 'Review agents read, a person merges',
  deploy: 'Merged and rolled out',
};

const stepAt = (t: Ticket) => stationSteps(t).find((s) => s.station === t.station)!;

function Lane({ station, tickets }: { station: Station; tickets: Ticket[] }) {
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
          {working > 0 && station !== 'intake' && (
            <span className="text-claude">{working} running</span>
          )}
          {waiting > 0 && <span className="text-human">{waiting} waiting</span>}
        </p>
      </header>
      <ul className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5">
        {tickets.slice(0, 6).map((t) => {
          const step = stepAt(t);
          return (
            <li key={t.id}>
              <Link
                to={`/tickets/${t.id}`}
                title={`${t.title} · ${STEP_LABEL[step.state]}`}
                className="bg-panel2 hover:shadow-card flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5"
              >
                <i
                  className={`size-2 shrink-0 rounded-full ${step.state === 'running' || step.state === 'requested' ? 'animate-breathe' : ''}`}
                  style={{
                    background: station === 'intake' ? 'var(--color-soft)' : STEP_COLOR[step.state],
                  }}
                />
                <span className="shrink-0 font-mono text-[11px] font-medium whitespace-nowrap">
                  {ticketKey(t) || '—'}
                </span>
                <span className="text-muted min-w-0 truncate text-[12.5px]">{t.title}</span>
                <span className="ml-auto">
                  <Avatar name={t.who} size={18} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {tickets.length > 6 && <span className="label">+ {tickets.length - 6} more below</span>}
      {!tickets.length && <span className="label py-2">empty</span>}
    </section>
  );
}

export function Component() {
  const tickets = useList('tickets');
  const live = tickets.filter((t) => t.status !== 'done');
  const byStation = (s: Station) =>
    tickets.filter((t) => t.station === s).sort((a, b) => b.updatedAt - a.updatedAt);
  // Furthest along first, so the floor reads right to left like the line itself.
  const rows = [...live]
    .sort(
      (a, b) =>
        STATIONS.indexOf(b.station) - STATIONS.indexOf(a.station) || b.updatedAt - a.updatedAt,
    )
    .concat(byStation('deploy'));

  return (
    <>
      <PageHeader
        title="Factory"
        accent="floor."
        lede="Every ticket in the factory, the station it is at, and the state of each station's latest run."
      />
      <div className="grid gap-4 px-6 pb-8">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="in the factory" value={live.length} />
          <Stat
            label="agents working"
            value={live.filter((t) => t.status === 'in_progress' && t.station !== 'intake').length}
            tone="var(--color-claude)"
          />
          <Stat
            label="waiting for a person"
            value={live.filter((t) => t.status === 'waiting').length}
            tone="var(--color-human)"
          />
          <Stat label="shipped" value={tickets.length - live.length} tone="var(--color-ok)" />
        </div>

        <section aria-label="Stations" className="panel overflow-x-auto">
          <div className="grid min-w-[980px] grid-cols-5">
            {STATIONS.map((s) => (
              <Lane key={s} station={s} tickets={byStation(s)} />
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
                  <th className="th rounded-tr-xl text-right">Updated</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => {
                  const step = stepAt(t);
                  return (
                    <tr key={t.id} className="hover:bg-panel2/60 [&:last-child>td]:border-b-0">
                      <td className="td max-w-0 w-[36%]">
                        <Link to={`/tickets/${t.id}`} className="block">
                          <span className="block truncate font-medium">{t.title}</span>
                          <span className="label">
                            {[ticketKey(t), t.part].filter(Boolean).join(' · ')}
                          </span>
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
                        {t.status !== 'done' && t.station !== 'intake' && (
                          <span className="label block">
                            {STATION_LABEL[t.station].toLowerCase()} · {STEP_LABEL[step.state]}
                            {step.attempt > 1 && ` · attempt ${step.attempt}`}
                          </span>
                        )}
                      </td>
                      <td className="td">
                        <span className="text-muted flex items-center gap-1.5 text-[12.5px]">
                          <Avatar name={t.who} size={20} />
                          {t.who || 'Unassigned'}
                        </span>
                      </td>
                      <td className="td label text-right whitespace-nowrap">{ago(t.updatedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="p-4">
              <Empty>No tickets yet</Empty>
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
