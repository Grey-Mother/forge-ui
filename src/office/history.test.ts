import { describe, expect, it } from 'vitest';
import type { Gate, RunSummary, Station, Stats, Ticket, TicketSummary } from '../api/types';
import { castOf } from './cast';
import { caught } from './director';
import { epicTicket } from '../test/helpers';
import { isOpenEpic, isWorking } from '../lib/board';
import { asOf, momentsOf, saysMoment, timelineOf } from './history';
import { honoursOf } from './honours';
import { tourOf } from './tour';
import { failedChecks, lateOf } from './trouble';
import { newsOf, nextScene } from './tv';

const at = (time: string): string => `2026-01-05T${time}:00Z`;
const when = (time: string): number => Date.parse(at(time));
const run = (
  station: Station,
  from: string,
  to?: string,
  status: RunSummary['status'] = 'succeeded',
): RunSummary => ({
  id: `${station}${from}`,
  station,
  status,
  attempt: 1,
  created: at(from),
  ...(to && { finished: at(to) }),
});
const pr = { repository: 'a/b', number: 1, url: '', checks: { status: 'passed', failed: [] } };

/** Planned from 9:00, sent back and planned again, built, checked, reviewed, and merged at 12:00. */
const SHIPPED = {
  id: 'a',
  key: 'GM-1',
  title: 'One',
  station: 'deploy',
  status: 'done',
  rank: 1,
  created: at('08:00'),
  modified: at('15:00'),
  pull_requests: [{ ...pr, merged: at('12:00') }],
  runs: [
    run('plan', '09:00', '09:10'),
    run('plan', '09:20', '09:30'),
    run('build', '10:00', '10:30'),
    run('review', '11:00', '11:30'),
  ],
  gates: [
    {
      id: 'g1',
      kind: 'plan_approval',
      status: 'changes_requested',
      created: at('09:10'),
      decided: at('09:20'),
      comment: 'Add an undo',
    },
    {
      id: 'g2',
      kind: 'plan_approval',
      status: 'approved',
      created: at('09:30'),
      decided: at('10:00'),
    },
    {
      id: 'g3',
      kind: 'code_review',
      status: 'approved',
      created: at('11:30'),
      decided: at('11:59'),
    },
  ],
} as unknown as Ticket;

const STUCK = {
  ...SHIPPED,
  id: 'b',
  key: 'GM-2',
  title: 'Two',
  station: 'build',
  status: 'failed',
  pull_requests: [],
  runs: [run('plan', '09:00', '09:10'), run('build', '10:00', '10:30', 'failed')],
  gates: [],
} as unknown as Ticket;

const standing = (time: string) => {
  const t = asOf(SHIPPED, when(time));

  return t && [t.station, t.status, t.gate?.kind, t.pull_requests?.[0]?.checks?.status];
};

describe('the past', () => {
  it('puts a ticket where forge had it', () => {
    expect(standing('07:59')).toBeUndefined();
    expect(standing('08:30')?.slice(0, 2)).toEqual(['intake', 'ready']);
    expect(standing('09:05')?.slice(0, 2)).toEqual(['plan', 'in_progress']);
    expect(standing('09:15')?.slice(0, 3)).toEqual(['plan', 'waiting', 'plan_approval']);
    expect(standing('09:25')?.slice(0, 3)).toEqual(['plan', 'in_progress', undefined]);
    expect(standing('10:10')).toEqual(['build', 'in_progress', undefined, undefined]);
    expect(standing('10:45')).toEqual(['build', 'in_progress', undefined, 'pending']);
    expect(standing('11:45')?.slice(0, 3)).toEqual(['review', 'waiting', 'code_review']);
    // Shipped when it was merged, not when it was last edited.
    expect(standing('12:00')?.slice(0, 2)).toEqual(['deploy', 'done']);
    expect(asOf(STUCK, when('10:40'))?.status).toBe('failed');
  });

  it('plans an epic, has it wait at the gate, and then leaves it to its tasks', () => {
    const gate: Gate = { ...SHIPPED.gates![1]!, created: at('09:10'), decided: at('10:00') };
    const epic: Ticket = {
      ...SHIPPED,
      ...epicTicket({ created: at('08:00') }),
      runs: [run('plan', '08:30', '08:40', 'failed'), run('plan', '09:00', '09:10')],
      gates: [gate],
    };

    const then = (time: string): [string, boolean, boolean] => {
      const t: TicketSummary = asOf(epic, when(time))!;
      const state: [string, boolean, boolean] = [t.status, isWorking(t), isOpenEpic(t)];

      return state;
    };

    expect(then('08:10')).toEqual(['ready', false, false]);
    expect(then('08:45')).toEqual(['failed', false, false]);
    expect(then('09:05')).toEqual(['in_progress', true, false]);
    expect(then('09:30')).toEqual(['waiting', false, false]);
    expect(then('10:10')).toEqual(['in_progress', false, true]);
  });

  it('tells what happened, in order', () => {
    const moments = momentsOf([SHIPPED], when('09:15'), when('12:00'));
    expect(moments.map(({ kind }) => kind)).toEqual(
      expect.arrayContaining(['sentBack', 'approved', 'shipped']),
    );
    expect(moments.map((m) => m.at)).toEqual(moments.map((m) => m.at).toSorted((a, b) => a - b));
    expect(saysMoment(moments.at(-1)!)).toBe('GM-1 shipped');
  });

  it('cuts quiet hours short, and goes both ways', () => {
    const line = timelineOf([10, 20, 30], 0, 10_000, 60);
    expect(line.at(0)).toBe(0);
    expect(line.at(60)).toBe(10_000);
    expect(line.secondsAt(30)).toBeGreaterThan(5);
    expect(line.at(line.secondsAt(20))).toBeCloseTo(20);
    expect(line.at(line.secondsAt(5000))).toBeCloseTo(5000);
    expect(timelineOf([], 5, 5, 60).at(30)).toBe(5);
  });
});

