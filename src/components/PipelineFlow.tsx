import type { CSSProperties, ReactNode } from 'react';
import type { GateKind, Station, StationRecord, Ticket } from '../api/types';
import { STATIONS } from '../api/types';
import { openable } from '../lib/artifacts';
import { ago, cx } from '../lib/format';
import {
  STATION_LABEL,
  STEP_LABEL,
  stationSteps,
  type Step,
  type StepState,
} from '../lib/pipeline';
import { STEP_COLOR } from './StationTrack';
import { Icon } from './ui';

/** What happens at each station, in a line. */
const DOES: Record<Station, string> = {
  intake: 'The ticket comes in',
  plan: 'Plan agent drafts the plan',
  build: 'Code agent builds and opens PRs',
  review: 'Review agents read the PRs',
  deploy: 'Forge merges and ships',
};

/** The two gates a person may decide, and the station each one opens onto. */
const GATES: Partial<Record<Station, { kind: GateKind; label: string }>> = {
  build: { kind: 'plan_approval', label: 'Plan approval' },
  deploy: { kind: 'code_review', label: 'Code review' },
};

const ACTIVE: StepState[] = ['requested', 'running'];
const STAGGER = 0.14;
const delay = (i: number, extra = 0): CSSProperties => ({
  animationDelay: `${i * STAGGER + extra}s`,
});

type GateState = 'open' | 'passed' | 'skipped' | 'ahead';

function gateState(ticket: Ticket, steps: Step[], i: number): GateState {
  const gate = GATES[STATIONS[i]!]!;
  if (ticket.gate?.kind === gate.kind) return 'open';
  if (steps[i]!.state === 'pending') return 'ahead';
  // NOTE: R0 has no gates, even when its plan ran to pick the repositories.
  if (ticket.risk?.level === 'R0') return 'skipped';
  // NOTE: no plan run means the plan, and its approval, were skipped.
  return gate.kind === 'plan_approval' && steps[i - 1]!.state === 'skipped' ? 'skipped' : 'passed';
}

/** The diamond on the line where a person decides. */
function Gate({
  ticket,
  state,
  kind,
  label,
  onDecide,
}: {
  ticket: Ticket;
  state: GateState;
  kind: GateKind;
  label: string;
  onDecide?: () => void;
}) {
  const color: string =
    state === 'open'
      ? 'var(--color-human)'
      : state === 'passed'
        ? 'var(--color-ok)'
        : 'var(--color-dim)';
  const since: string = state === 'open' && ticket.gate ? ` since ${ago(ticket.gate.created)}` : '';
  const title = `${label}: ${state === 'open' ? `waiting for a person${since}` : state}`;
  // NOTE: an open gate is where a person decides, so it opens the decision.
  const decides: boolean = state === 'open' && !!onDecide;
  const Tag = decides ? 'button' : 'span';
  return (
    <Tag
      {...(decides ? { type: 'button' as const, onClick: onDecide } : { role: 'img' })}
      title={decides ? `${title}. Click to decide.` : title}
      aria-label={decides ? `Decide the ${label.toLowerCase()}` : title}
      data-gate={kind}
      className={cx(
        'flow-pop absolute top-1/2 left-1/2 z-10 grid size-5 -translate-1/2 place-items-center',
        decides && 'cursor-pointer transition-transform hover:scale-125',
      )}
    >
      {state === 'open' && (
        <span
          className="animate-breathe absolute -inset-1.5 rotate-45 rounded-[5px]"
          style={{ boxShadow: `0 0 0 2px color-mix(in srgb, ${color} 40%, transparent)` }}
        />
      )}
      <span
        className="bg-bg absolute inset-0.5 rotate-45 rounded-[4px]"
        style={{
          boxShadow: `inset 0 0 0 1.5px ${color}`,
          background: state === 'open' ? color : undefined,
        }}
      />
      <span
        className="relative text-micro leading-none font-bold"
        style={{ color: state === 'open' ? 'var(--color-bg)' : color }}
      >
        {state === 'passed' ? (
          <Icon name="check" size={9} strokeWidth={2.6} />
        ) : state === 'open' ? (
          '!'
        ) : (
          ''
        )}
      </span>
    </Tag>
  );
}

