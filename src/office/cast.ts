// Who is on the floor, where, and why: forge's tickets as people. Nobody here is made up. A worker is
// a ticket's run, a line at your desk is the tickets that wait for you, and whoever has no ticket is
// free, and shown so.
import type {
  Pipeline,
  PipelineAgent,
  PipelineStation,
  RunEvent,
  TicketSummary,
} from '../api/types';
import { isBacklog, isDone, isStopped, isWaitingForChecks, isWorking } from '../lib/board';
import { placesOf } from './floor';
import { shippedAt } from './history';

/** The departments that work at desks. */
export const ROOMS = ['plan', 'build', 'review'] as const;
export type Room = PipelineStation['key'];

/** `work`: at a run. `wait`: for a person's decision. `stuck`: stopped. `free`: has no ticket. */
type Mood = 'work' | 'wait' | 'stuck' | 'free';

export interface Spot {
  /** The kind of place in layout.json. */
  kind: string;
  index: number;
}

export interface Member {
  key: string;
  agent: PipelineAgent;
  room: Room;
  /** A check and an advisor belong to the room; a worker belongs to a ticket, or is free. */
  role: 'worker' | 'check' | 'advisor';
  mood: Mood;
  spot: Spot;
  ticket?: TicketSummary;
}

export interface Cast {
  members: Member[];
  /** Tickets at each kind of place that holds things, not people. */
  shelf: TicketSummary[];
  belt: TicketSummary[];
  shipped: TicketSummary[];
  /** Tickets with an agent or in the line at your desk that no place is left for. */
  unseated: TicketSummary[];
}

/** The desk each worker took. Kept from one look at forge to the next, so nobody changes desks. */
export type Desks = ReadonlyMap<string, number>;

const workerKey = (ticket: TicketSummary, room: Room): string => `${ticket.id}:${room}`;

/** The worker a ticket is with. At intake forge is only about to hand it to the planner. */
const roomOf = ({ station }: TicketSummary): Room => (station === 'intake' ? 'plan' : station);

const since = (a: TicketSummary, b: TicketSummary): number =>
  (a.gate?.created ?? a.modified).localeCompare(b.gate?.created ?? b.modified);

const firstFree = (taken: Set<number>): number => {
  let index = 0;
  while (taken.has(index)) index += 1;

  return index;
};

/** Gives each a desk of a room, or a spot in the line: who has one keeps it. */
function seat(keys: string[], before: Desks): Map<string, number> {
  const kept = keys.filter((key) => before.has(key)).map((key) => [key, before.get(key)!] as const);
  const desks = new Map<string, number>(kept);
  const taken = new Set(desks.values());
  for (const key of keys) {
    if (desks.has(key)) continue;
    const index: number = firstFree(taken);
    taken.add(index);
    desks.set(key, index);
  }

  return desks;
}

/** So many crates fill the pallet, and then the truck takes them all. */
export const LOAD = 8;

