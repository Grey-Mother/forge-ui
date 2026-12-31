import {
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useSearchParams } from 'react-router';
import {
  useArtifacts,
  useArtifactsInFull,
  useCan,
  useHistory,
  usePipeline,
  useRunLog,
  useStats,
  useTicketQuietly,
  useTickets,
  useTicketsInFull,
} from '../api/queries';
import type {
  ArtifactSummary,
  GateDecision,
  ListedArtifact,
  Pipeline,
  RunEvent,
  RunSummary,
  Ticket,
  TicketSummary,
} from '../api/types';
import { ArtifactDialog, OpenInArtifacts } from '../components/ArtifactLink';
import { LibraryPanel } from '../components/LibraryPanel';
import { ModeBar, Replay, Tour, Tv, Ways, type Past } from '../components/OfficeModes';
import { PlanReader } from '../components/PlanReader';
import { RunLog, RunLogDialog } from '../components/RunLog';
import { Cut, latestPlan, Receipt, ReceiptTop, TicketPanel } from '../components/TicketPanel';
import { Icon } from '../components/ui';
import { COLUMNS, isStopped, isWaiting, isWorking, standingOf } from '../lib/board';
import { editPlanDraft, useDrafts, writeChanges } from '../lib/drafts';
import { cx, plural } from '../lib/format';
import { isStill, useMedia } from '../lib/media';
import { NO_DRAFT } from '../lib/planComments';
import { GATE_LABEL, STATION_LABEL } from '../lib/pipeline';
import { getPref, setPref, usePref } from '../lib/prefs';
import { useEscape, useShortcut } from '../lib/shortcut';
import {
  LOAD,
  ROOMS,
  castOf,
  countOf,
  doingIn,
  reportsIn,
  type Act,
  type Cast,
  type Desks,
  type Doing,
  type Member,
  type Room,
} from '../office/cast';
import type { Paper } from '../office/desk';
import { momentsOf } from '../office/history';
import { honoursOf } from '../office/honours';
import { tourOf } from '../office/tour';
import { failedChecks, lateOf } from '../office/trouble';
import { SHEETS, sheetsOf } from '../office/library';
import type { Corner } from '../office/looking';
import { numbersOf } from '../office/numbers';
import type { Row, Tone } from '../office/screens';
import type { Pick, World } from '../office/world';

/** How far back a check's answer is still news when it is first read. */
const NEWS_MS = 20_000;
/** In place of a replay's cut. */
const NOW = -1;
const PANEL_PX = 440;
const SHIPPED_MS = 9000;

const ACT_TONE: Record<Act, Tone> = {
  start: 'idle',
  think: 'wait',
  read: 'idle',
  search: 'idle',
  edit: 'done',
  command: 'work',
  report: 'work',
  error: 'stuck',
};

const toneOf = (t: TicketSummary): Tone => {
  if (isStopped(t)) return 'stuck';
  if (t.status === 'waiting') return 'wait';

  return t.status === 'done' ? 'done' : 'work';
};

const rowOf = (t: TicketSummary): Row => ({ name: t.key, text: t.title, tone: toneOf(t) });

/** The agent's name as a person says it, also for one that left the pipeline since. */
function titlesOf({ stations }: Pipeline): (name: string) => string {
  const titles = new Map(
    stations
      .flatMap(({ work, checks = [], advisors = [] }) => [work, ...checks, ...advisors])
      .map(({ name, title }) => [name, title]),
  );

  return (name) => titles.get(name) ?? name.replaceAll('_', ' ');
}

/** Whether a line of a log is new: after the last one seen, or on the first read, only just written. */
const isNews = (seq: number, time: string, seen?: number): boolean =>
  seen === undefined ? Date.now() - Date.parse(time) < NEWS_MS : seq > seen;

const MODES = ['tour', 'replay', 'tv'] as const;
type Mode = (typeof MODES)[number];

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** Away for longer than this, and the next look at the office is a new visit. */
const AWAY_MS = 30 * 60_000;

/** The time, good to half a minute. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);

    return () => clearInterval(timer);
  }, []);

  return now;
}

/** Since when you have not been here: a day at first, and never more than a week. */
function useLastVisit(): number {
  const [since] = useState(() => {
    const now: number = Date.now();
    const [from = NaN, seen = NaN] = getPref('visit').split(' ').map(Number);
    const was: number = now - seen > AWAY_MS ? seen : from;

    return Math.max(now - WEEK_MS, was || now - DAY_MS);
  });
  useEffect(() => {
    const note = () => !document.hidden && setPref('visit', `${since} ${Date.now()}`);
    note();
    const timer = setInterval(note, 60_000);

    return () => clearInterval(timer);
  }, [since]);

  return since;
}

/** What is open, kept in the address so that a reload or a link shows it again. */
function useOpen() {
  const [params, setParams] = useSearchParams();
  const ticketId: string | undefined = params.get('ticket') ?? undefined;
  const agent: string | undefined = params.get('agent') ?? undefined;
  const isReading: boolean = params.has('plan');
  const isLibrary: boolean = params.has('library');
  const artifactId: string | undefined = params.get('artifact') ?? undefined;
  const mode: Mode | undefined = MODES.find((m) => m === params.get('mode'));
  /** The log on someone's computer: of which ticket, and in which room. */
  const logOf: string | undefined = params.get('log') ?? undefined;
  const logRoom: Room | undefined = ROOMS.find((room) => room === params.get('room'));
  const show = useCallback(
    (
      next: Partial<
        Record<
          'ticket' | 'agent' | 'plan' | 'library' | 'artifact' | 'mode' | 'log' | 'room',
          string
        >
      > = {},
    ) => setParams(new URLSearchParams(next), { replace: true }),
    [setParams],
  );

  return { ticketId, agent, isReading, isLibrary, artifactId, mode, logOf, logRoom, show };
}

