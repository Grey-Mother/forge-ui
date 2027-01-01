import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useCan, useMe, useStats, useTickets, useTicketsInFull } from '../api/queries';
import type { GateKind, Ticket, TicketSummary } from '../api/types';
import { Block, Figure } from '../components/Block';
import { LiveFeed, RunEnds, WorkingNow } from '../components/HomeBlocks';
import { SwarmLine } from '../components/SwarmLine';
import * as Board from '../lib/board';
import { useDismiss } from '../lib/dismiss';
import { cx, DAY_MS, duration, money, plural } from '../lib/format';
import { isFirstTry } from '../lib/insights';
import { askOf } from '../lib/links';
import { isStill, useMedia } from '../lib/media';
import { useNow } from '../lib/now';
import { nameOf } from '../lib/people';
import { STATION_LABEL } from '../lib/pipeline';
import { usePref } from '../lib/prefs';
import { rem } from '../lib/scale';
import { drawStream, streamOf, type Stream } from '../lib/stream';

const NEEDS_SHOWN: number = 3;
const PEEK_SHOWN: number = 4;
const WEEK: number = 7;
const DAYS: number = 14;
const MINUTE_MS: number = 60_000;
const COFFEE_USD: number = 4;

const openTicket = (t: TicketSummary): string => `/tickets?ticket=${t.id}`;
const openAsk = (t: TicketSummary): string =>
  `/tickets?${new URLSearchParams(askOf(t)).toString()}`;
/** How long since a time, without "ago": `2h`. */
const since = (iso: string): string => duration(Date.now() - Date.parse(iso)).split(' ')[0]!;

function hello(): string {
  const hour: number = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'Morning';
  return hour >= 12 && hour < 18 ? 'Afternoon' : 'Evening';
}

function Greeting({ working, spent }: { working: number; spent?: number }) {
  const me = useMe();

  return (
    <header>
      <h1 className="text-[28px] leading-[1.2] font-semibold tracking-[-0.03em] [overflow-wrap:anywhere] max-sm:text-[22px]">
        {hello()}
        {me && `, ${nameOf(me).split(/\s+/)[0]}`}.
      </h1>
      <p className="text-muted mt-1 text-[15px] max-sm:min-h-[47px]">
        <SwarmLine working={working} spent={spent} />
      </p>
    </header>
  );
}

