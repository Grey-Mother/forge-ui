// "What did I miss?": the walk through the office since you were last here, as stops to look at and
// words to say. It ends at what needs you.
import type { TicketSummary } from '../api/types';
import { isStopped, isWaiting, isWorking } from '../lib/board';
import { duration, plural } from '../lib/format';
import { ROOM_TITLE, type Look } from './looking';
import type { Moment } from './history';
import type { Late } from './trouble';

export interface Stop {
  look: Look;
  title: string;
  says: string;
}

const MOST_SENT_BACK = 2;
const MOST_QUOTED = 160;

/** By its name: nobody says a key aloud, and the title beside it shows it. */
const name = ({ title }: TicketSummary): string => `“${title}”`;

const quote = (comment: string): string => {
  const text: string = comment.replace(/\s+/g, ' ').trim();

  return text.length > MOST_QUOTED ? `${text.slice(0, text.lastIndexOf(' ', MOST_QUOTED))}…` : text;
};

/** Each ticket once, by the last time it happened. */
const once = (moments: Moment[]): Moment[] => [
  ...new Map(moments.map((m) => [m.ticket.id, m])).values(),
];

const asked = (t: TicketSummary): string =>
  isStopped(t)
    ? "It got stuck, and won't move until you try it again."
    : t.gate?.kind === 'plan_approval'
      ? 'The plan is ready, and just needs your okay.'
      : t.gate?.kind === 'ui_check'
        ? 'The screens are ready, and need a look from you before the review starts.'
        : t.gate?.kind === 'budget'
          ? "It used up its budget, so it's your call whether it goes on."
          : "The code is done, and it's waiting for you to approve it.";

const are = (count: number): string => (count === 1 ? 'is' : 'are');

/** What goes on in a department, each in its own words. */
const BUSY: Record<'plan' | 'build' | 'review', (count: number) => string> = {
  plan: (n) => `Over in planning, they're working on ${plural(n, 'ticket')}.`,
  build: (n) => `The builders have their hands full with ${plural(n, 'ticket')}.`,
  review: (n) => `And ${plural(n, 'ticket')} ${are(n)} being reviewed as we speak.`,
};

export function tourOf(
  moments: Moment[],
  tickets: TicketSummary[],
  waiting: TicketSummary[],
  {
    failed,
    late,
    since,
    now,
  }: { failed: TicketSummary[]; late: Late[]; since: number; now: number },
): Stop[] {
  const of = (kind: Moment['kind']): Moment[] => once(moments.filter((m) => m.kind === kind));
  const shipped: Moment[] = of('shipped');
  const came: number = of('came').length;
  const sentBack: Moment[] = of('sentBack').toReversed();
  const isNews: boolean = shipped.length + came + sentBack.length > 0;
  const stops: Stop[] = [
    {
      look: 'all',
      title: `The last ${duration(now - since)}`,
      says: isNews
        ? `Hey, welcome back! While you were away, ${shipped.length ? plural(shipped.length, 'ticket') : 'nothing'} shipped, and ${came ? plural(came, 'new one') : 'nothing new'} came in.`
        : "Hey, welcome back! It's been quiet. Nothing shipped, and nothing new came in.",
    },
  ];
  const [latest, before] = shipped.toReversed();
  if (shipped.length)
    stops.push({
      look: 'done',
      title: `${shipped.length} shipped`,
      says: `The last one out the door was ${name(latest!.ticket)}.${before ? ` Just before that, it was ${name(before.ticket)}.` : ''}`,
    });
  for (const { ticket, station, comment } of sentBack.slice(0, MOST_SENT_BACK))
    stops.push({
      look: { ticket: ticket.id },
      title: `${ticket.key} was sent back`,
      says: `${name(ticket)} went back for another round on the ${station === 'plan' ? 'plan' : 'code'}.${comment ? ` The note was: ${quote(comment)}` : ''}`,
    });
  if (failed.length)
    stops.push({
      look: 'checks',
      title: `${plural(failed.length, 'ticket')} with failed checks`,
      says: `Uh-oh, see the smoke? The checks failed on ${name(failed[0]!)}${failed.length > 1 ? `, and on ${failed.length - 1} more` : ''}.`,
    });
  for (const ticket of tickets.filter(isStopped).slice(0, MOST_SENT_BACK))
    stops.push({
      look: { ticket: ticket.id },
      title: `${ticket.key} is stuck`,
      says: `${name(ticket)} is stuck. It stopped at ${ticket.station}, and won't move until someone tries it again.`,
    });
  for (const room of ['plan', 'build', 'review'] as const) {
    const count: number = tickets.filter((t) => t.station === room && isWorking(t)).length;
    const [latest] = late.filter((l) => l.room === room);
    if (!count && !latest) continue;
    stops.push({
      look: room,
      title: ROOM_TITLE[room],
      says: [
        count && BUSY[room](count),
        latest &&
          `${name(latest.ticket)} has been here for ${duration(latest.forMs)}, which is a lot longer than usual.`,
      ]
        .filter(Boolean)
        .join(' '),
    });
  }
  const [first] = waiting;
  stops.push({
    look: 'you',
    title: first ? `${plural(waiting.length, 'ticket')} for you` : 'Nothing needs you',
    says: first
      ? `And that brings us to you. ${waiting.length === 1 ? 'Just one thing needs you:' : `${waiting.length} tickets need you. ${isWaiting(first) ? 'The one waiting longest is' : "Let's start with"}`} ${name(first)}. ${asked(first)}`
      : "And that's it! Nothing needs you right now, so enjoy your coffee.",
  });

  return stops;
}