export function castOf(
  tickets: TicketSummary[],
  { stations }: Pipeline,
  before: Desks = new Map(),
): { cast: Cast; desks: Desks } {
  const members: Member[] = [];
  const unseated: TicketSummary[] = [];
  const desks = new Map<string, number>();
  const inLine: TicketSummary[] = tickets
    .filter((t) => t.status === 'waiting' && t.gate)
    .sort(since);
  const spots: Map<string, number> = seat(
    inLine.map(({ id }) => `queue:${id}`),
    before,
  );

  for (const station of stations) {
    const room: Room = station.key;
    const worker = { agent: station.work, room, role: 'worker' } as const;
    const here: TicketSummary[] = tickets.filter((t) => roomOf(t) === room);
    const stopped: TicketSummary[] = here.filter(isStopped);
    const seated: TicketSummary[] = [...here.filter(isWorking), ...stopped].sort((a, b) =>
      a.created.localeCompare(b.created),
    );

    const kind = `seat:${room}`;
    const seats: Map<string, number> = seat(
      seated.map((t) => workerKey(t, room)),
      before,
    );
    for (const ticket of seated) {
      const key: string = workerKey(ticket, room);
      const index: number = seats.get(key)!;
      if (index >= placesOf(kind).length) {
        unseated.push(ticket);
        continue;
      }
      desks.set(key, index);
      const mood: Mood = stopped.includes(ticket) ? 'stuck' : 'work';
      members.push({ ...worker, key, ticket, mood, spot: { kind, index } });
    }

    for (const ticket of inLine) {
      const index: number = spots.get(`queue:${ticket.id}`)!;
      if (roomOf(ticket) !== room) continue;
      if (index >= placesOf('queue').length) {
        unseated.push(ticket);
        continue;
      }
      desks.set(`queue:${ticket.id}`, index);
      const spot: Spot = { kind: 'queue', index };
      members.push({ ...worker, key: workerKey(ticket, room), ticket, mood: 'wait', spot });
    }

    const isManned: boolean = members.some((m) => m.room === room && m.role === 'worker');
    if (!isManned) {
      const spot: Spot =
        room === 'deploy'
          ? { kind: 'staff:deploy', index: 0 }
          : { kind: 'idle', index: stations.indexOf(station) };
      members.push({ ...worker, key: `free:${room}`, mood: 'free', spot });
    }

    const staff = [
      ...(station.checks ?? []).map((agent) => ({ agent, role: 'check' as const })),
      ...(station.advisors ?? []).map((agent) => ({ agent, role: 'advisor' as const })),
    ].filter(({ agent }) => agent.enabled !== false);
    staff.slice(0, placesOf(`staff:${room}`).length).forEach(({ agent, role }, index) => {
      const spot: Spot = { kind: `staff:${room}`, index };
      members.push({ key: `staff:${room}:${agent.name}`, agent, room, role, mood: 'free', spot });
    });
  }

  const cast: Cast = {
    members,
    shelf: tickets.filter(isBacklog).sort((a, b) => a.rank - b.rank),
    belt: tickets.filter(isWaitingForChecks).sort(since),
    shipped: tickets.filter(isDone).sort((a, b) => shippedAt(b) - shippedAt(a)),
    unseated,
  };

  return { cast, desks };
}

const moodOf = (ticket: TicketSummary): Mood => {
  if (isStopped(ticket)) return 'stuck';

  return ticket.status === 'waiting' ? 'wait' : 'work';
};

/** How many tickets are in a mood, also those no place is left for. */
export const countOf = ({ members, unseated }: Cast, mood: Mood, room?: Room): number =>
  members.filter((m) => m.ticket && m.mood === mood && (!room || m.room === room)).length +
  unseated.filter((t) => moodOf(t) === mood && (!room || roomOf(t) === room)).length;

/** What an agent does right now, by the last line of its run's log. */
export type Act = 'start' | 'think' | 'read' | 'search' | 'edit' | 'command' | 'report' | 'error';

export interface Doing {
  act: Act;
  text: string;
  /** What it last said itself. */
  says?: string;
  time?: string;
}

const ACTS: Partial<Record<string, [act: Act, verb: string]>> = {
  read: ['read', 'Reading'],
  grep: ['search', 'Searching'],
  glob: ['search', 'Searching for'],
  edit: ['edit', 'Editing'],
  write: ['edit', 'Writing'],
  patch: ['edit', 'Editing'],
  shell: ['command', 'Running'],
  skill: ['read', 'Using the skill'],
};

const REPORT = 'subagent';
const split = (text: string): [tool: string, target: string] => {
  const [tool = ''] = text.split(' ', 1);

  return [tool, text.slice(tool.length + 1)];
};

export function doingIn(events: RunEvent[], titleOf: (agent: string) => string): Doing {
  const last: RunEvent | undefined = events.at(-1);
  if (!last) return { act: 'start', text: 'Getting ready' };
  const { type, text, time } = last;
  const says: string | undefined = events.findLast((e) => e.type === 'step')?.text;
  if (type === 'step') return { act: 'think', text, says, time };
  if (type === 'error') return { act: 'error', text, says, time };
  const [tool, target] = split(text);
  if (tool === REPORT)
    return { act: 'report', text: `Heard back from ${titleOf(target)}`, says, time };
  const [act, verb] = ACTS[tool] ?? ['command', `Using ${tool}`];

  return { act, text: target ? `${verb} ${target}` : verb, says, time };
}

/** A check or an advisor that gave the worker its answer. The log has only this, not when it began. */
interface Report {
  agent: string;
  seq: number;
  time: string;
}

export const reportsIn = (events: RunEvent[]): Report[] =>
  events
    .filter(({ type, text }) => type === 'tool' && split(text)[0] === REPORT)
    .map(({ seq, time, text }) => ({ agent: split(text)[1], seq, time }));
