import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useDeleteTicket, useTicket } from '../api/queries';
import { Markdown } from '../components/Markdown';
import { NotInForge } from '../components/NotInForge';
import { StationTrack } from '../components/StationTrack';
import { Avatar, PriorityTag, RiskBadge, StatusBadge, Tag } from '../components/ui';
import { STATION_LABEL } from '../lib/pipeline';
import { toast } from '../lib/toast';
import type { RunStatus } from '../api/types';

const RUN_COLOR: Record<RunStatus, string> = {
  requested: 'var(--color-claude)',
  running: 'var(--color-claude)',
  succeeded: 'var(--color-ok)',
  incomplete: 'var(--color-warn)',
  failed: 'var(--color-bad)',
};
const date = (iso: string) => new Date(iso).toLocaleString();

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] items-baseline gap-3">
      <dt className="label">{label}</dt>
      <dd className="min-w-0 text-[13px] [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

export function Component() {
  const { id = '' } = useParams();
  const ticket = useTicket(id);
  const remove = useDeleteTicket();
  const navigate = useNavigate();
  const [armed, setArmed] = useState(false);

  const onDelete = () => {
    if (!armed) return setArmed(true);
    remove.mutate(ticket.id, {
      onSuccess: () => {
        toast(`${ticket.key} deleted.`);
        void navigate('/');
      },
    });
  };

  return (
    <div className="grid gap-4 px-6 pt-6 pb-10">
      <header className="grid gap-2">
        <nav aria-label="Breadcrumb" className="label">
          <Link to="/tickets" className="hover:text-ink">
            Tickets
          </Link>{' '}
          / <span className="text-ink font-medium">{ticket.key}</span>
        </nav>
        <h1 className="text-[22px] leading-tight font-medium tracking-tight text-balance">
          {ticket.title}
        </h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <StatusBadge status={ticket.status} />
          <span className="label">at {STATION_LABEL[ticket.station].toLowerCase()}</span>
          <PriorityTag prio={ticket.priority} />
          {ticket.tags.map((tag) => (
            <Tag key={tag} name={tag} />
          ))}
          <button
            type="button"
            data-armed={armed}
            disabled={remove.isPending}
            onClick={onDelete}
            onBlur={() => setArmed(false)}
            className="btn btn-sm btn-danger ml-auto"
          >
            {armed ? 'Click again to delete for good' : 'Delete'}
          </button>
        </div>
      </header>

      <section aria-label="Stations" className="panel px-4 py-5">
        <StationTrack ticket={ticket} />
      </section>

      {ticket.status === 'waiting' && (
        <section
          aria-label="Needs a person"
          className="border-human/40 bg-human/8 rounded-xl border px-4 py-3 text-[13px]"
        >
          <h2 className="text-human font-medium">This ticket needs a person</h2>
          <p className="text-muted mt-1 max-w-[80ch]">
            Forge is waiting at {ticket.station}: for a decision on its{' '}
            {ticket.station === 'plan' ? 'plan' : 'pull request'}, or because its runs failed. It
            cannot say which yet, and the decision cannot be made here: the gate endpoints are not
            built (see below).
          </p>
        </section>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid gap-4">
          <section aria-label="Description" className="panel">
            <h2 className="label border-line border-b px-4 py-2.5">description</h2>
            <Markdown className="px-4 py-3.5">{ticket.description}</Markdown>
          </section>
          <section aria-label="Done when" className="panel">
            <h2 className="label border-line border-b px-4 py-2.5">done when</h2>
            <ul className="grid gap-1.5 px-4 py-3.5 text-[13.5px]">
              {ticket.dod.map((item, i) => (
                <li key={i} className="flex gap-2.5">
                  <i className="border-dim mt-1 size-3 shrink-0 rounded-sm border" />
                  <Markdown>{item}</Markdown>
                </li>
              ))}
            </ul>
          </section>
          <section aria-label="Runs" className="panel overflow-x-auto">
            <h2 className="label border-line border-b px-4 py-2.5">
              runs · one per attempt of a station
            </h2>
            {ticket.stations.length ? (
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="th">Station</th>
                    <th className="th">Attempt</th>
                    <th className="th">Status</th>
                    <th className="th">Run id</th>
                  </tr>
                </thead>
                <tbody>
                  {ticket.stations.map((run) => (
                    <tr key={run.id} className="[&:last-child>td]:border-b-0">
                      <td className="td font-medium">{STATION_LABEL[run.name]}</td>
                      <td className="td tabular-nums">{run.attempt}</td>
                      <td className="td">
                        <span
                          className="inline-flex items-center gap-1.5 font-mono text-[12px]"
                          style={{ color: RUN_COLOR[run.status] }}
                        >
                          <i className="size-1.5 rounded-full bg-current" />
                          {run.status}
                        </span>
                      </td>
                      <td className="td label">{run.id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="label px-4 py-3.5">
                No runs yet: no agent has been asked to work on it.
              </p>
            )}
          </section>
        </div>

        <div className="grid gap-4">
          <section aria-label="Details" className="panel">
            <h2 className="label border-line border-b px-4 py-2.5">details</h2>
            <dl className="grid gap-2.5 px-4 py-3.5">
              <Row label="owner">
                <span className="flex items-center gap-1.5">
                  <Avatar name={ticket.user_id} size={18} />
                  {ticket.user_id}
                </span>
              </Row>
              <Row label="repositories">
                {ticket.repositories.map((repo) => (
                  <a
                    key={repo}
                    href={`https://github.com/${repo}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block font-mono text-[12px] underline-offset-2 hover:underline"
                  >
                    {repo}
                  </a>
                ))}
              </Row>
              <Row label="risk">
                <RiskBadge risk={ticket.risk} />
                {ticket.risk?.reason && (
                  <span className="text-muted ml-2">{ticket.risk.reason}</span>
                )}
              </Row>
              <Row label="type">{ticket.type}</Row>
              <Row label="origin">{ticket.origin}</Row>
              <Row label="auto approve">{ticket.auto_approve ? 'yes' : 'no'}</Row>
              <Row label="config">{ticket.config_version ?? 'not pinned'}</Row>
              <Row label="created">{date(ticket.created)}</Row>
              <Row label="changed">{date(ticket.modified)}</Row>
              <Row label="id">
                <span className="label">{ticket.id}</span>
              </Row>
            </dl>
          </section>
          <NotInForge
            title="Not in forge yet"
            gaps={[
              {
                what: 'Deciding a gate',
                needs: (
                  <>
                    A <code>gate</code> field on the ticket, and <code>GET</code> and{' '}
                    <code>PATCH /v1/gates/{'{id}'}</code> (GM-025).
                  </>
                ),
              },
              {
                what: 'Plan and review notes',
                needs: (
                  <>
                    The run&apos;s <code>output</code>, <code>reason</code> and times on the station
                    record.
                  </>
                ),
              },
              {
                what: 'Pull requests',
                needs: (
                  <>
                    A <code>pull_requests</code> table and field (GM-025).
                  </>
                ),
              },
              {
                what: 'Artifacts on a ticket',
                needs: (
                  <>
                    Artifacts exist, but nothing links one to a ticket: a{' '}
                    <code>ticket_artifacts</code> table and an <code>artifacts</code> field
                    (GM-020).
                  </>
                ),
              },
              {
                what: 'Plan comments',
                needs: (
                  <>
                    Only a gate&apos;s <code>comment</code> is planned; line comments need a{' '}
                    <code>plan_comments</code> table and endpoints.
                  </>
                ),
              },
              {
                what: 'Edit and cancel',
                needs: (
                  <>
                    <code>PATCH /v1/tickets/{'{id}'}</code> and a cancel action (GM-026).
                  </>
                ),
              },
            ]}
          />
        </div>
      </div>
    </div>
  );
}
