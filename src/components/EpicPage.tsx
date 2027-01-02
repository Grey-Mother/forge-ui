import { useArtifact, useCan, useLastError, usePauseEpic } from '../api/queries';
import { isAny, isOpenEpic, isOver, needsPerson } from '../lib/board';
import type { ArtifactSummary, Ticket } from '../api/types';
import { progressOf, progressText } from '../lib/epics';
import { latestPlan, ReadProblem } from './TicketPanel';
import { sectionText } from '../lib/planSections';
import { ArtifactLink } from './ArtifactLink';
import { Icon, StatusBadge } from './ui';
import type { ReactNode } from 'react';
import { money } from '../lib/format';
import { EpicBar } from './EpicsLine';
import { Markdown } from './Markdown';
import { TaskList } from './TaskList';
import { Link } from 'react-router';

function PauseButton({ epic }: { epic: Ticket }): ReactNode {
  const canWrite: boolean = useCan('tickets:write');
  const { set, isSending } = usePauseEpic(epic);
  const toggle = (): void => {
    const pauses: boolean = !epic.parts_paused;
    set(pauses);
  };

  if (!canWrite || !isOpenEpic(epic)) return null;

  return (
    <button type="button" className="tk-btn tk-line" disabled={isSending} onClick={toggle}>
      {epic.parts_paused ? 'Resume' : 'Pause'}
    </button>
  );
}

function Breadcrumb({ name }: { name: string }): ReactNode {
  return (
    <nav aria-label="Breadcrumb" className="label">
      <Link to="/tickets" className="hover:text-ink">
        Tickets
      </Link>{' '}
      / <span className="text-ink font-semibold">{name}</span>
    </nav>
  );
}

function Facts({ epic }: { epic: Ticket }): ReactNode {
  const { cost_usd, needs_person } = progressOf(epic);

  return (
    <>
      {isOver(epic) && <StatusBadge status={epic.status} />}
      <span className="flex items-center gap-2">
        <EpicBar epic={epic} className="w-24" />
        {progressText({ ...epic, parts_paused: false })}
      </span>
      {isAny(needs_person) && <span className="text-(--tk-ask)">{needsPerson(needs_person)}</span>}
      {epic.parts_paused && <span className="text-muted">Paused</span>}
      <span>
        {money(cost_usd)} <span className="text-muted">with its plan</span>
      </span>
    </>
  );
}

interface HeadProps {
  ticket: Ticket;
  plan?: ArtifactSummary;
  actions: ReactNode;
}

function Head({ ticket, plan, actions }: HeadProps): ReactNode {
  return (
    <header className="grid gap-2.5">
      <Breadcrumb name={ticket.key} />
      <h1 className="text-[26px] leading-[1.15] font-semibold tracking-[-0.025em] text-balance [overflow-wrap:anywhere]">
        {ticket.title}
      </h1>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 text-[12.5px]">
        <Facts epic={ticket} />
        {plan && (
          <ArtifactLink artifact={plan} className="tk-btn tk-line">
            <Icon name="plan" size={14} className="text-plan" />
            Open plan
          </ArtifactLink>
        )}
        <PauseButton epic={ticket} />
        {actions}
      </div>
    </header>
  );
}

function Dod({ items }: { items: string[] }): ReactNode {
  return (
    <ul className="grid list-disc gap-1.5 pl-5">
      {items.map((item, i) => (
        <li key={i}>
          <Markdown>{item}</Markdown>
        </li>
      ))}
    </ul>
  );
}

// NOTE: the plan says more of when it is done than the ticket did before it was planned.
function PlannedDod({ plan, dod }: { plan: ArtifactSummary; dod: string[] }): ReactNode {
  const { data, error, isFetching, refetch } = useArtifact(plan.id, plan.modified);
  const lastError: Error | undefined = useLastError(plan.id, error, !!data);
  const failure: Error | undefined = error ?? lastError;
  if (!data && !failure) return <p className="text-muted">Reading the plan…</p>;
  const text: string | undefined = data && sectionText(data.content, 'Done when');
  if (text) return <Markdown>{text}</Markdown>;

  return (
    <>
      {!data && <ReadProblem error={failure} trying={isFetching} retry={() => void refetch()} />}
      <Dod items={dod} />
    </>
  );
}

function Section({ name, children }: { name: string; children: ReactNode }): ReactNode {
  return (
    <section aria-label={name} className="panel">
      <h2 className="label border-line border-b px-4 py-2.5 lowercase">{name}</h2>
      <div className="px-4 py-3 text-body">{children}</div>
    </section>
  );
}

// NOTE: no run flow, which would say that an agent is at work.
export function EpicPage({
  ticket,
  actions,
  children,
}: {
  ticket: Ticket;
  actions: ReactNode;
  children: ReactNode;
}): ReactNode {
  const { parts = [], dod } = ticket;
  const plan: ArtifactSummary | undefined = latestPlan(ticket);

  return (
    <div className="grid grid-cols-1 gap-4 px-6 pt-6 pb-10">
      <Head ticket={ticket} plan={plan} actions={actions} />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="grid grid-cols-1 gap-4">
          <Section name="Tasks">
            <TaskList tasks={parts} />
          </Section>
          <Section name="Done when">
            {plan ? <PlannedDod plan={plan} dod={dod} /> : <Dod items={dod} />}
          </Section>
        </div>
        <div className="grid grid-cols-1 gap-4">{children}</div>
      </div>
    </div>
  );
}
