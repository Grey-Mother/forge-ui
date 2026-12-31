import type { Gate, Run, RunSummary, Ticket, TicketPart } from '../api/types';
import { planOutcome, wroteTasks } from './planOutcome';
import { proposedTask } from '../test/helpers';
import { describe, expect, it } from 'vitest';

describe('what an approved plan became', () => {
  const BEFORE: string = '2026-12-08T09:00:00.000Z';
  const DECIDED: string = '2026-12-08T10:00:00.000Z';
  const AFTER: string = '2026-12-08T11:00:00.000Z';
  const WITH_TASKS: Pick<Run, 'result'> = { result: { parts: [proposedTask()] } };
  const PART: TicketPart = {
    ...proposedTask(),
    id: crypto.randomUUID(),
    key: 'GM-008',
    status: 'ready',
    station: 'intake',
    needs_person: false,
  };

  const run = (station: RunSummary['station'], created: string): RunSummary => ({
    id: `${station}-${created}`,
    station,
    created,
    status: 'running',
    attempt: 1,
  });

  const budget = (created: string): Gate => ({
    id: crypto.randomUUID(),
    kind: 'budget',
    status: 'open',
    created,
  });

  it.each<{
    name: string;
    ticket: Partial<Ticket>;
    planRun?: Pick<Run, 'result'>;
    became?: string;
  }>([
    { name: 'its tasks', ticket: { parts: [PART] }, became: 'split' },
    {
      name: 'a build at the decision',
      ticket: { runs: [run('build', DECIDED)] },
      planRun: WITH_TASKS,
      became: 'as_one',
    },
    {
      name: 'a budget gate after it',
      ticket: { gates: [budget(AFTER)] },
      planRun: WITH_TASKS,
      became: 'as_one',
    },
    {
      name: 'only a build and a budget gate from before it',
      ticket: { runs: [run('build', BEFORE)], gates: [budget(BEFORE)] },
      planRun: WITH_TASKS,
    },
    { name: 'nothing, as all its tasks were deleted', ticket: { parts: [] }, planRun: WITH_TASKS },
    {
      name: 'the build of a plan without tasks',
      ticket: { runs: [run('build', AFTER)] },
      planRun: { result: { parts: [] } },
    },
    { name: 'a build, with the plan run not read', ticket: { runs: [run('build', AFTER)] } },
  ])('is $became with $name', ({ ticket, planRun, became }) => {
    expect(planOutcome({ runs: [], ...ticket }, { decided: DECIDED }, planRun)).toBe(became);
  });

  it.each([
    { parts: undefined, has: false },
    { parts: [], has: false },
    { parts: 'three', has: false },
    { parts: [proposedTask()], has: true },
  ])('has tasks: $has, when the run says $parts', ({ parts, has }) => {
    expect(wroteTasks({ result: { parts } })).toBe(has);
  });
});