function StreamCanvas({ stream }: { stream: Stream }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dark: boolean = usePref('theme') === 'dark';
  // NOTE: kept over a new count of tickets, so the stream does not pour in again.
  const started = useRef<number>(undefined);
  useEffect(() => {
    const still: boolean = isStill();
    const draw = (t: number) =>
      canvas.current && drawStream(canvas.current, stream, t, { dark, still });
    if (still) {
      const settle = () => draw(9);
      settle();
      window.addEventListener('resize', settle);
      return () => window.removeEventListener('resize', settle);
    }
    let frame: number = requestAnimationFrame(function tick(now) {
      started.current ??= now;
      draw((now - started.current) / 1000);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [stream, dark]);

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full"
      style={{ height: stream.height }}
    />
  );
}

const DOT = {
  waiting: 'border-human',
  failed: 'border-human',
  in_progress: 'border-claude bg-claude',
  done: 'border-ok bg-ok',
} as const;

/** Tickets of a column, or those that wait at the gate after it, under where it was clicked. */
function Peek({
  name,
  tickets,
  board,
  at,
  top,
}: {
  name: string;
  tickets: TicketSummary[];
  /** The board with these tickets on it. */
  board: string;
  /** In columns from the left; a gate is half way to the next. */
  at: number;
  top: number;
}) {
  const rest: number = tickets.length - PEEK_SHOWN;
  return (
    <div
      role="group"
      aria-label={name}
      className="animate-pop absolute z-10 w-75 rounded-[10px] bg-(--tk-card) p-[5px] shadow-[var(--tk-ring),var(--tk-lift)]"
      style={{
        top,
        left: `clamp(0px, calc(${at * 20 + 10}% - ${rem(150)}), calc(100% - ${rem(300)}))`,
      }}
    >
      {tickets.slice(0, PEEK_SHOWN).map((t) => (
        <Link
          key={t.id}
          to={openTicket(t)}
          className="hover:bg-panel2 flex items-baseline gap-2.5 rounded-[7px] px-[9px] py-[7px]"
        >
          <i
            className={cx(
              'size-[7px] flex-none rounded-full border-[1.5px]',
              DOT[t.status as keyof typeof DOT] ?? 'border-dim bg-dim',
            )}
          />
          <span className="min-w-0 flex-1 truncate">{t.title}</span>
          <span className="text-muted text-[12.5px]">{since(t.modified)}</span>
        </Link>
      ))}
      {!tickets.length && <p className="px-[9px] py-[7px]">No tickets here.</p>}
      <Link
        to={board}
        className="hover:bg-panel2 text-muted block rounded-[7px] py-[7px] pr-[9px] pl-[26px] text-[12.5px]"
      >
        {rest > 0 ? `${rest} more on the board` : 'Open the board'}
      </Link>
    </div>
  );
}

/** The board as one stream: how many tickets each column has, and where they wait for a person. */
function TheForge({ tickets }: { tickets: TicketSummary[] }) {
  const roomy: boolean = !useMedia('(max-width: 699px)');
  const columns = Board.COLUMNS.map(({ id }) => tickets.filter((t) => Board.columnOf(t) === id));
  const stuck: number[] = columns.slice(0, -1).map((c) => c.filter(Board.isWaiting).length);
  const stream: Stream = streamOf(
    columns.map((c) => c.length),
    stuck,
    roomy,
  );
  // NOTE: a column by its place, the gate after it by that and a half.
  const [peek, setPeek] = useState<number>();
  const toggle = (at: number) => setPeek(peek === at ? undefined : at);
  const isOpen: boolean = peek !== undefined;
  const [close] = useState(() => () => setPeek(undefined));
  const box = useDismiss<HTMLElement>(isOpen, close);
  const from: number = Math.floor(peek ?? 0);
  const isGate: boolean = isOpen && peek !== from;

  return (
    <section
      ref={box}
      aria-label="The forge right now"
      className="relative mt-3 mb-5"
      style={{ height: stream.height }}
    >
      <StreamCanvas stream={stream} />
      <div className="absolute inset-0 grid grid-cols-5">
        {Board.COLUMNS.map((column, i) => (
          <button
            key={column.id}
            type="button"
            aria-expanded={peek === i}
            aria-label={`${column.name}, ${plural(columns[i]!.length, 'ticket')}${stuck[i] ? `, ${stuck[i]} waiting for a person` : ''}`}
            onClick={() => toggle(i)}
            className={cx(
              'cursor-pointer transition-opacity duration-240',
              isOpen && peek !== i && 'opacity-45',
            )}
          >
            <span
              className="absolute flex w-1/5 -translate-y-1/2 items-center justify-center gap-1.5 text-subtitle font-semibold max-sm:flex-col max-sm:gap-0 max-sm:text-caption"
              style={{ top: stream.middle }}
            >
              {column.name}
              <span className="font-normal text-(--tk-text) tabular-nums">
                {columns[i]!.length}
              </span>
            </span>
          </button>
        ))}
      </div>
      {/* NOTE: over the circles the canvas draws. */}
      {stuck.map(
        (waiting, i) =>
          waiting > 0 && (
            <button
              key={Board.COLUMNS[i]!.id}
              type="button"
              aria-expanded={peek === i + 0.5}
              aria-label={`${waiting} waiting for a person after ${Board.COLUMNS[i]!.name}`}
              title={`${waiting} waiting for a person`}
              onClick={() => toggle(i + 0.5)}
              className="hover:bg-human/15 absolute size-9 -translate-1/2 cursor-pointer rounded-full transition-colors"
              style={{ left: `${(i + 1) * 20}%`, top: stream.middle }}
            />
          ),
      )}
      {peek !== undefined && (
        <Peek
          name={
            isGate
              ? `Waiting after ${Board.COLUMNS[from]!.name}`
              : `${Board.COLUMNS[from]!.name} tickets`
          }
          tickets={isGate ? columns[from]!.filter(Board.isWaiting) : columns[from]!}
          board={isGate ? '/tickets?scope=waiting' : '/tickets'}
          at={peek}
          top={Math.round(stream.middle + (isGate ? 24 : Math.max(stream.half[from]!, 24)))}
        />
      )}
    </section>
  );
}

const ASKS: Record<GateKind, string> = {
  plan_approval: 'Approve the plan',
  ui_check: 'Check the UI',
  code_review: 'Approve the code',
  budget: 'Approve more budget',
};

/** What stands still until a person acts: the one that waits longest first. */
function NeedsYou({ tickets }: { tickets: TicketSummary[] }) {
  const canDecide: boolean = useCan('gates:decide');
  const canRetry: boolean = useCan('tickets:write');
  const from = (t: TicketSummary): string => t.gate?.created ?? t.modified;
  const needs = tickets
    .filter((t) => (t.gate ? canDecide : canRetry && Board.isStopped(t)))
    .toSorted((a, b) => from(a).localeCompare(from(b)));

  return (
    <Block
      title="Needs you"
      aside={
        needs.length > NEEDS_SHOWN && (
          <Link to="/tickets" className="hover:text-ink relative before:absolute before:-inset-2">
            All {needs.length}
          </Link>
        )
      }
      className="md:col-span-2"
    >
      {!needs.length && (
        <p className="mt-2 text-[15px] leading-normal">
          <span className="font-medium">Nothing. Go get a coffee.</span>{' '}
          <span className="text-muted">We’ll keep the fire going.</span>
        </p>
      )}
      <ul className="mt-1">
        {needs.slice(0, NEEDS_SHOWN).map((t) => (
          <li key={t.id}>
            <div className="hover:bg-panel2 relative -mx-3 flex min-h-9.5 items-center gap-3.5 rounded-[10px] px-3 py-1 transition-colors">
              <i className="border-human size-2 flex-none rounded-full border-2" />
              <span className="flex min-w-0 flex-1 items-baseline gap-x-4 max-sm:flex-col">
                {/* NOTE: its press is the whole row's, but for the ask that lies over it. */}
                <Link
                  to={openTicket(t)}
                  className="max-w-full min-w-0 flex-1 truncate font-medium before:absolute before:inset-0 before:rounded-[10px]"
                >
                  {t.title}
                </Link>
                {t.gate ? (
                  <Link
                    to={openAsk(t)}
                    aria-label={`${ASKS[t.gate.kind]}: ${t.title}`}
                    className="relative flex-none text-(--tk-ask) underline-offset-2 before:absolute before:-inset-x-2 before:-inset-y-1.5 hover:underline"
                  >
                    {ASKS[t.gate.kind]}
                  </Link>
                ) : (
                  <span className="text-muted flex-none">It stopped. Try again</span>
                )}
              </span>
              <span className="text-muted w-12 flex-none text-right tabular-nums">
                {since(from(t))}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </Block>
  );
}

interface Bar {
  key: string;
  label: string;
  height: number;
  /** The share of the bar that is this day's own; all of it when left out. */
  own?: number;
}

/** Bars a pointer or Tab picks one of, which the block's figure then tells about. */
function Bars({
  bars,
  color,
  picked,
  onPick,
}: {
  bars: Bar[];
  color: string;
  picked?: number;
  onPick: (i?: number) => void;
}) {
  return (
    <div
      className="border-line mt-auto flex h-28 items-end border-b pt-3"
      onPointerLeave={() => onPick(undefined)}
    >
      {bars.map(({ key, label, height, own = 1 }, i) => (
        <button
          key={key}
          type="button"
          aria-label={label}
          onPointerEnter={() => onPick(i)}
          onFocus={() => onPick(i)}
          onBlur={() => onPick(undefined)}
          className="flex h-full min-w-0 flex-1 items-end justify-center"
        >
          <span
            className="home-bar flex w-[68%] max-w-6 flex-col overflow-hidden rounded-t transition-opacity duration-160"
            style={{
              height: `${height * 100}%`,
              animationDelay: `${0.3 + i * 0.035}s`,
              opacity: picked === undefined || picked === i ? 1 : 0.6,
            }}
          >
            <span style={{ flex: own, background: color }} />
            <span className="opacity-30" style={{ flex: 1 - own, background: color }} />
          </span>
        </button>
      ))}
    </div>
  );
}

type StatsRead = ReturnType<typeof useStats>;
const NO_STATS: string = 'Forge could not say.';

const utcDay = (day: string, options: Intl.DateTimeFormatOptions): string =>
  new Date(day).toLocaleDateString(undefined, { ...options, timeZone: 'UTC' });

/** What a shipped ticket cost on average, of those with a known cost. */
function costPerTicket(shipped: TicketSummary[]): number | undefined {
  const costs: number[] = shipped.flatMap((t) => (t.cost_usd ? [t.cost_usd] : []));
  return costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : undefined;
}

function Cost({ read, shipped }: { read: StatsRead; shipped: TicketSummary[] }) {
  const [picked, setPicked] = useState<number>();
  if (!read.data)
    return (
      <Block title="Cost">
        <Figure value="–" says={read.isError ? NO_STATS : ' '} />
      </Block>
    );
  const { spend } = read.data;
  const total: number = spend.reduce((sum, d) => sum + d.cost_usd, 0);
  const most: number = Math.max(...spend.map((d) => d.cost_usd)) || 1;
  const each: number | undefined = costPerTicket(shipped);
  const last: number = spend.length - 1;
  const nameDay = (i: number): string =>
    i === last
      ? 'today, so far'
      : utcDay(spend[i]!.day, { weekday: 'long', month: 'short', day: 'numeric' });
  const overall: string = `in ${spend.length} days.${each ? ` ${money(each)} a ticket${each < COFFEE_USD ? ', less than a coffee' : ''}.` : ''}`;

  return (
    <Block title="Cost">
      <Figure
        value={money(picked === undefined ? total : spend[picked]!.cost_usd)}
        says={picked === undefined ? overall : nameDay(picked)}
      />
      <Bars
        color="var(--color-claude)"
        picked={picked}
        onPick={setPicked}
        bars={spend.map((d, i) => ({
          key: d.day,
          label: `${nameDay(i)}, ${money(d.cost_usd)}`,
          height: d.cost_usd / most,
        }))}
      />
      <p className="text-muted mt-1.5 flex justify-between text-caption">
        <span>{utcDay(spend[0]!.day, { month: 'short', day: 'numeric' })}</span>
        <span>Today, {money(spend[last]!.cost_usd)}</span>
      </p>
    </Block>
  );
}

const WAIT_LINE: string =
  'bg-[repeating-linear-gradient(90deg,var(--color-muted)_0_5px,transparent_5px_9px)]';

function Time({ read }: { read: StatsRead }) {
  const [picked, setPicked] = useState<number>();
  const { data } = read;
  if (!data?.shipped)
    return (
      <Block title="Time per ticket">
        <Figure
          value="–"
          says={data ? 'Shows once a ticket ships.' : read.isError ? NO_STATS : ' '}
        />
      </Block>
    );
  const { stations } = data;
  const agents: number = stations.reduce((sum, s) => sum + s.agent_ms, 0);
  const people: number = stations.reduce((sum, s) => sum + s.person_ms, 0);
  const longest: number = Math.max(...stations.map((s) => s.agent_ms + s.person_ms)) || 1;
  const one = picked === undefined ? undefined : stations[picked];
  const waited: string = one?.person_ms ? `then ${duration(one.person_ms)} waiting` : 'no waiting';

  return (
    <Block title="Time per ticket">
      <Figure
        value={duration(one ? one.agent_ms + one.person_ms : agents + people)}
        says={
          one
            ? `in ${STATION_LABEL[one.station]}. Agents ${duration(one.agent_ms)}, ${waited}.`
            : `Agents take ${duration(agents)}. The rest is us.`
        }
      />
      <div className="mt-auto flex flex-col pt-3" onPointerLeave={() => setPicked(undefined)}>
        {stations.map((s, i) => (
          <button
            key={s.station}
            type="button"
            aria-label={`${STATION_LABEL[s.station]}, agents ${duration(s.agent_ms)}, waiting ${s.person_ms ? duration(s.person_ms) : 'none'}`}
            onPointerEnter={() => setPicked(i)}
            onFocus={() => setPicked(i)}
            onBlur={() => setPicked(undefined)}
            className={cx(
              'flex h-8 w-full items-center gap-2.5 text-left transition-opacity duration-160',
              picked !== undefined && picked !== i && 'opacity-35',
            )}
          >
            <span className="w-12 flex-none">{STATION_LABEL[s.station]}</span>
            <span className="flex min-w-0 flex-1 items-center gap-1">
              <span
                className="home-line bg-claude h-2 min-w-0.5 rounded"
                style={{ width: `${(s.agent_ms / longest) * 94}%` }}
              />
              <span
                className={cx('home-line h-0.5', WAIT_LINE)}
                style={{ width: `${(s.person_ms / longest) * 94}%` }}
              />
            </span>
          </button>
        ))}
      </div>
      <p className="text-muted mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-caption">
        <span className="flex items-center gap-1.5">
          <i className="bg-claude h-2 w-3.5 rounded" />
          Agents working
        </span>
        <span className="flex items-center gap-1.5">
          <i className={cx('h-0.5 w-[19px]', WAIT_LINE)} />
          Waiting for a person
        </span>
      </p>
    </Block>
  );
}

/** What shipped on each of the last seven days here, today last. */
function weekOf(shipped: TicketSummary[]): { date: Date; tickets: TicketSummary[] }[] {
  const midnight = (when: Date): number => when.setHours(0, 0, 0, 0);
  const today: number = midnight(new Date());
  // NOTE: rounded, as a day with a clock change is an hour longer or shorter.
  const daysAgo = (t: TicketSummary): number =>
    Math.round((today - midnight(new Date(t.modified))) / DAY_MS);

  return Array.from({ length: WEEK }, (_, i) => {
    const back: number = WEEK - 1 - i;
    const date: Date = new Date(today);
    date.setDate(date.getDate() - back);
    return { date, tickets: shipped.filter((t) => daysAgo(t) === back) };
  });
}

function Shipped({ shipped, inFull }: { shipped: TicketSummary[]; inFull: Ticket[] }) {
  const [picked, setPicked] = useState<number>();
  const week = weekOf(shipped);
  const upTo = (i: number): number =>
    week.slice(0, i + 1).reduce((sum, d) => sum + d.tickets.length, 0);
  const total: number = upTo(WEEK - 1);
  const thisWeek: Set<string> = new Set(week.flatMap((d) => d.tickets.map((t) => t.id)));
  // NOTE: one no agent worked on was not a try.
  const read: Ticket[] = inFull.filter((t) => thisWeek.has(t.id) && t.runs.length > 0);
  const first: string = read.length
    ? `this week. ${read.filter(isFirstTry).length} of ${read.length} on the first try.`
    : 'this week';
  const nameDay = (i: number): string =>
    i === WEEK - 1 ? 'today' : week[i]!.date.toLocaleDateString(undefined, { weekday: 'long' });

  return (
    <Block title="Shipped">
      <Figure
        value={String(picked === undefined ? total : week[picked]!.tickets.length)}
        says={picked === undefined ? first : `${nameDay(picked)}, ${upTo(picked)} so far`}
      />
      <Bars
        color="var(--color-ok)"
        picked={picked}
        onPick={setPicked}
        bars={week.map(({ date, tickets }, i) => ({
          key: date.toISOString(),
          label: `${nameDay(i)}: ${tickets.map((t) => t.title).join(', ') || 'nothing shipped'}`,
          height: upTo(i) / (total || 1),
          own: tickets.length / (upTo(i) || 1),
        }))}
      />
      <p aria-hidden="true" className="text-muted mt-1.5 flex text-center text-caption">
        {week.map(({ date }, i) => (
          <span
            key={date.toISOString()}
            className={cx('min-w-0 flex-1', i === WEEK - 1 && 'text-ink font-semibold')}
          >
            {date.toLocaleDateString(undefined, { weekday: 'narrow' })}
          </span>
        ))}
      </p>
    </Block>
  );
}

export function Component() {
  const all = useTickets();
  const tickets = all.filter((t) => !Board.isClosed(t));
  const onBoard: TicketSummary[] = tickets.filter((t) => !Board.isOpenEpic(t));
  const read = useStats();
  const shipped = tickets.filter((t) => t.status === 'done');
  const { tickets: inFull, isPending, failed } = useTicketsInFull(all);
  // NOTE: by the minute, so "2m ago" and the days move on a page left open.
  const from: number = useNow(MINUTE_MS) - DAYS * DAY_MS;
  const isRecent = (t: TicketSummary): boolean => Date.parse(t.modified) >= from;

  return (
    <div className="mx-auto max-w-[1200px] px-7 pt-6 pb-6 max-sm:px-4 max-sm:pt-4.5">
      <title>Home · Forge</title>
      <Greeting
        working={tickets.filter(Board.isWorking).length}
        spent={read.data?.spend.reduce((sum, d) => sum + d.cost_usd, 0)}
      />
      <TheForge tickets={onBoard} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <NeedsYou tickets={tickets} />
        <WorkingNow tickets={inFull} isPending={isPending} />
        <Cost read={read} shipped={shipped.filter(isRecent)} />
        <Time read={read} />
        <Shipped shipped={shipped} inFull={inFull} />
        {!isPending && (
          <>
            <LiveFeed tickets={inFull} />
            <RunEnds tickets={inFull.filter(isRecent)} />
          </>
        )}
      </div>
      {failed > 0 && (
        <p role="alert" className="text-bad mt-4">
          {plural(failed, 'ticket')} could not be read, so some numbers leave{' '}
          {failed === 1 ? 'it' : 'them'} out.
        </p>
      )}
    </div>
  );
}