/** The line into a station: filled once reached, flowing while an agent works there. */
function Connector({
  from,
  to,
  i,
  children,
}: {
  from: Step;
  to: Step;
  i: number;
  children?: ReactNode;
}) {
  const reached: boolean = to.state !== 'pending';
  const active: boolean = ACTIVE.includes(to.state);
  const color: string = active
    ? 'var(--color-claude)'
    : to.state === 'waiting'
      ? 'var(--color-human)'
      : from.state === 'skipped' || to.state === 'skipped'
        ? 'var(--color-dim)'
        : 'var(--color-ok)';
  return (
    // NOTE: above the stations, or a selected one covers half the gate on its edge.
    <span className="absolute top-5 z-10 right-[calc(50%+26px)] left-[calc(-50%+26px)] hidden h-[3px] -translate-y-1/2 @2xl:block">
      <span className="bg-line absolute inset-0 rounded-full" />
      {reached && (
        <span
          className={cx('flow-fill absolute inset-0 rounded-full', active && 'flow-dash')}
          style={{
            ...delay(i, 0.1),
            background: active
              ? `repeating-linear-gradient(90deg, ${color} 0 8px, color-mix(in srgb, ${color} 35%, transparent) 8px 14px)`
              : color,
            opacity: to.state === 'succeeded' || to.state === 'skipped' ? 0.6 : 1,
          }}
        />
      )}
      {active && (
        <span
          className="flow-comet absolute top-1/2 size-2 rounded-full"
          style={{ background: color, boxShadow: `0 0 10px 2px ${color}` }}
        />
      )}
      {children}
    </span>
  );
}

function Node({ step, i, current }: { step: Step; i: number; current: boolean }) {
  const color: string = STEP_COLOR[step.state];
  const active: boolean = ACTIVE.includes(step.state);
  const filled: boolean = !['pending', 'skipped', 'requested'].includes(step.state);
  return (
    <span className="flow-node relative grid size-10 place-items-center" style={delay(i)}>
      {current && (
        <span
          className="animate-breathe absolute -inset-1.5 rounded-full"
          style={{
            boxShadow: `0 0 0 2px color-mix(in srgb, ${color} 40%, transparent), 0 0 24px color-mix(in srgb, ${color} 35%, transparent)`,
          }}
        />
      )}
      {active && (
        <span
          className="absolute -inset-[3px] animate-spin rounded-full [animation-duration:1.4s]"
          style={{
            background: `conic-gradient(from 0deg, transparent 0 60%, ${color})`,
            mask: 'radial-gradient(circle, transparent 62%, #000 64%)',
          }}
        />
      )}
      <span
        className="relative grid size-10 place-items-center rounded-full transition-colors duration-240"
        style={{
          color: filled ? 'var(--color-bg)' : color,
          background: filled ? color : 'var(--color-bg)',
          boxShadow:
            step.state === 'skipped'
              ? `inset 0 0 0 1.5px ${color}`
              : `inset 0 0 0 2px ${color}, var(--shadow-card)`,
          outline: step.state === 'skipped' ? `1.5px dashed ${color}` : undefined,
          outlineOffset: -1.5,
        }}
      >
        {step.state === 'succeeded' && <Icon name="check" size={16} strokeWidth={2.2} />}
        {(step.state === 'failed' || step.state === 'cancelled') && (
          <Icon name="close" size={15} strokeWidth={2.2} />
        )}
        {active && <Icon name="spark" size={14} className="animate-spin [animation-duration:3s]" />}
        {step.state === 'waiting' && (
          <span className="text-subtitle leading-none font-semibold">!</span>
        )}
        {step.state === 'incomplete' && (
          <span className="text-subtitle leading-none font-semibold">~</span>
        )}
        {step.state === 'pending' && (
          <span className="text-soft font-mono text-micro">{i + 1}</span>
        )}
      </span>
    </span>
  );
}

/** One dot per run, coloured by how it went. */
function Attempts({ runs }: { runs: StationRecord[] }) {
  if (!runs.length) return null;
  return (
    <span
      className="flex items-center justify-center gap-1"
      aria-label={`${runs.length} run${runs.length === 1 ? '' : 's'}`}
    >
      {runs.map((r) => (
        <i
          key={r.id}
          title={`Attempt ${r.attempt}: ${r.status}`}
          className={cx('size-1.5 rounded-full', ACTIVE.includes(r.status) && 'animate-breathe')}
          style={{ background: STEP_COLOR[r.status] }}
        />
      ))}
    </span>
  );
}