it('tours what you missed, and ends at what needs you', () => {
  const waiting = { ...asOf(SHIPPED, when('11:45'))!, id: 'c', key: 'GM-3' };
  const stops = tourOf(momentsOf([SHIPPED, STUCK]), [SHIPPED, STUCK, waiting], [waiting], {
    failed: [],
    late: [],
    since: when('08:00'),
    now: when('13:00'),
  });
  expect(stops.map(({ look }) => look)).toEqual([
    'all',
    'done',
    { ticket: 'a' },
    { ticket: 'b' },
    'you',
  ]);
  expect(stops[2]!.says).toContain('Add an undo');
  expect(stops.at(-1)!.says).toContain('Just one thing needs you: “One”');
  const [first, last] = tourOf([], [], [], { failed: [], late: [], since: 0, now: 1 });
  expect(first!.says).toContain('Nothing shipped');
  expect(last!.title).toBe('Nothing needs you');
});

it('calls a ticket late only when it takes far longer than usual', () => {
  const working = { ...STUCK, status: 'in_progress', runs: [run('build', '10:00')] } as Ticket;
  const stats = { stations: [{ station: 'build', agent_ms: 1_200_000, person_ms: 0 }] } as Stats;
  const late = (time: string) => lateOf([working], [working], stats, when(time)).length;
  expect(late('10:30')).toBe(0);
  expect(late('10:41')).toBe(1);
  expect(lateOf([STUCK], [STUCK], stats, when('23:00'))).toEqual([]);
  const epic: Ticket = { ...STUCK, ...epicTicket(), runs: [run('plan', '09:00', '09:10')] };
  expect(lateOf([epic], [epic], stats, when('23:00'))).toEqual([]);
});

it('sees failed checks until the ticket is over', () => {
  const pull_requests = [{ ...pr, checks: { status: 'failed', failed: [] } }];
  const broken = { ...STUCK, status: 'in_progress', pull_requests } as unknown as TicketSummary;
  expect(failedChecks([broken, SHIPPED])).toEqual([broken]);
  expect(failedChecks([{ ...broken, status: 'cancelled' }])).toEqual([]);
});

it('gives a trophy only for what was earned', () => {
  const [cup, fastest, clean] = honoursOf([SHIPPED, STUCK], [SHIPPED, STUCK], when('13:00'));
  expect(cup).toMatchObject({ title: '1 shipped', isEarned: true });
  expect(fastest).toMatchObject({ title: 'Fastest: 4h', note: 'GM-1' });
  expect(clean).toMatchObject({ isEarned: false, note: 'GM-2 was the last to fail' });
  const later = when('13:00') + 8 * 86_400_000;
  expect(honoursOf([SHIPPED], [SHIPPED], later)[2].isEarned).toBe(true);
  expect(honoursOf([], undefined, later).some(({ isEarned }) => isEarned)).toBe(false);
});

describe('the TV', () => {
  it('shows the office when nobody is there', () => {
    const { cast } = castOf([], { config: '', stations: [], gates: [] });
    const looks = [0, 1, 2, 3].map((turn) => nextScene(turn, cast, new Map()).scene.look);
    expect(looks).toEqual(['all', 'wall', 'wall', 'wall']);
  });

  it('cuts to what moved', () => {
    const before = [asOf(SHIPPED, when('09:05'))!];
    const news = newsOf(before, [asOf(SHIPPED, when('09:15'))!]);
    expect(news.map(({ title }) => title)).toEqual(['GM-1 needs a person']);
    expect(newsOf(before, [asOf(SHIPPED, when('10:10'))!])[0]?.title).toBe('GM-1 goes to Build');
    expect(newsOf(before, before)).toEqual([]);
  });
});

it('looks round slowly at who reads along, and then hurries', () => {
  const [, half] = caught(1.9);
  expect(caught(0.5)).toEqual(['peek', 0]);
  expect(half).toBeGreaterThan(0.3);
  expect(half).toBeLessThan(0.7);
  expect(caught(4)).toEqual(['peek', 1]);
  expect(caught(6)[0]).toBe('hurry');
  expect(caught(20)[0]).toBeUndefined();
});

it('keeps a ticket at Build, waiting, while someone checks its UI', () => {
  const gate = { id: 'g4', kind: 'ui_check', status: 'approved' };
  const ticket = {
    ...SHIPPED,
    gates: [...(SHIPPED.gates ?? []), { ...gate, created: at('10:30'), decided: at('10:50') }],
  } as Ticket;

  expect(asOf(ticket, when('10:40'))).toMatchObject({ station: 'build', status: 'waiting' });
});