/** Reads one worker's log as it grows, and tells the page. Shows nothing itself. */
function Watcher({
  ticketId,
  run,
  onEvents,
}: {
  ticketId: string;
  run: RunSummary;
  onEvents: (events: RunEvent[]) => void;
}): ReactNode {
  const events: RunEvent[] | undefined = useRunLog(ticketId, run, false).log?.data;
  const tell = useEffectEvent(onEvents);
  useEffect(() => {
    if (events) tell(events);
  }, [events]);

  return null;
}

const runOf = (ticket: Ticket | undefined, room: Room): RunSummary | undefined =>
  ticket?.runs.findLast(({ station }) => station === room);

/** Seats everyone, and keeps their desks from one read of the tickets to the next. */
function useCast(tickets: TicketSummary[], pipeline: Pipeline): Cast {
  const [desks, setDesks] = useState<Desks>(new Map());
  const [seen, setSeen] = useState<{ tickets?: TicketSummary[]; pipeline?: Pipeline; cast: Cast }>(
    () => ({ cast: castOf([], pipeline).cast }),
  );
  if (seen.tickets === tickets && seen.pipeline === pipeline) return seen.cast;
  const next = castOf(tickets, pipeline, desks);
  setDesks(next.desks);
  setSeen({ tickets, pipeline, cast: next.cast });

  return next.cast;
}

type Stage = 'loading' | 'ready' | 'failed';

/** Starts the 3D scene in a canvas, and stops it with the page. */
function useWorld(
  onPick: (pick?: Pick) => void,
  onHover: (pick?: Pick) => void,
  onShipped: (tickets: TicketSummary[]) => void,
  onStand: () => void,
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [world, setWorld] = useState<World>();
  const [stage, setStage] = useState<Stage>('loading');
  const [isLocked, setIsLocked] = useState(false);
  const pick = useEffectEvent(onPick);
  const hover = useEffectEvent(onHover);
  const ship = useEffectEvent(onShipped);
  const stand = useEffectEvent(onStand);

  useEffect(() => {
    let made: World | undefined;
    let isOff = false;
    const start = async () => {
      // three.js is only for this page.
      const { World: Made } = await import('../office/world');
      if (isOff || !canvas.current) return;
      const style: CSSStyleDeclaration = getComputedStyle(document.documentElement);
      const colorOf = (name: string): string => style.getPropertyValue(name).trim();
      made = new Made(
        canvas.current,
        {
          onPick: (p) => pick(p),
          onHover: (p) => hover(p),
          onLock: setIsLocked,
          onShipped: (t) => ship(t),
          onStand: () => stand(),
        },
        isStill(),
        { human: colorOf('--color-human'), ink: colorOf('--color-claude') },
      );
      if (import.meta.env.DEV) Object.assign(window, { office: made });
      setWorld(made);
      await made.load();
      if (!isOff) setStage('ready');
    };
    start().catch((error: unknown) => {
      console.error(error);
      if (!isOff) setStage('failed');
    });

    return () => {
      isOff = true;
      made?.dispose();
    };
  }, []);

  return { canvas, world, stage, isLocked };
}

/** The boards on the walls: each department, how much it has, and which tickets. */
function useBoards(world: World | undefined, stage: Stage, cast: Cast, waiting: number) {
  useEffect(() => {
    if (!world || stage !== 'ready') return;
    for (const room of ROOMS) {
      const here: TicketSummary[] = [
        ...cast.members.flatMap((m) => (m.room === room && m.ticket ? [m.ticket] : [])),
        ...cast.unseated.filter((t) => t.station === room),
      ];
      const count = (tone: Tone): number => here.filter((t) => toneOf(t) === tone).length;
      const parts: string[] = [
        count('work') ? `${count('work')} at work` : '',
        count('wait') ? `${count('wait')} waiting for you` : '',
        count('stuck') ? `${count('stuck')} stopped` : '',
      ].filter(Boolean);
      const order: Tone[] = ['wait', 'stuck', 'work'];
      world.setBoard(room, {
        title: STATION_LABEL[room],
        count: here.length,
        note: parts.join('\n') || 'Nothing here now',
        rows: here
          .toSorted((a, b) => order.indexOf(toneOf(a)) - order.indexOf(toneOf(b)))
          .map(rowOf),
      });
    }
    const { shelf, belt, shipped } = cast;
    world.setBoard('intake', {
      title: 'Backlog',
      count: shelf.length,
      note: 'Waiting to start',
      rows: shelf.map((t) => ({ ...rowOf(t), tone: 'idle' as const })),
    });
    const small = (title: string, count: number, note: string) => ({
      title,
      count,
      note,
      rows: [],
    });
    world.setBoard('checks', small('Checks', belt.length, 'Waiting for GitHub'));
    const toGo: number = LOAD - (shipped.length % LOAD);
    world.setBoard('done', small('Shipped', shipped.length, `Truck leaves\nin ${toGo} more`));
    if (waiting) world.setSaying('you', String(waiting), 'waiting for you', 'wait');
    else world.setSaying('you', '✓', 'nothing waits for you', 'done');
    if (belt.length) world.setSaying('checks', String(belt.length), 'in checks', 'wait');
    else world.setSaying('checks', 'Idle', 'no pull requests', 'idle');
  }, [world, stage, cast, waiting]);
}

/** Forge's numbers of the last days, for the wall. */
function useNumbers(world: World | undefined, stage: Stage) {
  const { data, error } = useStats();
  useEffect(() => {
    if (!world || stage !== 'ready') return;
    if (!data) world.setNumbers(error ? 'No numbers from forge now' : 'Adding it all up…');
    else world.setNumbers(numbersOf(data));
  }, [world, stage, data, error]);
}

/** Failed checks and late tickets, for the floor to show. In a replay there are none: that is now. */
function useTrouble(
  world: World | undefined,
  stage: Stage,
  tickets: TicketSummary[],
  full: Ticket[],
  isPast: boolean,
  now: number,
) {
  const { data: stats } = useStats();
  const failed: TicketSummary[] = failedChecks(tickets);
  const late = lateOf(tickets, full, stats, now);
  useEffect(() => {
    if (world && stage === 'ready')
      world.setTrouble(!isPast && failed.length > 0, isPast ? [] : late);
  });

  return { failed, late };
}

