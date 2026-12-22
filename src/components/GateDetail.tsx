import { useNameOf } from '../api/queries';
import type { Gate, GateDecision, Ticket } from '../api/types';
import { ago, dateTime, duration } from '../lib/format';
import { GATE_AFTER, type PassNode } from '../lib/passes';
import { GATE_LABEL } from '../lib/pipeline';
import { Markdown } from './Markdown';
import { Detail } from './RunDetail';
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

/** What forge did on the decision. `again`: another gate followed on the same work. */
function outcome(ticket: Ticket, { kind, status }: Gate, again: boolean): string {
  const isPlan: boolean = kind === 'plan_approval';
  if (status === 'changes_requested') return `Went back to ${isPlan ? 'Plan' : 'Build'}.`;
  if (status === 'rejected')
    return isPlan
      ? 'The ticket was cancelled.'
      : 'The ticket was cancelled and its unmerged pull requests were closed.';
  if (isPlan) return 'The build agent was asked to start.';
  if (again) return 'The merge failed, so the gate opened again.';
  return ticket.status === 'in_progress'
    ? 'Forge is merging the pull requests.'
    : 'The pull requests were merged.';
}

function Decision({ ticket, gate, again }: { ticket: Ticket; gate: Gate; again: boolean }) {
  const nameOf = useNameOf();
  const { status, decided, decided_by, comment } = gate;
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
        <p>{outcome(ticket, gate, again)}</p>
        <p className="text-muted text-caption">
          <time dateTime={decided}>{dateTime(decided)}</time>, {ago(decided)}. Waited{' '}
          {duration(Date.parse(decided) - Date.parse(gate.created))} for a decision.
        </p>
      </div>
    </li>
  );
}

/** The picked gate: who decided what on the work before it, when, and what came of it. */
export function GateDetail({ ticket, node }: { ticket: Ticket; node: PassNode }) {
  const label: string = GATE_LABEL[GATE_AFTER[node.station]!];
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
          <Decision key={gate.id} ticket={ticket} gate={gate} again={i < node.gates.length - 1} />
        ))}
      </ol>
    </Detail>
  );
}