/** The one fact worth reading under each station. */
function detailOf(ticket: Ticket, step: Step): string {
  const pulls = ticket.pull_requests ?? [];
  if (step.state === 'skipped') return `Skipped for ${ticket.risk?.level ?? 'this risk'}`;
  if (step.state === 'pending') return DOES[step.station];
  switch (step.station) {
    case 'intake':
      return `Opened ${ago(ticket.created)} via ${ticket.origin}`;
    case 'plan': {
      const plans: number = (ticket.artifacts ?? []).filter((a) => a.type === 'plan').length;
      return plans ? `${plans} plan${plans === 1 ? '' : 's'} written` : DOES.plan;
    }
    case 'build':
      return pulls.length
        ? `${pulls.length} PR${pulls.length === 1 ? '' : 's'} opened`
        : DOES.build;
    case 'review':
      return ticket.gate?.kind === 'code_review'
        ? `Waiting for a merge since ${ago(ticket.gate.created)}`
        : DOES.review;
    case 'deploy': {
      const merged: number = pulls.filter((p) => p.merged).length;
      if (pulls.some((p) => p.merge_error)) return 'A merge failed';
      return pulls.length ? `${merged}/${pulls.length} merged` : DOES.deploy;
    }
  }
}

/** What the ticket is doing right now, in a sentence. */
function headline(ticket: Ticket, steps: Step[]): string {
  const at: Step = steps.findLast((s) => s.state !== 'pending') ?? steps[0]!;
  const name: string = STATION_LABEL[at.station];
  switch (ticket.status) {
    case 'done':
      return 'Shipped. Every station is done.';
    case 'ready':
      return 'In the backlog. Start it to send it down the line.';
    case 'waiting':
      if (!ticket.gate) return `${name} needs a person`;
      return `Waiting for ${ticket.gate.kind === 'plan_approval' ? 'plan approval' : 'code review'}, opened ${ago(ticket.gate.created)}`;
    case 'in_progress':
      return `${name} agent at work${at.attempt > 1 ? `, attempt ${at.attempt}` : ''}`;
    default:
      return `Stopped at ${name}: ${STEP_LABEL[at.state]}`;
  }
}

/** The selected station's runs, and what it produced. */
function StationDetail({ ticket, step }: { ticket: Ticket; step: Step }) {
  const runs: StationRecord[] = ticket.stations.filter((r) => r.name === step.station);
  const pulls = ticket.pull_requests ?? [];
  const plans = (ticket.artifacts ?? []).filter((a) => a.type === 'plan');
  const produced: ReactNode[] = [];
  if (step.station === 'plan')
    plans.forEach((a) =>
      produced.push(
        <Produced key={a.id} icon="artifact" href={a.url} label={a.name} meta={ago(a.created)} />,
      ),
    );
  if (step.station === 'build' || step.station === 'deploy')
    pulls.forEach((p) =>
      produced.push(
        <Produced
          key={p.url}
          icon={p.merged ? 'merged' : 'pr'}
          href={p.url}
          label={`${p.repo}#${p.number}`}
          meta={p.merge_error ? `merge failed: ${p.merge_error}` : p.merged ? 'merged' : 'open'}
          bad={!!p.merge_error}
        />,
      ),
    );
  return (
    <div
      key={step.station}
      className="border-line grid animate-pop gap-4 border-t px-5 py-4 md:grid-cols-2"
    >
      <div>
        <h3 className="label mb-2">
          {STATION_LABEL[step.station]} ·{' '}
          {runs.length ? `${runs.length} run${runs.length === 1 ? '' : 's'}` : 'runs'}
        </h3>
        {runs.length ? (
          <ol className="grid gap-1.5">
            {runs.map((run) => (
              <li key={run.id} className="flex items-center gap-2.5 text-body">
                <i
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: STEP_COLOR[run.status] }}
                />
                <span className="tabular-nums">Attempt {run.attempt}</span>
                <span className="font-mono text-caption" style={{ color: STEP_COLOR[run.status] }}>
                  {STEP_LABEL[run.status]}
                </span>
                <span className="label ml-auto truncate" title={run.id}>
                  {run.id}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-soft text-body">
            {step.station === 'intake' || step.station === 'deploy'
              ? 'Forge does this itself, no agent runs here.'
              : 'No runs yet.'}
          </p>
        )}
      </div>
      <div>
        <h3 className="label mb-2">produced</h3>
        {produced.length ? (
          <ul className="grid gap-1.5">{produced}</ul>
        ) : (
          <p className="text-soft text-body">{detailOf(ticket, step)}</p>
        )}
      </div>
    </div>
  );
}

function Produced({
  icon,
  href,
  label,
  meta,
  bad,
}: {
  icon: 'artifact' | 'pr' | 'merged';
  href: string;
  label: string;
  meta: string;
  bad?: boolean;
}) {
  return (
    <li className="flex items-center gap-2 text-body">
      <Icon name={icon} size={13} className="text-muted shrink-0" />
      {/* NOTE: urls are agent output, so only an http(s) one becomes a link. */}
      {openable(href) ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="truncate font-mono text-caption underline-offset-2 hover:underline"
        >
          {label}
        </a>
      ) : (
        <span className="truncate font-mono text-caption">{label}</span>
      )}
      <span className={cx('label ml-auto shrink-0', bad && 'text-bad')}>{meta}</span>
    </li>
  );
}

