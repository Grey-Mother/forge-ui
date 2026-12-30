import type { ArtifactSummary, Gate, OpenGate, Ticket } from '../api/types';
import { timeOf } from './screenshots';
import { isAgent } from './artifacts';

export interface PlanVersion {
  plan: ArtifactSummary;
  label: string;
  status?: Gate['status'];
}

type Planned = Pick<Ticket, 'artifacts' | 'gates' | 'gate'>;
type Created = Pick<ArtifactSummary, 'created'>;

export const isPlan = ({ type }: ArtifactSummary): boolean => type === 'plan';
export const isAgentPlan = (artifact: ArtifactSummary): boolean =>
  isPlan(artifact) && isAgent(artifact);

export const hasOlder = (versions: PlanVersion[]): boolean => versions.length > 1;
const isPlanGate = ({ kind }: OpenGate): boolean => kind === 'plan_approval';
const isSingle = (plans: ArtifactSummary[]): boolean => plans.length === 1;
const byAge = (a: Created, b: Created): number => timeOf(a) - timeOf(b);

// NOTE: a forge up to 1.3.0 tells only of the open gate.
function gatesOf({ gate, gates }: Planned): Gate[] {
  if (gates) return gates;
  const open: Gate[] = gate ? [{ ...gate, status: 'open' }] : [];

  return open;
}

// NOTE: a plan is saved just before its gate opens, so a gate goes to the newest plan before it.
function statusesOf(plans: ArtifactSummary[], gates: Gate[]): Map<string, Gate['status']> {
  const statuses: Map<string, Gate['status']> = new Map();
  for (const gate of gates.filter(isPlanGate).sort(byAge)) {
    const plan: ArtifactSummary | undefined = plans.findLast((p) => timeOf(p) <= timeOf(gate));
    if (plan) statuses.set(plan.id, gate.status);
  }

  return statuses;
}

export function planVersionsOf(ticket: Planned): PlanVersion[] {
  const plans: ArtifactSummary[] = (ticket.artifacts ?? []).filter(isAgentPlan).sort(byAge);
  const gates: Gate[] = gatesOf(ticket);
  const statuses: Map<string, Gate['status']> = statusesOf(plans, gates);
  const versions: PlanVersion[] = plans.map((plan, i) => {
    const status: Gate['status'] | undefined = statuses.get(plan.id);
    const label: string = isSingle(plans) ? plan.name : `Plan v${i + 1}`;
    const version: PlanVersion = { plan, label, ...(status && { status }) };

    return version;
  });

  const newestFirst: PlanVersion[] = versions.reverse();

  return newestFirst;
}
