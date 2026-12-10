import { useState } from 'react';
import { Link } from 'react-router';
import { useList } from '../api/queries';
import { Empty, Icon, PageHeader } from '../components/ui';
import { ARTIFACT_LABEL, artifactsOf, type ArtifactType } from '../lib/artifacts';
import { ticketKey } from '../lib/board';
import { ago } from '../lib/format';
import { STATION_LABEL } from '../lib/pipeline';

const TYPE_COLOR: Record<ArtifactType, string> = {
  plan: 'var(--color-plan)',
  pr: 'var(--color-run)',
  review: 'var(--color-human)',
  design: 'var(--color-claude)',
  'design-update': 'var(--color-warn)',
};

export function Component() {
  const tickets = useList('tickets');
  const designs = useList('designs');
  const [type, setType] = useState<ArtifactType | null>(null);
  const all = artifactsOf(tickets, designs);
  const rows = type ? all.filter((a) => a.type === type) : all;
  const types = Object.keys(ARTIFACT_LABEL) as ArtifactType[];

  return (
    <>
      <PageHeader
        title="What the factory"
        accent="made."
        lede="Plans, pull requests, review notes and design updates from every run, and the designs the tickets build from."
      />
      <div className="grid gap-3 px-6 pb-8">
        <div role="group" aria-label="Filter by type" className="flex flex-wrap gap-1.5">
          {types.map((t) => (
            <button
              key={t}
              type="button"
              className="chip"
              aria-pressed={type === t}
              onClick={() => setType(type === t ? null : t)}
            >
              <i className="size-1.5 rounded-full" style={{ background: TYPE_COLOR[t] }} />
              {ARTIFACT_LABEL[t]} · {all.filter((a) => a.type === t).length}
            </button>
          ))}
        </div>
        <section aria-label="Artifacts" className="panel overflow-x-auto">
          {rows.length ? (
            <table className="w-full min-w-[760px] border-collapse">
              <thead>
                <tr>
                  <th className="th rounded-tl-xl">Type</th>
                  <th className="th">Artifact</th>
                  <th className="th">Ticket</th>
                  <th className="th">From</th>
                  <th className="th rounded-tr-xl text-right">Updated</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id} className="hover:bg-panel2/60 [&:last-child>td]:border-b-0">
                    <td className="td whitespace-nowrap">
                      <span
                        className="inline-flex items-center gap-1.5 font-mono text-[11px]"
                        style={{ color: TYPE_COLOR[a.type] }}
                      >
                        <i className="size-1.5 rounded-full bg-current" />
                        {ARTIFACT_LABEL[a.type]}
                      </span>
                    </td>
                    <td className="td max-w-0 w-[42%]">
                      {a.url ? (
                        <a
                          href={a.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 font-medium hover:underline"
                        >
                          <span className="truncate">{a.name}</span>
                          <Icon name="arrow" size={11} />
                        </a>
                      ) : (
                        <Link
                          to={`/tickets/${a.ticket.id}#${a.type}`}
                          className="block truncate font-medium hover:underline"
                        >
                          {a.name}
                        </Link>
                      )}
                    </td>
                    <td className="td max-w-0 w-[30%]">
                      <Link
                        to={`/tickets/${a.ticket.id}`}
                        className="text-muted hover:text-ink flex gap-2 text-[12.5px]"
                      >
                        <span className="text-ink font-mono text-[11px] font-medium whitespace-nowrap">
                          {ticketKey(a.ticket)}
                        </span>
                        <span className="truncate">{a.ticket.title}</span>
                      </Link>
                    </td>
                    <td className="td label whitespace-nowrap">
                      {a.station ? `${STATION_LABEL[a.station]} station` : 'linked by a person'}
                    </td>
                    <td className="td label text-right whitespace-nowrap">{ago(a.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-4">
              <Empty>No artifacts yet. They appear as tickets get plans, PRs and reviews.</Empty>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
