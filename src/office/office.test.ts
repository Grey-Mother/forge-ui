import { Director } from './director';
import type { Crowd } from './people';
import { placed } from './desk';
import { describe, expect, it } from 'vitest';
import type { Pipeline, PipelineAgent, RunEvent, TicketSummary } from '../api/types';
import { castOf, countOf, doingIn, reportsIn, type Cast, type Room } from './cast';
import { epicTicket, taskOf } from '../test/helpers';
import { numbersOf } from './numbers';
import { boxOf, linesOf, sheetAt, SHEETS } from './library';
import { DRIVE, shutOf, wayOf } from './party';
import { isFloor, pathBetween, placesOf, slide, SOLIDS, standNear, type Point } from './floor';
import { lookOf } from './looks';
import layout from './layout.json';

const agent = (name: string): PipelineAgent => ({
  name,
  title: name,
  description: '',
  system_prompt: '',
  skills: [],
});
const PIPELINE: Pipeline = {
  config: 'x',
  version: 1,
  stations: [
    { key: 'plan', max_rounds: 1, work: agent('planner'), advisors: [agent('cost')] },
    { key: 'build', max_rounds: 1, work: agent('builder'), checks: [agent('simplifier')] },
    { key: 'review', max_rounds: 1, work: agent('reviewer') },
    { key: 'deploy', max_rounds: 1, work: agent('promoter') },
  ],
} as unknown as Pipeline;

const ticket = (id: string, over: Partial<TicketSummary>): TicketSummary =>
  ({
    id,
    key: id,
    title: id,
    station: 'plan',
    status: 'in_progress',
    rank: 1,
    created: '2026-01-01T00:00:00Z',
    modified: '2026-01-01T00:00:00Z',
    ...over,
  }) as TicketSummary;

const gate = (created: string) =>
  ({ id: created, kind: 'plan_approval', status: 'open', created }) as TicketSummary['gate'];
const spotOf = (cast: Cast, key: string) => {
  const { kind, index } = cast.members.find((m) => m.key === key)!.spot;

  return `${kind} ${index}`;
};

describe('castOf', () => {
  it('puts each ticket with the agent that has it, and what nobody has where it lies', () => {
    const { cast } = castOf(
      [
        ticket('a', { station: 'build' }),
        ticket('b', { station: 'plan', status: 'waiting', gate: gate('2026-01-02') }),
        ticket('c', { station: 'review', status: 'failed' }),
        ticket('d', { station: 'intake', status: 'ready' }),
        ticket('e', { station: 'deploy', status: 'done' }),
        ticket('f', {
          station: 'build',
          pull_requests: [
            { merged: false, checks: { status: 'pending' } },
          ] as unknown as TicketSummary['pull_requests'],
        }),
      ],
      PIPELINE,
    );
    expect(cast.members.filter((m) => m.ticket).map((m) => [m.agent.name, m.mood])).toEqual([
      ['planner', 'wait'],
      ['builder', 'work'],
      ['reviewer', 'stuck'],
    ]);
    expect(spotOf(cast, 'b:plan')).toBe('queue 0');
    expect([cast.shelf, cast.belt, cast.shipped].map((list) => list.map((t) => t.id))).toEqual([
      ['d'],
      ['f'],
      ['e'],
    ]);
    // Only the promoter has nothing to do; the check and the advisor sit at their own counters.
    expect(cast.members.filter((m) => m.mood === 'free').map((m) => m.key)).toEqual([
      'staff:plan:cost',
      'staff:build:simplifier',
      'free:deploy',
    ]);
  });

  it('lets everyone keep their desk and their place in the line', () => {
    const all = ['a', 'b', 'c'].map((id) => ticket(id, { station: 'build' }));
    const first = castOf(all, PIPELINE);
    const { cast } = castOf(all.slice(1), PIPELINE, first.desks);
    expect(spotOf(cast, 'b:build')).toBe('seat:build 1');
    expect(spotOf(cast, 'c:build')).toBe('seat:build 2');

    const line = ['x', 'y'].map((id, i) =>
      ticket(id, { status: 'waiting', gate: gate(`2026-01-0${i + 1}`) }),
    );
    const before = castOf(line, PIPELINE);
    expect(spotOf(castOf(line.slice(1), PIPELINE, before.desks).cast, 'y:plan')).toBe('queue 1');
  });

  it('has nobody at a desk for an open epic, but for its task, and for its plan before', () => {
    const epic: TicketSummary = epicTicket();
    const task: TicketSummary = taskOf(epic, 1);
    const open: Cast = castOf([epic, task], PIPELINE).cast;
    expect(open.members.flatMap((m) => m.ticket?.id ?? [])).toEqual([task.id]);
    expect(open.unseated).toEqual([]);

    const planned: TicketSummary = ticket(epic.id, { status: 'waiting', gate: gate('2026-01-02') });
    expect(spotOf(castOf([planned], PIPELINE).cast, `${epic.id}:plan`)).toBe('queue 0');
  });

  it('counts the tickets no desk is left for', () => {
    const many = Array.from({ length: 9 }, (_, i) => ticket(`t${i}`, { station: 'build' }));
    const { cast } = castOf(many, PIPELINE);
    expect(cast.unseated).toHaveLength(9 - placesOf('seat:build').length);
    expect(countOf(cast, 'work', 'build')).toBe(9);
  });

  it('counts the tickets that find no place in the line', () => {
    const places: number = placesOf('queue').length;
    const line = Array.from({ length: places + 1 }, (_, i) =>
      ticket(`t${i}`, { status: 'waiting', gate: gate(`2026-01-${10 + i}`) }),
    );
    const { cast } = castOf(line, PIPELINE);
    expect(cast.unseated.map(({ id }) => id)).toEqual([`t${places}`]);
    expect(countOf(cast, 'wait')).toBe(places + 1);
    expect(countOf(cast, 'wait', 'plan')).toBe(places + 1);
    expect(countOf(cast, 'work')).toBe(0);
  });
});

