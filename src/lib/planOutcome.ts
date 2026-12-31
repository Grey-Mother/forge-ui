import type { Gate, Run, Ticket } from '../api/types';

/** What an approved plan with tasks became. Forge does not keep the choice on the gate. */
export type PlanOutcome = 'split' | 'as_one';

type Followed = Pick<Ticket, 'parts' | 'runs' | 'gates'>;
type PlanRun = Pick<Run, 'result'>;

/** Whether the plan this run wrote has tasks. */
export function wroteTasks(run?: PlanRun): boolean {
  const parts: unknown = run?.result?.parts;
  const isFilled: boolean = Array.isArray(parts) && parts.length > 0;

  return isFilled;
}

const isBuild = ({ station }: Ticket['runs'][number]): boolean => station === 'build';
const isBudget = ({ kind }: Pick<Gate, 'kind'>): boolean => kind === 'budget';

/** Whether a build came after the decision, or the budget gate that holds one back. */
function wentToBuild({ runs, gates }: Followed, decided: string): boolean {
  const next: { created: string }[] = [...runs.filter(isBuild), ...(gates ?? []).filter(isBudget)];
  const isAfter: boolean = next.some(({ created }) => Date.parse(created) >= Date.parse(decided));

  return isAfter;
}

/** Works out the choice from what followed; `undefined` when nothing tells. */
export function planOutcome(
  ticket: Followed,
  { decided }: Pick<Gate, 'decided'>,
  run?: PlanRun,
): PlanOutcome | undefined {
  if (ticket.parts?.length) return 'split';
  const isOne: boolean = !!decided && wroteTasks(run) && wentToBuild(ticket, decided);

  return isOne ? 'as_one' : undefined;
}