/**
 * The ticket's trip down the line: five stations, the gates between them, and what each one did.
 * Lines fill in as the page opens; an agent at work shows as a line still flowing.
 */
export function PipelineFlow({
  ticket,
  selected,
  onSelect,
  onDecide,
  footer,
}: {
  ticket: Ticket;
  selected: Station;
  onSelect: (station: Station) => void;
  /** Opens the decision at the ticket's open gate. */
  onDecide?: () => void;
  footer?: ReactNode;
}) {
  const steps: Step[] = stationSteps(ticket);
  const at: number =
    ticket.status === 'done' ? STATIONS.length - 1 : STATIONS.indexOf(ticket.station);
  const doneCount: number = steps.filter(
    (s) => s.state === 'succeeded' || s.state === 'skipped',
  ).length;
  return (
    <section aria-label="Pipeline" className="panel flow overflow-hidden">
      <header className="border-line flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b px-5 py-3">
        <h2 className="label">pipeline</h2>
        <p className="text-body font-semibold">{headline(ticket, steps)}</p>
        <span className="label ml-auto tabular-nums">
          {doneCount}/{STATIONS.length} stations
        </span>
      </header>
      <div className="@container px-3 pt-5 pb-3">
        <ol aria-label="Stations" className="grid gap-1 @2xl:grid-cols-5 @2xl:gap-0">
          {steps.map((step, i) => {
            const runs: StationRecord[] = ticket.stations.filter((r) => r.name === step.station);
            const gate = GATES[step.station];
            const on: boolean = step.station === selected;
            return (
              <li key={step.station} className="relative">
                {i > 0 && (
                  <Connector from={steps[i - 1]!} to={step} i={i}>
                    {gate && (
                      <Gate
                        ticket={ticket}
                        state={gateState(ticket, steps, i)}
                        onDecide={onDecide}
                        {...gate}
                      />
                    )}
                  </Connector>
                )}
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onSelect(step.station)}
                  className={cx(
                    'relative flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-[background-color,box-shadow] duration-160 @2xl:flex-col @2xl:gap-2 @2xl:px-2 @2xl:pt-0 @2xl:pb-3 @2xl:text-center',
                    on
                      ? 'bg-panel2 [box-shadow:inset_0_0_0_1px_var(--color-line)]'
                      : 'hover:bg-panel2/60',
                  )}
                >
                  <Node step={step} i={i} current={i === at && ticket.status !== 'done'} />
                  <span className="flow-pop grid min-w-0 gap-1" style={delay(i, 0.15)}>
                    <span
                      className={cx(
                        'text-body font-semibold',
                        step.state === 'pending' && 'text-soft',
                      )}
                    >
                      {STATION_LABEL[step.station]}
                    </span>
                    <span
                      className="font-mono text-micro"
                      style={{
                        color:
                          step.state === 'pending' ? 'var(--color-soft)' : STEP_COLOR[step.state],
                      }}
                    >
                      {STEP_LABEL[step.state]}
                      {step.attempt > 1 && ` · try ${step.attempt}`}
                    </span>
                    <Attempts runs={runs} />
                    <span className="text-muted text-caption leading-snug text-balance">
                      {detailOf(ticket, step)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
      <StationDetail ticket={ticket} step={steps[STATIONS.indexOf(selected)]!} />
      {footer}
    </section>
  );
}
