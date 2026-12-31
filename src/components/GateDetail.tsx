import type { Gate, GateDecision, PullRequest, PullRequestKey, Ticket } from '../api/types';
import { planOutcome, wroteTasks, type PlanOutcome } from '../lib/planOutcome';
import { GATE_AFTER, type PassNode } from '../lib/passes';
import { ago, dateTime, duration } from '../lib/format';
import { GATE_LABEL, isUiCheck } from '../lib/pipeline';
import { useNameOf, useRuns } from '../api/queries';
import type { Run, RunSummary } from '../api/types';
import { isSamePull, pullName } from '../lib/board';
import { Fragment, type ReactNode } from 'react';
import { Detail, OutLink } from './RunDetail';
import { Markdown } from './Markdown';
import { Avatar } from './ui';

/** How a gate stands, in words and in its colour. */
export const GATE_STATUS: Record<Gate['status'], { says: string; color: string }> = {
  open: { says: 'needs a person', color: 'var(--color-human)' },
  approved: { says: 'approved', color: 'var(--color-ok)' },
  changes_requested: { says: 'changes requested', color: 'var(--color-warn)' },
  rejected: { says: 'rejected', color: 'var(--color-bad)' },
};

const DID: Record<GateDecision, string> = {
  approved: 'approved',
  changes_requested: 'asked for changes',
  rejected: 'rejected it',
};

/** Whether forge merged all an approval was for before it opened the next gate. */
function isMergedBy(ticket: Ticket, { pull_requests }: Gate, next: Gate): boolean {
  const isMerged = (key: PullRequestKey): boolean => {
    const merged: string | undefined = findPull(ticket, key)?.merged;
    const isInTime: boolean = !!merged && Date.parse(merged) <= Date.parse(next.created);

    return isInTime;
  };

  const isAllMerged: boolean = pull_requests?.every(isMerged) ?? false;

  return isAllMerged;
}

const findPull = (ticket: Ticket, key: PullRequestKey): PullRequest | undefined =>
  ticket.pull_requests?.find((pull) => isSamePull(pull, key));

const BECAME: Record<PlanOutcome, string> = {
  split: 'The ticket was split into tasks.',
  as_one: 'It was sent to build as one.',
};

/** What an approved plan led to. `run`: the one that wrote the plan, once it is read. */
function planSays(ticket: Ticket, gate: Gate, run?: Run): string {
  const became: PlanOutcome | undefined = planOutcome(ticket, gate, run);
  const unknown: string = wroteTasks(run)
    ? 'The plan was approved.'
    : 'The build agent was asked to start.';

  const said: string = became ? BECAME[became] : unknown;

  return said;
}

/** What forge did on the decision. `next`: the gate that followed on the same work. */
function outcome(ticket: Ticket, gate: Gate, next?: Gate, run?: Run): string {
  const { kind, status }: Gate = gate;
  const isPlan: boolean = kind === 'plan_approval';
  if (status === 'changes_requested') return `Went back to ${isPlan ? 'Plan' : 'Build'}.`;
  if (status === 'rejected')
    return isPlan
      ? 'The ticket was cancelled.'
      : 'The ticket was cancelled and its unmerged pull requests were closed.';

  if (isPlan) {
    const said: string = planSays(ticket, gate, run);

    return said;
  }

  if (isUiCheck(kind)) return 'Review was asked to start.';
  if (next && isMergedBy(ticket, gate, next))
    return 'Forge merged them, and the ticket waited for a decision on the rest.';
  if (next) return 'The merge failed, so the gate opened again.';
  return ticket.status === 'in_progress'
    ? 'Forge is merging the pull requests.'
    : 'The pull requests were merged.';
}

const isFirst = (index: number): boolean => index === 0;

/** What an approval was for, each a link while the ticket still has it. */
function ApprovedPulls({ ticket, keys }: { ticket: Ticket; keys: PullRequestKey[] }) {
  return (
    <p>
      For{' '}
      {keys.map((key, i) => (
        <Fragment key={pullName(key)}>
          {!isFirst(i) && ', '}
          <OutLink href={findPull(ticket, key)?.url}>{pullName(key)}</OutLink>
        </Fragment>
      ))}
    </p>
  );
}

interface DecisionProps {
  ticket: Ticket;
  gate: Gate;
  next?: Gate;
  run?: Run;
}

function Decision({ ticket, gate, next, run }: DecisionProps): ReactNode {
  const nameOf = useNameOf();
  const { status, decided, decided_by, comment, pull_requests } = gate;
  const decider: string | undefined = decided_by && nameOf(decided_by);
  if (status === 'open' || !decided)
    return (
      <li className="text-body">
        Waiting for a person since <time dateTime={gate.created}>{dateTime(gate.created)}</time>,{' '}
        {ago(gate.created)}.
      </li>
    );
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-1.5 text-body">
      <Avatar name={decided_by} label={decider} />
      <p className="self-center [overflow-wrap:anywhere]">
        <span title={decided_by} className="font-semibold">
          {decider}
        </span>{' '}
        <span style={{ color: GATE_STATUS[status].color }}>{DID[status]}</span>
      </p>
      <div className="col-start-2 grid grid-cols-1 gap-1.5">
        {comment && (
          <blockquote className="border-line border-l-2 pl-3">
            <Markdown>{comment}</Markdown>
          </blockquote>
        )}
        {pull_requests && <ApprovedPulls ticket={ticket} keys={pull_requests} />}
        <p>{outcome(ticket, gate, next, run)}</p>
        <p className="text-muted text-caption">
          <time dateTime={decided}>{dateTime(decided)}</time>, {ago(decided)}. Waited{' '}
          {duration(Date.parse(decided) - Date.parse(gate.created))} for a decision.
        </p>
      </div>
    </li>
  );
}

const isApprovedPlan = ({ kind, status }: Gate): boolean =>
  kind === 'plan_approval' && status === 'approved';

/** The run before an approved plan gate, read only when the ticket's own tasks do not tell. */
function usePlanRun(ticket: Ticket, { run, gates }: PassNode): Run | undefined {
  const isAsked: boolean = !ticket.parts?.length && gates.some(isApprovedPlan);
  const wanted: RunSummary[] = run && isAsked ? [run] : [];
  const reads: ReturnType<typeof useRuns> = useRuns(ticket.id, wanted);
  const read: Run | undefined = run && reads.get(run.id)?.run;

  return read;
}

/** The picked gate: who decided what on the work before it, when, and what came of it. */
export function GateDetail({ ticket, node }: { ticket: Ticket; node: PassNode }) {
  const label: string = GATE_LABEL[GATE_AFTER[node.station]!];
  const run: Run | undefined = usePlanRun(ticket, node);
  const { says, color } = GATE_STATUS[node.gates.at(-1)!.status];
  return (
    <Detail
      label={label}
      where={`pass ${node.pass + 1} · after ${node.label}`}
      chip={says}
      color={color}
    >
      <ol className="grid grid-cols-1 gap-5">
        {node.gates.map((gate, i) => (
          <Decision key={gate.id} ticket={ticket} gate={gate} next={node.gates[i + 1]} run={run} />
        ))}
      </ol>
    </Detail>
  );
}
