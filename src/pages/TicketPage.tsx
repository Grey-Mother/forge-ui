import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useList } from '../api/queries';
import { Markdown } from '../components/Markdown';
import { STEP_COLOR, StationTrack } from '../components/StationTrack';
import { useTicketDialogs } from '../components/useTicketDialogs';
import {
  Avatar,
  Empty,
  Icon,
  PartTag,
  PriorityTag,
  RiskBadge,
  StatusBadge,
} from '../components/ui';
import {
  columnName,
  httpsUrl,
  planCost,
  prNumber,
  refLabel,
  refsOf,
  ticketKey,
  urlPath,
} from '../lib/board';
import { ago, plural } from '../lib/format';
import { STATION_LABEL, STEP_LABEL } from '../lib/pipeline';

function Section({
  id,
  title,
  action,
  children,
}: {
  id?: string;
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-label={title} className="panel scroll-mt-4">
      <header className="border-line flex min-h-11 items-center justify-between gap-2 border-b px-4 py-1.5">
        <h2 className="label">{title}</h2>
        {action}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Component() {
  const { id } = useParams();
  const tickets = useList('tickets');
  const designs = useList('designs');
  const parts = useList('parts');
  const comments = useList('planComments');
  const { openTicket, openPlan, dialogs } = useTicketDialogs();
  const ticket = tickets.find((t) => t.id === id);

  if (!ticket)
    return (
      <div className="grid gap-3 p-6">
        <Empty>This ticket does not exist. It may have been deleted.</Empty>
        <Link to="/tickets" className="btn mx-auto">
          All tickets
        </Link>
      </div>
    );

  const key = ticketKey(ticket);
  const pr = httpsUrl(ticket.pr);
  const refs = refsOf(ticket);
  const open = comments.filter((c) => c.ticket === ticket.id && !c.resolved).length;
  const cost = planCost(ticket);
  const facts: [string, ReactNode][] = [
    ['status', <StatusBadge key="s" status={ticket.status} />],
    ['station', STATION_LABEL[ticket.station]],
    ['board column', columnName(ticket.col)],
    ['risk', <RiskBadge key="r" risk={ticket.risk} />],
    ['priority', ticket.prio ? <PriorityTag key="p" prio={ticket.prio} /> : '—'],
    [
      'owner',
      <span key="o" className="inline-flex items-center gap-1.5">
        <Avatar name={ticket.who} size={18} />
        {ticket.who || 'Unassigned'}
        {ticket.claude && ticket.col === 'doing' && (
          <span className="text-claude">with Claude</span>
        )}
      </span>,
    ],
    [
      'part',
      <PartTag
        key="pt"
        name={ticket.part}
        color={parts.find((p) => p.name === ticket.part)?.color}
      />,
    ],
    ['created', new Date(ticket.createdAt).toLocaleDateString(undefined, { dateStyle: 'medium' })],
    ['updated', ago(ticket.updatedAt)],
    ...(cost ? ([['estimated build', `≈ ${cost}`]] as [string, ReactNode][]) : []),
  ];

  return (
    <>
      <header className="px-6 pt-6 pb-4">
        <nav aria-label="Breadcrumb" className="label mb-2 flex gap-1.5">
          <Link to="/tickets" className="hover:text-ink">
            Tickets
          </Link>
          <span>/</span>
          <span className="text-ink">{key || 'ticket'}</span>
        </nav>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="max-w-[60ch] text-[22px] leading-tight font-medium tracking-tight text-balance">
            {ticket.title}
          </h1>
          <div className="flex flex-wrap gap-2">
            {pr && (
              <a href={pr} target="_blank" rel="noopener noreferrer" className="btn">
                PR{prNumber(pr) ? ` #${prNumber(pr)}` : ''}
                <Icon name="arrow" size={12} />
              </a>
            )}
            {(ticket.plan || ticket.col === 'plan') && (
              <button type="button" className="btn" onClick={() => openPlan(ticket.id)}>
                <Icon name="comment" />
                {ticket.col === 'plan' && ticket.plan ? 'Review plan' : 'Plan & comments'}
                {open > 0 && <span className="text-claude font-mono text-[11px]">{open}</span>}
              </button>
            )}
            <button type="button" className="btn btn-pri" onClick={() => openTicket({ ticket })}>
              Edit
            </button>
          </div>
        </div>
      </header>

      <div className="grid gap-4 px-6 pb-10">
        <section aria-label="Pipeline" className="panel px-4 pt-6 pb-5">
          <StationTrack ticket={ticket} />
        </section>

        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="grid gap-4">
            <Section title="description">
              {ticket.desc ? (
                <Markdown>{ticket.desc}</Markdown>
              ) : (
                <span className="label">No description.</span>
              )}
            </Section>
            {ticket.plan && (
              <Section
                id="plan"
                title={`plan${ticket.approved ? ' · approved' : ''}${open ? ` · ${plural(open, 'open comment')}` : ''}`}
                action={
                  <button type="button" className="btn-ghost" onClick={() => openPlan(ticket.id)}>
                    Comment on it
                  </button>
                }
              >
                <Markdown>{ticket.plan}</Markdown>
              </Section>
            )}
            {ticket.review && (
              <Section id="review" title="review agent notes">
                <Markdown>{ticket.review}</Markdown>
              </Section>
            )}
            {ticket.designUpdate && (
              <Section
                id="design-update"
                title={`design update · ${ticket.designApplied ? 'applied' : 'pending: apply after the PR merges'}`}
              >
                <Markdown>{ticket.designUpdate}</Markdown>
              </Section>
            )}
          </div>

          <div className="grid gap-4">
            <Section title="details">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2.5 text-[13px]">
                {facts.map(([label, value]) => (
                  <div key={label} className="contents">
                    <dt className="label pt-0.5">{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </Section>
            <Section title={`runs · ${ticket.stations.length}`}>
              {ticket.stations.length ? (
                <ol className="grid gap-0">
                  {ticket.stations.map((run, i) => {
                    const waiting =
                      run.status === 'succeeded' &&
                      ticket.status === 'waiting' &&
                      i === ticket.stations.length - 1;
                    const color = waiting ? STEP_COLOR.waiting : STEP_COLOR[run.status];
                    return (
                      <li key={run.id} className="relative flex gap-3 pb-4 last:pb-0">
                        {i < ticket.stations.length - 1 && (
                          <span
                            aria-hidden="true"
                            className="bg-line absolute top-3 bottom-0 left-[5px] w-px"
                          />
                        )}
                        <i
                          className={`relative mt-1 size-[11px] shrink-0 rounded-full ${run.status === 'running' || run.status === 'requested' ? 'animate-breathe' : ''}`}
                          style={{ background: color }}
                        />
                        <div className="text-[13px]">
                          <div className="font-medium">
                            {STATION_LABEL[run.name]}{' '}
                            <span className="label">attempt {run.attempt}</span>
                          </div>
                          <div className="font-mono text-[11px]" style={{ color }}>
                            {waiting ? `succeeded · ${STEP_LABEL.waiting}` : run.status}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <span className="label">No runs yet: intake runs no agent.</span>
              )}
            </Section>
            <Section title={`designs · ${refs.length}`}>
              {refs.length ? (
                <ul className="grid gap-2">
                  {refs.map((url) => (
                    <li key={url}>
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group block"
                      >
                        <span className="flex items-center gap-1 text-[13px] font-medium group-hover:underline">
                          {designs.find((d) => d.url === url)?.name ?? refLabel(url)}
                          <Icon name="arrow" size={11} />
                        </span>
                        <span className="label block truncate">{urlPath(url)}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="label">No designs linked.</span>
              )}
            </Section>
          </div>
        </div>
      </div>
      {dialogs}
    </>
  );
}
