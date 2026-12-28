import { expect, it } from 'vitest';
import type { Gate, RunSummary, Station, Ticket } from '../api/types';
import * as Insights from './insights';

const at = (minutes: number): string => new Date(Date.UTC(2026, 11, 20, 8, minutes)).toISOString();
const run = (
  station: Station,
  attempt: number,
  from: number,
  status: RunSummary['status'] = 'succeeded',
): RunSummary => ({
  id: `${station}${attempt}`,
  station,
  attempt,
  status,
  created: at(from),
  finished: at(from + 5),
});
const gate = (id: string, from: number, waited: number, over: Partial<Gate> = {}): Gate => ({
  id,
  kind: 'plan_approval',
  status: 'approved',
  created: at(from),
  decided: at(from + waited),
  ...over,
});
const ticket = (over: Partial<Ticket>): Ticket =>
  ({
    id: 't',
    status: 'done',
    station: 'deploy',
    created: at(0),
    modified: at(100),
    runs: [],
    gates: [],
    ...over,
  }) as Ticket;

const SMOOTH = ticket({
  id: 'smooth',
  runs: [run('plan', 1, 1), run('build', 1, 20), run('review', 1, 30)],
  gates: [gate('a', 6, 10)],
});
const BUMPY = ticket({
  id: 'bumpy',
  runs: [
    run('plan', 1, 1),
    run('plan', 2, 20),
    run('build', 1, 40, 'failed'),
    run('build', 2, 50),
    run('review', 1, 60),
  ],
  gates: [gate('b', 6, 14, { status: 'changes_requested' }), gate('c', 25, 2)],
});

it('counts a ticket as first try only when nothing was sent back or tried again', () => {
  expect([SMOOTH, BUMPY].map(Insights.isFirstTry)).toEqual([true, false]);
});

it("does not take forge's own post to Slack for an agent's work", () => {
  const posts = [run('deploy', 1, 40, 'failed'), run('deploy', 2, 41)];
  expect(Insights.isFirstTry({ ...SMOOTH, runs: [...SMOOTH.runs, ...posts] })).toBe(true);

  const posting = ticket({ status: 'in_progress', runs: [run('deploy', 1, 40, 'running')] });
  expect(Insights.runNow(posting)).toBeUndefined();
});

it('tells how the runs of each station ended', () => {
  expect(Insights.outcomesOf([SMOOTH, BUMPY])).toEqual([
    { station: 'plan', passed: 2, sentBack: 1, failed: 0 },
    { station: 'build', passed: 2, sentBack: 0, failed: 1 },
    { station: 'review', passed: 2, sentBack: 0, failed: 0 },
  ]);
});

it('counts what a reviewer did not approve as sent back, and leaves out what still waits', () => {
  const refused = ticket({
    runs: [run('review', 1, 1), run('build', 1, 10), run('review', 2, 20)],
  });
  const waits = ticket({
    status: 'waiting',
    station: 'plan',
    runs: [run('plan', 1, 1)],
    gates: [gate('d', 6, 0, { status: 'open', decided: undefined })],
  });
  expect(Insights.outcomesOf([refused, waits])).toEqual([
    { station: 'plan', passed: 0, sentBack: 0, failed: 0 },
    { station: 'build', passed: 1, sentBack: 0, failed: 0 },
    { station: 'review', passed: 1, sentBack: 1, failed: 0 },
  ]);
});

it('has no agent on a ticket merged by hand while its run was open', () => {
  const runs = [run('review', 1, 1, 'running')];
  expect(Insights.runNow(ticket({ runs }))).toBeUndefined();
  expect(Insights.runNow(ticket({ runs, status: 'in_progress' }))).toBe(runs[0]);
});

it('lists what happened, the newest first', () => {
  expect(Insights.feedOf([SMOOTH]).map((e) => e.id)).toEqual([
    'smooth-shipped',
    'review1',
    'build1',
    'a',
    'plan1',
    'smooth-opened',
  ]);
});