const NO_ARTIFACTS: ListedArtifact[] = [];

/** Every artifact, with the newest of them pinned to the whiteboard. */
function useLibrary(world: World | undefined, stage: Stage, tickets: TicketSummary[]) {
  const { data, error, refetch } = useArtifacts();
  const listed: ListedArtifact[] = data ?? NO_ARTIFACTS;
  const newest = useMemo(() => listed.slice(0, SHEETS), [listed]);
  const full = useArtifactsInFull(newest);
  // A plan or a design comes when a ticket moves on.
  const moves: string = tickets.map((t) => `${t.id}${t.station}${t.status}`).join();
  useEffect(() => void refetch(), [moves, refetch]);
  const note: string = data
    ? data.length > SHEETS
      ? `the newest ${SHEETS} of ${data.length}`
      : data.length
        ? ''
        : 'none yet'
    : error
      ? 'no answer from forge now'
      : '';
  // NOTE: the contents are a new list each time; the board itself knows when nothing changed.
  useEffect(() => {
    if (world && stage === 'ready') world.setLibrary(sheetsOf(newest, full), note);
  });

  return { listed: data, problem: error?.message };
}

/** The words over someone's head. A button too, so the keyboard reaches everyone. */
function Label({
  world,
  id,
  tone,
  name,
  text,
  isOpen,
  isQuiet = false,
  onOpen,
  onPoint,
  describe,
}: {
  world: World;
  id: string;
  tone: Tone;
  name: string;
  text: string;
  isOpen: boolean;
  /** Seen only once the keyboard is on it. */
  isQuiet?: boolean;
  onOpen: () => void;
  /** The mouse is on it, or left it. */
  onPoint: (isOn: boolean) => void;
  describe: string;
}) {
  const place = useCallback(
    (el: HTMLButtonElement | null) => {
      if (!el) return;
      world.labels.set(id, el);
      return () => {
        world.labels.delete(id);
      };
    },
    [world, id],
  );

  return (
    <button
      ref={place}
      type="button"
      hidden
      data-tone={tone}
      data-quiet={isQuiet || undefined}
      aria-label={describe}
      aria-pressed={isOpen}
      onClick={onOpen}
      onPointerEnter={() => onPoint(true)}
      onPointerLeave={() => onPoint(false)}
      className="of-label"
    >
      <i aria-hidden="true" />
      <b>{name}</b>
      <span>{text}</span>
    </button>
  );
}

function Labels({
  world,
  cast,
  doing,
  isPast,
  open,
  hovered,
  onOpen,
  onHover,
}: {
  world: World;
  cast: Cast;
  doing: ReadonlyMap<string, Doing>;
  /** In a replay there are no logs, only who had what. */
  isPast: boolean;
  open: { ticketId?: string; agent?: string };
  hovered?: Pick;
  onOpen: (pick: Pick) => void;
  onHover: (pick?: Pick) => void;
}) {
  const isHovered = (pick: Pick): boolean => JSON.stringify(pick) === JSON.stringify(hovered);

  return (
    <div className="pointer-events-none absolute inset-0 isolate overflow-hidden">
      {cast.members.map((member) => {
        const { key, agent, ticket, mood } = member;
        const pick: Pick = { kind: 'member', key };
        const isOpen: boolean = open.agent === key || (!!ticket && open.ticketId === ticket.id);
        const text: string =
          mood === 'work'
            ? isPast
              ? WORKS_ON[member.room]
              : (doing.get(key)?.text ?? 'Getting ready')
            : ticket
              ? standingOf(ticket)
              : saysFree(member);
        return (
          <Label
            key={key}
            world={world}
            id={key}
            tone={ticket ? toneOf(ticket) : 'idle'}
            name={ticket ? ticket.key : agent.title}
            text={text}
            isOpen={isOpen}
            // Who has no ticket says their name only when asked.
            isQuiet={!ticket && !isOpen && !isHovered(pick)}
            onOpen={() => onOpen(pick)}
            onPoint={(isOn) => onHover(isOn ? pick : undefined)}
            describe={`${agent.title}${ticket ? `, ${ticket.key} ${ticket.title}` : ''}: ${text}`}
          />
        );
      })}
      {[...cast.belt, ...cast.shelf, ...cast.shipped].map((ticket) => {
        const pick: Pick = { kind: 'ticket', id: ticket.id };
        const isOpen: boolean = open.ticketId === ticket.id;
        const isOnBelt: boolean = cast.belt.includes(ticket);
        if (!isOnBelt && !isOpen && !isHovered(pick)) return null;
        return (
          <Label
            key={ticket.id}
            world={world}
            id={`ticket:${ticket.id}`}
            tone={isOnBelt ? 'work' : toneOf(ticket)}
            name={ticket.key}
            text={isOnBelt ? 'Waiting for checks' : ticket.title}
            isOpen={isOpen}
            onOpen={() => onOpen(pick)}
            onPoint={(isOn) => onHover(isOn ? pick : undefined)}
            describe={`${ticket.key} ${ticket.title}: ${standingOf(ticket)}`}
          />
        );
      })}
    </div>
  );
}

const WORKS_ON: Record<Room, string> = {
  plan: 'Planning',
  build: 'Building',
  review: 'Reviewing',
  deploy: 'Shipping',
};

const saysFree = ({ role }: Member): string =>
  role === 'worker' ? 'Free, no ticket now' : 'Ready when a worker asks';

