import type { ArtifactSummary, Gate, GateKind } from '../api/types';
import { planVersionsOf, type PlanVersion } from './planVersions';
import { describe, expect, it } from 'vitest';

describe('the versions of a plan', () => {
  const minute = (m: number): string => {
    const at: number = Date.UTC(2026, 11, 20, 10, m);
    const iso: string = new Date(at).toISOString();

    return iso;
  };

  // NOTE: named by its minute, so that a failed test can be read.
  const plan = (at: number, user_id: string = '*'): ArtifactSummary => ({
    id: `plan ${at}`,
    type: 'plan',
    name: `The plan of ${at}`,
    user_id,
    created: minute(at),
    modified: minute(at),
  });

  const gate = (at: number, status: Gate['status'], kind: GateKind = 'plan_approval'): Gate => ({
    id: crypto.randomUUID(),
    kind,
    status,
    created: minute(at),
  });

  const read = (artifacts: ArtifactSummary[], gates: Gate[]): string[] =>
    planVersionsOf({ artifacts, gates }).map(
      ({ plan: { id }, label, status }) => `${label} | ${id} | ${status ?? '-'}`,
    );

  const SENT_BACK: Gate[] = [gate(11, 'changes_requested'), gate(21, 'changes_requested')];
  const APPROVED: Gate = gate(31, 'approved');
  const THREE: string[] = [
    'Plan v3 | plan 30 | approved',
    'Plan v2 | plan 20 | changes_requested',
    'Plan v1 | plan 10 | changes_requested',
  ];

  it.each<{ name: string; artifacts: ArtifactSummary[]; gates: Gate[]; versions: string[] }>([
    {
      name: 'keeps the name of a single plan',
      artifacts: [plan(10)],
      gates: [gate(11, 'approved')],
      versions: ['The plan of 10 | plan 10 | approved'],
    },
    {
      name: 'numbers several by age, the newest first',
      artifacts: [plan(10), plan(20), plan(30)],
      gates: [...SENT_BACK, APPROVED],
      versions: THREE,
    },
    {
      name: 'goes by time, not by place in the lists',
      artifacts: [plan(20), plan(30), plan(10)],
      gates: [APPROVED, ...SENT_BACK.toReversed()],
      versions: THREE,
    },
    {
      name: 'gives a plan without a gate no decision, and its neighbours their own',
      artifacts: [plan(10), plan(20), plan(30)],
      gates: [gate(11, 'changes_requested'), APPROVED],
      versions: [
        'Plan v3 | plan 30 | approved',
        'Plan v2 | plan 20 | -',
        'Plan v1 | plan 10 | changes_requested',
      ],
    },
    {
      name: 'takes the latest of two gates, also when it is listed first',
      artifacts: [plan(10)],
      gates: [gate(15, 'approved'), gate(11, 'changes_requested')],
      versions: ['The plan of 10 | plan 10 | approved'],
    },
    {
      name: 'tells a rejected plan from one that waits',
      artifacts: [plan(10), plan(20)],
      gates: [gate(11, 'rejected'), gate(21, 'open')],
      versions: ['Plan v2 | plan 20 | open', 'Plan v1 | plan 10 | rejected'],
    },
    {
      name: 'gives a gate to a plan of the same moment, and one before every plan to none',
      artifacts: [plan(10), plan(20)],
      gates: [gate(5, 'rejected'), gate(20, 'approved')],
      versions: ['Plan v2 | plan 20 | approved', 'Plan v1 | plan 10 | -'],
    },
    {
      name: 'keeps the order of forge for plans of the same moment',
      artifacts: [plan(10), { ...plan(10), id: 'plan 10, again' }],
      gates: [gate(11, 'approved')],
      versions: ['Plan v2 | plan 10, again | approved', 'Plan v1 | plan 10 | -'],
    },
    {
      name: 'ignores the other kinds of gate',
      artifacts: [plan(10)],
      gates: [gate(11, 'approved', 'code_review'), gate(12, 'open', 'budget')],
      versions: ['The plan of 10 | plan 10 | -'],
    },
    {
      name: 'leaves out what a person attached, its number and its gate too',
      artifacts: [plan(10), plan(15, 'maya'), plan(20)],
      gates: [gate(16, 'changes_requested'), gate(21, 'open')],
      versions: ['Plan v2 | plan 20 | open', 'Plan v1 | plan 10 | changes_requested'],
    },
    {
      name: 'leaves out what is no plan',
      artifacts: [{ ...plan(10), type: 'design' }, plan(20)],
      gates: [],
      versions: ['The plan of 20 | plan 20 | -'],
    },
  ])('$name', ({ artifacts, gates, versions }) => {
    const found: string[] = read(artifacts, gates);
    expect(found).toEqual(versions);
  });

  it('has none for a ticket without artifacts', () => {
    const versions: PlanVersion[] = planVersionsOf({ gates: [APPROVED] });
    expect(versions).toEqual([]);
  });

  it.each([
    { name: 'the open gate', open: { gate: gate(21, 'open') }, statuses: ['open', undefined] },
    { name: 'nothing', open: {}, statuses: [undefined, undefined] },
  ])('goes by $name when an older forge sends no gates', ({ open, statuses }) => {
    const versions: PlanVersion[] = planVersionsOf({ artifacts: [plan(10), plan(20)], ...open });
    const found: (Gate['status'] | undefined)[] = versions.map(({ status }) => status);
    expect(found).toEqual(statuses);
  });
});