describe('the log of a run', () => {
  const event = (seq: number, type: RunEvent['type'], text: string): RunEvent => ({
    seq,
    type,
    text,
    time: `2026-01-01T00:00:0${seq}Z`,
  });
  const titleOf = (name: string): string => name.toUpperCase();

  it('says what the agent does now, and what it last said', () => {
    expect(doingIn([], titleOf)).toEqual({ act: 'start', text: 'Getting ready' });
    const events = [event(1, 'step', 'I look first.'), event(2, 'tool', 'read src/a.ts')];
    expect(doingIn(events, titleOf)).toMatchObject({
      act: 'read',
      text: 'Reading src/a.ts',
      says: 'I look first.',
    });
    expect(doingIn([event(1, 'tool', 'mystery')], titleOf).text).toBe('Using mystery');
  });

  it('finds the checks that answered', () => {
    const events = [event(1, 'tool', 'read a'), event(2, 'tool', 'subagent simplifier')];
    expect(reportsIn(events).map(({ agent: name, seq }) => [name, seq])).toEqual([
      ['simplifier', 2],
    ]);
    expect(doingIn(events, titleOf).text).toBe('Heard back from SIMPLIFIER');
  });
});

describe('the floor', () => {
  const inside = ({ x, z }: Point): boolean =>
    SOLIDS.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && z > z0 && z < z1);

  it('has a way from the door to every place, through nothing solid', () => {
    const [door] = placesOf('door');
    const kinds = Object.keys(layout.places).filter((k) =>
      /^(seat|visit|guest|staff|queue|idle)/.test(k),
    );
    const through: string[] = [];
    for (const kind of kinds)
      for (const place of placesOf(kind)) {
        const path = pathBetween(door!, place);
        // The last step is onto the chair itself.
        const walked = [standNear(door!), ...path.slice(0, -1)];
        expect(path.length, kind).toBeGreaterThan(1);
        walked.slice(1).forEach((to, i) => {
          const from = walked[i]!;
          for (let t = 0; t <= 1; t += 0.05) {
            const at = { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t };
            if (inside(at)) through.push(`${kind} ${JSON.stringify(at)}`);
          }
        });
        const beside = walked.at(-1)!;
        expect(Math.hypot(beside.x - place.x, beside.z - place.z), kind).toBeLessThan(1.3);
      }
    expect(through).toEqual([]);
  });

  it('dresses everyone in a department the same', () => {
    const clothes = (room: Room, person: string) => {
      const { shirt, trousers, shoes, wears } = lookOf(room, person);
      return { shirt, trousers, shoes, wears: wears.filter(([p]) => !/beard|glasses/.test(p)) };
    };
    for (const person of ['b', 'c', 'd', 'e'])
      expect(clothes('review', person)).toEqual(clothes('review', 'a'));
    expect(clothes('build', 'a')).not.toEqual(clothes('review', 'a'));
  });

  it('stops someone who walks into a desk', () => {
    const [x0, z0, , z1] = SOLIDS[1]!;
    const from = standNear({ x: x0 - 0.4, z: (z0 + z1) / 2 });
    const { x } = slide(from, { x: 1, z: 0 });
    expect(x).toBe(from.x);
    expect(isFloor({ x: 0, z: 100 })).toBe(false);
  });
});

