import { describe, expect, it } from 'vitest';
import type { StoredTicket } from '../api/types';
import { stationSteps, withPipeline } from './pipeline';

const stored = (over: Partial<StoredTicket>): StoredTicket => ({
  id: 't',
  title: 'T',
  col: 'ready',
  order: 0,
  createdAt: 1,
  updatedAt: 1,
  ...over,
});
const states = (over: Partial<StoredTicket>) =>
  stationSteps(withPipeline(stored(over))).map((s) => s.state);

describe('withPipeline', () => {
  it('keeps a backlog ticket at intake with no runs', () => {
    expect(withPipeline(stored({}))).toMatchObject({
      station: 'intake',
      status: 'ready',
      stations: [],
    });
  });

  it('waits for a person once the plan is drafted', () => {
    const t = withPipeline(stored({ col: 'plan', plan: '# Plan' }));
    expect(t).toMatchObject({ station: 'plan', status: 'waiting' });
    expect(t.stations).toEqual([{ id: 't-plan-1', name: 'plan', status: 'succeeded', attempt: 1 }]);
  });

  it('records earlier failed attempts before the current run', () => {
    const t = withPipeline(
      stored({ col: 'doing', plan: '# Plan', claude: true, retries: { build: 1 } }),
    );
    expect(t.stations.map((r) => `${r.name} ${r.attempt} ${r.status}`)).toEqual([
      'plan 1 succeeded',
      'build 1 failed',
      'build 2 running',
    ]);
  });

  it('marks every station done for a shipped ticket', () => {
    expect(withPipeline(stored({ col: 'done', plan: '# Plan' }))).toMatchObject({
      station: 'deploy',
      status: 'done',
    });
  });
});

describe('stationSteps', () => {
  it.each([
    {
      name: 'backlog',
      ticket: {},
      want: ['succeeded', 'pending', 'pending', 'pending', 'pending'],
    },
    {
      name: 'plan being written',
      ticket: { col: 'plan', planState: 'running' },
      want: ['succeeded', 'running', 'pending', 'pending', 'pending'],
    },
    {
      name: 'plan ready to approve',
      ticket: { col: 'plan', plan: 'x' },
      want: ['succeeded', 'waiting', 'pending', 'pending', 'pending'],
    },
    {
      name: 'approved and queued',
      ticket: { col: 'doing', plan: 'x', approved: true },
      want: ['succeeded', 'succeeded', 'requested', 'pending', 'pending'],
    },
    {
      name: 'built without a plan',
      ticket: { col: 'doing', pr: 'https://x' },
      want: ['succeeded', 'skipped', 'running', 'pending', 'pending'],
    },
    {
      name: 'reviewed',
      ticket: { col: 'review', plan: 'x', review: 'ok' },
      want: ['succeeded', 'succeeded', 'succeeded', 'waiting', 'pending'],
    },
    {
      name: 'done',
      ticket: { col: 'done', plan: 'x' },
      want: ['succeeded', 'succeeded', 'succeeded', 'succeeded', 'succeeded'],
    },
  ] as const)('$name', ({ ticket, want }) => {
    expect(states(ticket)).toEqual(want);
  });
});