/** What each department last did on a ticket, the newest first. */
function Logs({ ticket }: { ticket: Ticket }) {
  const runs: RunSummary[] = ROOMS.flatMap((room) => runOf(ticket, room) ?? [])
    .filter(({ status }) => status !== 'requested')
    .toSorted((a, b) => b.created.localeCompare(a.created));
  if (!runs.length) return null;

  return (
    <Cut title="What the agents did">
      <div className="flex flex-col gap-2.5">
        {runs.map((run, i) => (
          <section key={run.id} aria-label={STATION_LABEL[run.station]}>
            <h4 className="text-muted mb-1 text-caption">{STATION_LABEL[run.station]}</h4>
            <RunLog
              ticketId={ticket.id}
              run={run}
              startsOpen={i === 0}
              asToday={<p className="text-muted text-body">No log.</p>}
            />
          </section>
        ))}
      </div>
    </Cut>
  );
}

/** What an agent is, and what it does this minute. */
function AgentPanel({
  member,
  ticket,
  run,
  doing,
  onTicket,
  onSlap,
  onClose,
}: {
  member: Member;
  ticket?: TicketSummary;
  run?: RunSummary;
  doing?: Doing;
  onTicket: (id: string) => void;
  onSlap: () => void;
  onClose: () => void;
}) {
  const { agent, room, mood } = member;
  const isAtWork: boolean = mood === 'work';

  return (
    <Receipt>
      <header className="flex flex-none flex-col gap-1.5 pt-4 pr-3.5 pb-3 pl-5">
        <ReceiptTop onClose={onClose}>
          <span className="text-[12.5px] font-medium text-(--tk-text)">{STATION_LABEL[room]}</span>
          {agent.model && (
            <>
              <i className="bg-muted size-[3px] rounded-full" />
              <span className="text-muted font-mono text-caption">{agent.model}</span>
            </>
          )}
        </ReceiptTop>
        <h2 className="text-title font-semibold">{agent.title}</h2>
        <p className="text-muted text-body">{agent.description}</p>
      </header>
      <div className="mx-5 flex min-h-0 flex-auto flex-col gap-4 overflow-y-auto border-t border-dashed border-(--tk-faint) pt-4 pb-5">
        <section aria-label="Now" aria-live="polite" className="flex gap-3">
          <i
            aria-hidden="true"
            className={cx('mt-1 size-3 flex-none rounded-full', isAtWork ? 'tk-blob' : 'bg-dim')}
          />
          <div className="min-w-0">
            <p
              className={cx(
                'text-subtitle font-semibold [overflow-wrap:anywhere]',
                isAtWork && 'tk-shim',
              )}
            >
              {isAtWork ? (doing?.text ?? 'Getting ready') : saysFree(member)}
            </p>
            {doing?.says && doing.says !== doing.text && (
              <p className="text-muted mt-1 text-body [overflow-wrap:anywhere]">“{doing.says}”</p>
            )}
          </div>
        </section>
        {ticket && (
          <button
            type="button"
            onClick={() => onTicket(ticket.id)}
            className="tk-line hover:bg-panel2 flex items-center gap-3 rounded-lg px-3.5 py-3 text-left transition-colors"
          >
            <span className="min-w-0 flex-1">
              <span className="text-muted block font-mono text-caption">{ticket.key}</span>
              <span className="block text-subtitle font-semibold">{ticket.title}</span>
            </span>
            <Icon name="right" size={14} />
          </button>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="tk-btn tk-line" onClick={onSlap}>
            Slap
            <kbd className="tk-kbd">E</kbd>
          </button>
          <p className="text-muted text-caption">Only here. The real agent works no faster.</p>
        </div>
        {ticket && run && (
          <RunLog
            ticketId={ticket.id}
            run={run}
            startsOpen
            asToday={<p className="text-muted text-body">No log yet.</p>}
          />
        )}
      </div>
    </Receipt>
  );
}

/** The bar on top: where to look, and what needs you. */
function Bar({
  cast,
  waiting,
  isWalking,
  onRoom,
  onLibrary,
  onYou,
  onAll,
}: {
  cast: Cast;
  waiting: TicketSummary[];
  isWalking: boolean;
  onRoom: (room: Corner) => void;
  onLibrary: () => void;
  onYou: () => void;
  onAll: () => void;
}) {
  const inRoom = (room: Room): number => countOf(cast, 'work', room) + countOf(cast, 'stuck', room);
  const rooms: [id: Corner, name: string, count: number, does: string][] = [
    ['intake', 'Backlog', cast.shelf.length, 'Waiting to start.'],
    ...ROOMS.map((room): [Corner, string, number, string] => [
      room,
      STATION_LABEL[room],
      inRoom(room),
      COLUMNS.find((c) => c.id === room)?.does ?? '',
    ]),
    ['checks', 'Checks', cast.belt.length, 'Pull requests wait for GitHub.'],
    ['done', 'Shipped', cast.shipped.length, 'Merged.'],
  ];

  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-start gap-3 px-7 pt-[22px] max-sm:px-4 max-sm:pt-4">
      <h1 className="sr-only">Office</h1>
      {!isWalking && (
        <nav
          aria-label="Departments"
          className="tk-pop pointer-events-auto flex max-w-full overflow-x-auto rounded-[9px] p-1 [scrollbar-width:none]"
        >
          <button type="button" className="tk-btn h-7 px-2.5" onClick={onAll}>
            Whole floor
          </button>
          <button type="button" className="tk-btn h-7 px-2.5" onClick={() => onRoom('wall')}>
            Numbers
          </button>
          <button type="button" className="tk-btn h-7 px-2.5" onClick={onLibrary}>
            Library
          </button>
          {rooms.map(([id, name, count, does]) => (
            <button
              key={id}
              type="button"
              title={does}
              className="tk-btn h-7 gap-1.5 px-2.5"
              onClick={() => onRoom(id)}
            >
              {name}
              <span className="text-muted font-mono text-caption">{count}</span>
            </button>
          ))}
        </nav>
      )}
      {waiting.length > 0 && (
        <button type="button" onClick={onYou} className="of-you tk-btn pointer-events-auto ml-auto">
          <i aria-hidden="true" />
          {plural(waiting.length, 'ticket')} {waiting.length === 1 ? 'needs' : 'need'} you
        </button>
      )}
    </header>
  );
}

function Hints({
  isBeside,
  isWalking,
  isLocked,
  isAimed,
  sheet,
  isOnComputer,
  isOnChair,
  isSeated,
  papers,
  onWalk,
  onSit,
}: {
  /** A panel takes the right side. */
  isBeside: boolean;
  isWalking: boolean;
  isLocked: boolean;
  /** The mouse is on a person. */
  isAimed: boolean;
  /** What the mouse is on, when that is a sheet on the whiteboard. */
  sheet?: string;
  /** The mouse is on a computer. */
  isOnComputer: boolean;
  /** The mouse is on your chair. */
  isOnChair: boolean;
  isSeated: boolean;
  /** How many decisions lie on your desk. */
  papers: number;
  onWalk: () => void;
  /** Sits down, or stands up. */
  onSit: () => void;
}) {
  const hasMouse: boolean = useMedia('(pointer: fine)');
  const help: string = sheet
    ? `${sheet}: click to read`
    : isOnComputer
      ? 'Click to open the log'
      : isOnChair
        ? 'Click to sit down at your desk'
        : isSeated
          ? `${papers ? 'Click a paper to decide it' : 'Nothing waits for you'}, drag to look round${hasMouse ? ', W A S D to walk off' : ''}`
          : isAimed
            ? `Click to see the work, E to slap${isWalking ? ' when close' : ''}`
            : !isWalking
              ? hasMouse
                ? 'Drag to move, right-drag to turn, scroll to zoom'
                : 'Drag to move, two fingers to turn and zoom'
              : hasMouse
                ? isLocked
                  ? 'W A S D to walk, E to slap who is close, Esc to free the mouse'
                  : 'W A S D to walk and look round, E to slap who is close'
                : 'Tap the floor to walk, drag to look round';

  return (
    <div
      className={cx(
        'pointer-events-none absolute inset-x-0 bottom-6 z-10 flex flex-col items-center gap-2.5 max-sm:bottom-20',
        isBeside && 'right-[440px]',
      )}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onWalk}
          className="tk-btn tk-pri pointer-events-auto shadow-lift"
        >
          {isWalking ? 'Back to the whole floor' : 'Walk in'}
          {hasMouse && <kbd className="tk-kbd">F</kbd>}
        </button>
        <button type="button" onClick={onSit} className="tk-btn tk-pop pointer-events-auto">
          {isSeated ? 'Stand up' : 'Sit at your desk'}
          {hasMouse && <kbd className="tk-kbd">B</kbd>}
        </button>
      </div>
      {/* On a phone the three ways to watch are here. */}
      <p
        className={cx(
          'tk-pop text-muted rounded-md px-2.5 py-1 text-caption',
          !isWalking && 'max-sm:hidden',
        )}
      >
        {help}
      </p>
    </div>
  );
}