describe('the wall', () => {
  it('names the department that takes longest, waiting for people included', () => {
    const wall = numbersOf({
      spend: [
        { day: '2026-01-01', cost_usd: 4 },
        { day: '2026-01-02', cost_usd: 1 },
      ],
      shipped: 2,
      stations: [
        { station: 'plan', agent_ms: 60_000, person_ms: 540_000 },
        { station: 'build', agent_ms: 300_000, person_ms: 0 },
      ],
    });
    expect(wall).toMatchObject({ today: '$1.00', total: '$5.00 in 2 days', days: [1, 0.25] });
    expect(wall.slowest).toMatchObject({ name: 'Plan', time: '10m' });
    expect(wall.rooms[1]).toEqual({ name: 'Build', agents: 0.5, people: 0 });
  });

  it('has no slowest department before a ticket ships', () => {
    const none = numbersOf({ spend: [], shipped: 0, stations: [] });
    expect(none).toMatchObject({ today: '$0.00', slowest: undefined, rooms: [] });
  });
});

it('brings the truck back to where it left', () => {
  expect(wayOf(0)).toBe(0);
  expect(wayOf((DRIVE.gone + DRIVE.back) / 2)).toBeGreaterThan(4);
  expect(wayOf(DRIVE.there)).toBeCloseTo(0);
});

it('shuts both doors before the truck leaves, and opens them once it is back', () => {
  for (const door of [0, 1] as const) {
    expect(shutOf(0, door)).toBe(0);
    expect(shutOf(DRIVE.off, door)).toBe(1);
    expect(shutOf(DRIVE.there, door)).toBe(1);
    expect(shutOf(DRIVE.open, door)).toBe(0);
  }
});

it('finds the sheet that hangs where the whiteboard is clicked', () => {
  for (let i = 0; i < SHEETS; i += 1) {
    const { x, y, w, h } = boxOf(i, 3.24, 1.68);
    expect(sheetAt(x + w / 2, y + h / 2, 3.24, 1.68)).toBe(i);
    expect(y + h).toBeLessThanOrEqual(1.68);
    expect(x + w).toBeLessThanOrEqual(3.24);
  }
  expect(sheetAt(1, 0.05, 3.24, 1.68)).toBeUndefined();
});

it('reads Markdown as plain lines', () => {
  expect(linesOf('## Goal\n\n**Fast** `api` [docs](https://x.y)\n---\n- one')).toEqual([
    { isHead: true, text: 'Goal' },
    { isHead: false, text: 'Fast api docs' },
    { isHead: false, text: '• one' },
  ]);
});

describe('your desk', () => {
  it('keeps each paper where it lies, and gives a free place to the next in line', () => {
    const papers = ['a', 'b', 'c'].map((id) => ({ id }));
    const ids = (list: ({ id: string } | undefined)[]) => list.map((paper) => paper?.id);
    expect(ids(placed([undefined, undefined], papers))).toEqual(['a', 'b']);
    expect(ids(placed(['a', 'b'], papers.slice(1)))).toEqual(['c', 'b']);
    expect(ids(placed(['a', 'b'], papers.slice(2)))).toEqual(['c', undefined]);
  });
});

it('fills the pallet before the truck takes it, and keeps what ships meanwhile for the next', () => {
  const crowd = { people: new Set(), things: new Map() } as unknown as Crowd;
  const director = new Director(crowd, false, { human: '' });
  const ship = (count: number) =>
    director.setCast(
      castOf(
        Array.from({ length: count }, (_, i) =>
          ticket(`s${i}`, {
            station: 'deploy',
            status: 'done',
            modified: new Date(i * 1000).toISOString(),
          }),
        ),
        PIPELINE,
      ).cast,
    );
  const loadFor = (seconds: number, isThere = true): number => {
    let left = 0;
    for (let t = 0; t < seconds; t += 0.1) {
      director.update(0.1);
      if (director.load(isThere)) left += 1;
    }
    return left;
  };
  // The ten from before: one full pallet is long gone, and two crates are there.
  ship(10);
  expect([...director.items.keys()]).toEqual(['s8', 's9']);
  ship(15);
  expect(loadFor(5)).toBe(0);
  ship(17);
  expect(loadFor(5, false)).toBe(0);
  expect(director.items.size).toBe(9);
  expect(loadFor(5)).toBe(1);
  expect([...director.items.keys()]).toEqual(['s16']);
});
