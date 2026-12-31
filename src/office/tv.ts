// What the TV shows next: news first, and between news a round through the office.
import type { TicketSummary } from '../api/types';
import { plural } from '../lib/format';
import { countOf, type Cast, type Doing, type Room } from './cast';
import { ROOM_TITLE, type Look, type Shot } from './looking';

export interface Scene {
  look: Look;
  title: string;
  text: string;
  seconds: number;
}

const ROUND: (Shot | 'someone')[] = [
  'all',
  'plan',
  'someone',
  'build',
  'someone',
  'review',
  'wall',
  'checks',
  'someone',
  'trophies',
  'done',
  'you',
  'library',
];

/** The next stop of the round from `turn` that has something to show, and the turn after it. */
export function nextScene(
  turn: number,
  cast: Cast,
  doing: ReadonlyMap<string, Doing>,
): { scene: Scene; turn: number } {
  const { members, belt, shipped, shelf } = cast;
  const atWork = members.filter(({ mood }) => mood === 'work');
  const lines: number = countOf(cast, 'wait');
  const sceneAt = (at: number): Scene | undefined => {
    const stop = ROUND[at % ROUND.length]!;
    if (stop === 'someone') {
      const member = atWork[at % (atWork.length || 1)];
      if (!member?.ticket) return undefined;
      const { key, agent, ticket } = member;

      return {
        look: { member: key },
        title: `${agent.title}, ${ticket.key}`,
        text: doing.get(key)?.says ?? doing.get(key)?.text ?? ticket.title,
        seconds: 13,
      };
    }
    const inRoom = (room: Room): string | undefined => {
      const count: number = countOf(cast, 'work', room);

      return count ? `${count} at work` : undefined;
    };
    const texts: Record<Shot, string | undefined> = {
      all: `${countOf(cast, 'work')} at work, ${belt.length} in checks, ${shelf.length} waiting to start`,
      plan: inRoom('plan'),
      build: inRoom('build'),
      review: inRoom('review'),
      intake: undefined,
      wall: 'Spent today, shipped and the slowest department',
      checks: belt.length ? plural(belt.length, 'pull request') : undefined,
      done: shipped[0] ? `Last: ${shipped[0].key}, ${shipped[0].title}` : undefined,
      trophies: 'What the factory earned so far',
      you: lines ? `${plural(lines, 'ticket')} in line` : undefined,
      library: 'The newest work on the board',
    };
    const text: string | undefined = texts[stop];

    return text === undefined
      ? undefined
      : { look: stop, title: stop === 'all' ? 'The office' : ROOM_TITLE[stop], text, seconds: 12 };
  };
  let at: number = turn;
  let scene: Scene | undefined;
  // NOTE: the whole floor always has something to show, so this ends.
  while (!scene) scene = sceneAt(at++);

  return { scene, turn: at };
}

const MOVED: Partial<Record<TicketSummary['station'], string>> = {
  plan: 'goes to Plan',
  build: 'goes to Build',
  review: 'goes to Review',
};

/** What changed from one read of the tickets to the next, worth cutting to. */
export function newsOf(before: TicketSummary[], after: TicketSummary[]): Scene[] {
  const old = new Map(before.map((t) => [t.id, t]));

  return after.flatMap((t): Scene[] => {
    const was: TicketSummary | undefined = old.get(t.id);
    if (!was || t.status === 'done') return [];
    const cut = (title: string): Scene[] => [
      { look: { ticket: t.id }, title: `${t.key} ${title}`, text: t.title, seconds: 11 },
    ];
    if (t.gate && t.gate.id !== was.gate?.id) return cut('needs a person');
    if (t.status === 'failed' && was.status !== 'failed') return cut('stopped');
    const moved: string | undefined = MOVED[t.station];

    return moved && t.station !== was.station && t.status === 'in_progress' ? cut(moved) : [];
  });
}