function Office() {
  const tickets: TicketSummary[] = useTickets();
  const pipeline: Pipeline = usePipeline();
  const [past, setPast] = useState<Past>();
  const shown: TicketSummary[] = past?.tickets ?? tickets;
  const cast: Cast = useCast(shown, pipeline);
  const open = useOpen();
  const {
    ticketId,
    agent: agentKey,
    isReading,
    isLibrary,
    artifactId,
    mode,
    logOf,
    logRoom,
    show,
  } = open;
  const since: number = useLastVisit();
  const [followed, setFollowed] = useState<string>();
  const now: number = useNow();
  const [weekAgo] = useState(now - WEEK_MS);
  const drafts = useDrafts();
  const isDark: boolean = usePref('theme') === 'dark';
  const isNarrow: boolean = useMedia('(max-width: 699px)');
  const [hovered, setHovered] = useState<Pick>();
  const [isWalking, setIsWalking] = useState(false);
  /** In your chair. That counts as walking too. */
  const [isSeated, setIsSeated] = useState(false);
  const [shipped, setShipped] = useState<TicketSummary[]>([]);
  const isMuted: boolean = usePref('sound') === 'off';
  const [doing, setDoing] = useState<ReadonlyMap<string, Doing>>(new Map());
  const reported = useRef(new Map<string, number>());

  const working: TicketSummary[] = useMemo(() => tickets.filter(isWorking), [tickets]);
  const { tickets: inFull } = useTicketsInFull(working);
  const titleOf = useMemo(() => titlesOf(pipeline), [pipeline]);

  // The list stays open behind what was opened from it.
  const behind = isLibrary ? { library: '1' } : {};
  const openArtifact = (id: string) => show({ ...behind, artifact: id });
  const openPick = (pick?: Pick) => {
    // In a replay a click follows a ticket; a tour and the TV go their own way.
    if (mode) {
      const held: string | undefined =
        pick?.kind === 'member' || pick?.kind === 'computer'
          ? cast.members.find(({ key }) => key === pick.key)?.ticket?.id
          : pick?.kind === 'ticket'
            ? pick.id
            : undefined;
      if (mode === 'replay' && held) setFollowed(held);
      return undefined;
    }
    if (!pick) return ticketId || agentKey || isLibrary ? show() : undefined;
    if (pick.kind === 'chair') {
      setIsWalking(true);
      return setIsSeated(true);
    }
    if (pick.kind === 'library') return show({ library: '1' });
    if (pick.kind === 'artifact') return openArtifact(pick.id);
    const member: Member | undefined =
      pick.kind === 'ticket' ? undefined : cast.members.find(({ key }) => key === pick.key);
    // Before its first run there is no log: then the agent's own panel says so.
    const working: Ticket | undefined = inFull.find(({ id }) => id === member?.ticket?.id);
    if (pick.kind === 'computer' && member?.ticket && runOf(working, member.room))
      return show({ log: member.ticket.id, room: member.room });
    // Who waits for you, or stands still, needs the ticket's own panel: that has the buttons.
    const needsYou: boolean = member?.mood === 'wait' || member?.mood === 'stuck';
    if (pick.kind === 'ticket') show({ ticket: pick.id });
    else if (needsYou && member?.ticket) show({ ticket: member.ticket.id });
    else show({ agent: pick.key });
  };
  const { canvas, world, stage, isLocked } = useWorld(
    openPick,
    setHovered,
    // A replay says itself what shipped.
    (landed) => mode !== 'replay' && setShipped(landed),
    () => setIsSeated(false),
  );

  const ticket: TicketSummary | undefined = tickets.find(({ id }) => id === ticketId);
  const member: Member | undefined = cast.members.find(({ key }) => key === agentKey);
  const read = useTicketQuietly(ticket?.id);
  const plan: ArtifactSummary | undefined = latestPlan(read.ticket);
  const logged: Ticket | undefined = useTicketQuietly(logOf).ticket;
  const loggedRun: RunSummary | undefined = logRoom && runOf(logged, logRoom);
  const library = useLibrary(world, stage, tickets);
  const artifact: ListedArtifact | undefined = library.listed?.find(({ id }) => id === artifactId);
  const isListOpen: boolean = isLibrary && !ticket && !member;
  const isOpen: boolean = !!ticket || !!member || isListOpen;
  const isOverPage: boolean = !!artifact || !!loggedRun;
  /** A tour and a replay have their words at the bottom. */
  const hasBar: boolean = mode === 'tour' || mode === 'replay';
  const isReaderOpen: boolean = isReading && !!ticket && !!plan;
  const canDecide: boolean = useCan('gates:decide');
  const canRetry: boolean = useCan('tickets:write');
  const needsYou = (t: TicketSummary): boolean => isWaiting(t) && (t.gate ? canDecide : canRetry);
  // As the board counts them: what stopped needs a person too, after what waits for a decision.
  const waiting: TicketSummary[] = tickets
    .filter(needsYou)
    .toSorted((a, b) => (a.gate?.created ?? '9').localeCompare(b.gate?.created ?? '9'));

  useEffect(() => world?.setDark(isDark), [world, isDark]);
  useEffect(() => {
    if (isSeated) world?.sit();
    else world?.stand();
  }, [world, isSeated]);
  const cut: number = past?.cut ?? NOW;
  const lastCut = useRef(NOW);
  useEffect(() => {
    if (!world) return;
    world.setCast(cast, cut !== lastCut.current);
    lastCut.current = cut;
    if (cut === NOW) return;
    for (const { key, room, mood, ticket: held } of cast.members)
      if (mood === 'work' && held)
        world.setDoing(
          key,
          `${held.key} · ${held.title}`,
          { act: 'start', text: WORKS_ON[room] },
          [],
        );
  }, [world, cast, cut]);
  useBoards(world, stage, cast, shown.filter(needsYou).length);
  useNumbers(world, stage);
  const papers: Paper[] = past
    ? []
    : waiting.flatMap(({ id, key, title, gate }) =>
        gate
          ? [
              {
                id: gate.id,
                ticketId: id,
                key,
                title,
                asks: GATE_LABEL[gate.kind],
                since: gate.created,
              },
            ]
          : [],
      );
  // NOTE: a new list each time; a paper itself knows when nothing on it changed.
  useEffect(() => {
    if (world && stage === 'ready') world.setPapers(papers);
  });
  const { data: history, error: historyError } = useHistory(tickets, weekAgo, stage === 'ready');
  const trouble = useTrouble(world, stage, tickets, inFull, !!past, now);
  useEffect(() => {
    if (world && stage === 'ready') world.setHonours(honoursOf(tickets, history, now));
  }, [world, stage, tickets, history, now]);
  const missed = useMemo(() => momentsOf(history ?? [], since), [history, since]);
  useEffect(() => world?.setSound(!isMuted), [world, isMuted]);
  useEffect(() => {
    if (!shipped.length) return;
    const timer = setTimeout(() => setShipped([]), SHIPPED_MS);
    return () => clearTimeout(timer);
  }, [shipped]);
  useEffect(() => {
    if (!world) return;
    world.cover(isOpen && !isNarrow ? PANEL_PX : 0, isOpen && isNarrow ? 0.55 : hasBar ? 0.2 : 0);
    // The mouse is needed for what just opened.
    if (isOpen || isOverPage) world.unlock();
    else world.relock();
  }, [world, isOpen, isOverPage, isNarrow, hasBar]);
  const pointed: string | undefined = hovered?.kind === 'artifact' ? hovered.id : undefined;
  useEffect(() => world?.point(pointed), [world, pointed]);
  useEffect(() => {
    if (world && stage === 'ready' && isListOpen && !isWalking) world.lookAtRoom('library');
    // NOTE: only as the list opens; whoever then steps back from the board keeps their view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world, stage, isListOpen]);

  // NOTE: only when something else opens: a ticket that moves on keeps the view on who has it now.
  const openTicketId: string | undefined = ticket?.id;
  const openKey: string | undefined = member?.key;
  useEffect(() => {
    if (!world || stage !== 'ready') return;
    if (openTicketId) world.select({ kind: 'ticket', id: openTicketId });
    else world.select(openKey ? { kind: 'member', key: openKey } : undefined);
  }, [world, stage, openTicketId, openKey]);

  const onEvents = (key: string, room: Room, name: string, events: RunEvent[]) => {
    const next: Doing = doingIn(events, titleOf);
    setDoing((before) => new Map(before).set(key, next));
    const lines: Row[] = events.slice(-7).map((event) => {
      const { act, text } = doingIn([event], titleOf);

      return { name, text, tone: ACT_TONE[act] };
    });
    world?.setDoing(key, name, next, lines);
    const seen: number | undefined = reported.current.get(key);
    for (const { agent, seq, time } of reportsIn(events)) {
      if (isNews(seq, time, seen)) world?.report(key, room, agent);
    }
    reported.current.set(key, events.at(-1)?.seq ?? -1);
  };

  const current = useRef<string>(undefined);
  useEffect(() => {
    current.current = ticketId;
    return () => {
      current.current = undefined;
    };
  }, [ticketId]);
  // The gate whose decision is open over the office.
  const [gateId, setGateId] = useState<string>();
  // The panel closes, so that the ticket can be seen being carried on.
  const onDecided = (id: string, decision?: GateDecision) => {
    if (decision) world?.stamp(id, decision);
    // NOTE: forge can answer long after you went on, to another ticket or off the page.
    if (current.current !== id) return;
    show();
    setTimeout(() => world?.watch(id), 400);
  };

  const enter = (next: Mode) => {
    if (isWalking) toggleWalk();
    setFollowed(undefined);
    show({ mode: next });
  };
  const toggleWalk = () => {
    if (!world || stage !== 'ready' || mode) return;
    if (isWalking) world.rise();
    else world.walk();
    setIsWalking(!isWalking);
    setIsSeated(false);
  };
  const toggleSeat = () => {
    if (!world || stage !== 'ready' || mode) return;
    setIsWalking(true);
    setIsSeated(!isSeated);
  };
  const leaveMode = () => {
    show();
    if (mode) world?.lookOver();
  };
  // Under the open plan the office stands still.
  const inOffice = (run: () => void) => () => (isReaderOpen ? undefined : run());
  useShortcut('f', inOffice(toggleWalk));
  useShortcut('b', inOffice(toggleSeat));
  const toggleSound = () => setPref('sound', isMuted ? '' : 'off');
  useShortcut('m', inOffice(toggleSound));
  const holderOf = (id?: string): string | undefined =>
    id ? cast.members.find((m) => m.ticket?.id === id)?.key : undefined;
  // Who is pointed at, be it by the papers in their hands.
  const aimedAt: string | undefined =
    hovered?.kind === 'member' || hovered?.kind === 'computer'
      ? hovered.key
      : holderOf(hovered?.kind === 'ticket' ? hovered.id : undefined);
  const sheet: ListedArtifact | undefined = library.listed?.find(({ id }) => id === pointed);
  const openPerson: string | undefined = openKey ?? holderOf(openTicketId);
  useShortcut(
    'e',
    inOffice(() => {
      if (!mode) world?.slap(aimedAt ?? openPerson, !aimedAt && !!openPerson);
    }),
  );
  useEscape(() => {
    if (isReaderOpen && ticketId) show({ ticket: ticketId });
    else if (isOpen || mode) leaveMode();
    else if (isSeated) toggleSeat();
    else if (isWalking) toggleWalk();
  });

  if (stage === 'failed')
    return (
      <div className="grid h-dvh place-items-center px-6">
        <div className="max-w-[42ch] text-center">
          <h1 className="text-title font-semibold">The office can’t open here</h1>
          <p className="text-muted mt-1 text-body">
            It needs WebGL 2, and its models from this site. Reload the page, or use the board: it
            has the same tickets.
          </p>
          <a href="/tickets" className="tk-btn tk-pri mt-4">
            Go to the board
          </a>
        </div>
      </div>
    );

  return (
    <div
      className={cx(
        'overflow-clip',
        // The TV has nothing but the office on it.
        mode === 'tv'
          ? 'bg-bg fixed inset-0 z-50'
          : 'relative -mb-6 h-dvh min-h-[480px] max-sm:-mb-20',
      )}
    >
      <div inert={isReaderOpen} className="absolute inset-0">
        <div className="absolute inset-0">
          <canvas
            ref={canvas}
            role="img"
            aria-label="The office from above, with every agent and ticket in it"
            className={cx(
              'block size-full touch-none transition-opacity duration-500',
              stage === 'loading' && 'opacity-0',
            )}
          />
        </div>
        {stage === 'loading' && (
          <p
            role="status"
            className="text-muted absolute inset-0 grid place-items-center text-body"
          >
            Opening the office…
          </p>
        )}
        {world && stage === 'ready' && (
          <>
            <Labels
              world={world}
              cast={cast}
              doing={doing}
              isPast={!!past}
              open={open.agent || open.ticketId ? { ticketId, agent: agentKey } : {}}
              hovered={hovered}
              onOpen={openPick}
              onHover={setHovered}
            />
            {isLocked && <i aria-hidden="true" className="of-aim" data-on={!!hovered} />}
            {!mode && (
              <Bar
                cast={cast}
                waiting={waiting}
                isWalking={isWalking}
                onRoom={(room) => world.lookAtRoom(room)}
                onLibrary={() => {
                  show({ library: '1' });
                  world.lookAtRoom('library');
                }}
                onYou={() => waiting[0] && show({ ticket: waiting[0].id })}
                onAll={() => {
                  show();
                  world.lookOver();
                }}
              />
            )}
            {hasBar && !history && (
              <ModeBar label="What happened">
                <div className="flex items-center gap-4">
                  <p role="status" className="text-muted flex-1 text-body">
                    {historyError
                      ? `Forge did not say what happened: ${historyError.message}`
                      : 'Reading what happened…'}
                  </p>
                  <button type="button" className="tk-btn" onClick={leaveMode}>
                    Back to now
                  </button>
                </div>
              </ModeBar>
            )}
            {mode === 'replay' && history && (
              <Replay
                world={world}
                history={history}
                tickets={tickets}
                followed={followed}
                onFollow={setFollowed}
                onPast={setPast}
                onClose={leaveMode}
              />
            )}
            {mode === 'tour' && history && (
              <Tour
                world={world}
                stops={tourOf(missed, tickets, waiting, { ...trouble, since, now })}
                // The voice is a big download, so not on a phone.
                isMuted={isMuted || isNarrow}
                onEnd={() => show(waiting[0] && { ticket: waiting[0].id })}
                onClose={leaveMode}
              />
            )}
            {mode === 'tv' && (
              <Tv
                world={world}
                cast={cast}
                doing={doing}
                tickets={tickets}
                shipped={shipped}
                onClose={leaveMode}
              />
            )}
            {!mode && (
              <div className="absolute bottom-6 left-7 z-10 flex items-center gap-2 max-sm:bottom-[134px] max-sm:left-4">
                <button
                  type="button"
                  aria-pressed={isMuted}
                  aria-label="Mute the office"
                  title={isMuted ? 'Turn the sound on (M)' : 'Mute (M)'}
                  onClick={toggleSound}
                  className="tk-btn tk-pop"
                >
                  <Icon name={isMuted ? 'muted' : 'sound'} size={15} />
                  <kbd className="tk-kbd">M</kbd>
                </button>
                {/* Beside an open panel there is no room for them. */}
                {!isWalking && !isOpen && (
                  <Ways
                    news={missed.filter(({ kind }) => kind === 'shipped' || kind === 'came').length}
                    onTour={history && (() => enter('tour'))}
                    onReplay={history && (() => enter('replay'))}
                    onTv={() => {
                      // NOTE: a browser allows it only on a click; a link to the TV opens in the window.
                      document.documentElement.requestFullscreen?.().catch(() => undefined);
                      enter('tv');
                    }}
                  />
                )}
              </div>
            )}
            <p
              role="status"
              className="pointer-events-none absolute inset-x-0 top-[74px] z-10 flex justify-center px-4 max-sm:top-28"
            >
              {shipped.length > 0 && !mode && (
                <span className="tk-pop animate-pop text-ink rounded-lg px-4 py-2.5 text-subtitle font-semibold">
                  <span className="text-ok font-mono">{shipped.map((t) => t.key).join(', ')}</span>{' '}
                  shipped{shipped.length === 1 && `: ${shipped[0]!.title}`}
                </span>
              )}
            </p>
            {!(isOpen && isNarrow) && !mode && (
              <Hints
                isBeside={isOpen}
                isWalking={isWalking}
                isLocked={isLocked}
                isAimed={!!aimedAt}
                sheet={sheet?.name}
                isOnComputer={hovered?.kind === 'computer'}
                isOnChair={hovered?.kind === 'chair'}
                isSeated={isSeated}
                papers={papers.length}
                onSit={toggleSeat}
                onWalk={toggleWalk}
              />
            )}
          </>
        )}
        {isOpen && !isReaderOpen && (
          <aside
            aria-label={ticket ? 'Open ticket' : member ? 'Open agent' : 'Plans and designs'}
            className="tk-settle animate-pop absolute top-[70px] right-5 bottom-5 z-20 flex w-[404px] max-w-full flex-col max-sm:inset-x-0 max-sm:top-1/4 max-sm:bottom-14 max-sm:w-auto max-sm:p-2"
          >
            {ticket ? (
              <TicketPanel
                key={ticket.id}
                ticket={ticket}
                read={read}
                gateId={gateId}
                onGate={setGateId}
                changes={drafts.changes[ticket.gate?.id ?? ''] ?? ''}
                onChanges={(text) => ticket.gate && writeChanges(ticket.gate.id, text)}
                onPlan={() => show({ ticket: ticket.id, plan: '1' })}
                onDecided={(_, decision) => onDecided(ticket.id, decision)}
                onUiChecked={(decision) => onDecided(ticket.id, decision)}
                onClose={() => show()}
              >
                {read.ticket && <Logs ticket={read.ticket} />}
              </TicketPanel>
            ) : isListOpen ? (
              <LibraryPanel
                artifacts={library.listed}
                problem={library.problem}
                onOpen={openArtifact}
                onPoint={(id) => setHovered(id ? { kind: 'artifact', id } : undefined)}
                onClose={() => show()}
              />
            ) : (
              member && (
                <AgentPanel
                  key={member.key}
                  member={member}
                  ticket={member.ticket}
                  run={runOf(
                    inFull.find(({ id }) => id === member.ticket?.id),
                    member.room,
                  )}
                  doing={doing.get(member.key)}
                  onTicket={(id) => show({ ticket: id })}
                  onSlap={() => world?.slap(member.key, true)}
                  onClose={() => show()}
                />
              )
            )}
          </aside>
        )}
      </div>
      {artifact && (
        <ArtifactDialog
          key={artifact.id}
          artifact={artifact}
          onClose={() => show(behind)}
          header={
            <>
              {artifact.tickets.map(({ id, key }) => (
                <button
                  key={id}
                  type="button"
                  className="btn btn-sm font-mono"
                  onClick={() => show({ ticket: id })}
                >
                  {key}
                </button>
              ))}
              <OpenInArtifacts id={artifact.id} />
            </>
          }
          className="w-[min(860px,94vw)]"
        />
      )}
      {logged && loggedRun && (
        <RunLogDialog
          key={loggedRun.id}
          ticketId={logged.id}
          run={loggedRun}
          onClose={() => show()}
        />
      )}
      {isReaderOpen && ticket && plan && (
        <PlanReader
          key={ticket.id}
          ticket={ticket}
          read={read}
          artifact={plan}
          draft={drafts.plans[ticket.id] ?? NO_DRAFT}
          onDraft={editPlanDraft(ticket.id)}
          onDecided={(_, decision) => {
            editPlanDraft(ticket.id)(() => NO_DRAFT);
            onDecided(ticket.id, decision);
          }}
          onClose={() => show({ ticket: ticket.id })}
        />
      )}
      {stage === 'ready' &&
        !past &&
        cast.members.map(({ key, room, mood, ticket: held }) => {
          const run: RunSummary | undefined =
            held &&
            runOf(
              inFull.find((t) => t.id === held.id),
              room,
            );
          if (mood !== 'work' || !held || !run) return null;
          return (
            <Watcher
              key={run.id}
              ticketId={held.id}
              run={run}
              onEvents={(events) => onEvents(key, room, `${held.key} · ${held.title}`, events)}
            />
          );
        })}
    </div>
  );
}

export function Component() {
  return (
    <Suspense
      fallback={
        <p role="status" className="text-muted grid h-dvh place-items-center text-body">
          Opening the office…
        </p>
      }
    >
      <Office />
    </Suspense>
  );
}
