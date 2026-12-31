import type { Gate, Run, Ticket } from '../api/types';

// NOTE: worked out from what followed, as forge does not keep the choice on the gate.
export type PlanOutcome = 'split' | 'as_one';

type Followed = Pick<Ticket, 'parts' | 'runs' | 'gates'>;
type PlanRun = Pick<Run, 'result'>;

const isFilled = (value: unknown): boolean => Array.isArray(value) && value.length > 0;

export function wroteTasks(run?: PlanRun): boolean {
  const hasParts: boolean = isFilled(run?.result?.parts);

  return hasParts;
}

const isBuild = ({ station }: Ticket['runs'][number]): boolean => station === 'build';
const isBudget = ({ kind }: Pick<Gate, 'kind'>): boolean => kind === 'budget';

// NOTE: a budget gate counts too, as it holds back a build that forge already chose.
function wentToBuild({ runs, gates }: Followed, decided: string): boolean {
  const next: { created: string }[] = [...runs.filter(isBuild), ...(gates ?? []).filter(isBudget)];
  const isAfter: boolean = next.some(({ created }) => Date.parse(created) >= Date.parse(decided));

  return isAfter;
}

export function planOutcome(
  ticket: Followed,
  { decided }: Pick<Gate, 'decided'>,
  run?: PlanRun,
): PlanOutcome | undefined {
  if (ticket.parts?.length) return 'split';
  const isOne: boolean = !!decided && wroteTasks(run) && wentToBuild(ticket, decided);
  const outcome: PlanOutcome | undefined = isOne ? 'as_one' : undefined;

  return outcome;
}
