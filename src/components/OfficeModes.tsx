import { useEffect, useEffectEvent, useMemo, useState, type ReactNode } from 'react';
import type { Ticket, TicketSummary } from '../api/types';
import { isOver } from '../lib/board';
import { cx, plural } from '../lib/format';
import { hush, prepare, speak } from '../lib/speech';
import { useShortcut } from '../lib/shortcut';
import type { Cast, Doing } from '../office/cast';
import { asOf, momentsOf, saysMoment, shippedAt, timelineOf, type Moment } from '../office/history';
import type { Stop } from '../office/tour';
import { newsOf, nextScene, type Scene } from '../office/tv';
import type { World } from '../office/world';
import { Icon } from './ui';

const DAY_MS = 86_400_000;
/** How long a whole day takes, how long one ticket's life does, and how fast people go meanwhile. */
const DAY_S = 60;
const LIFE_S = 30;
const PACE = 5;
const TICK_S = 0.1;

/** The bar at the bottom of the picture that a tour and a replay have. */
export function ModeBar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section
      aria-label={label}
      className="tk-pop animate-pop absolute inset-x-4 bottom-6 z-20 mx-auto flex max-w-[720px] flex-col gap-2.5 rounded-[10px] px-4 py-3.5 max-sm:bottom-20"
    >
      {children}
    </section>
  );
}

const clock = (time: number): string =>
  new Date(time).toLocaleString(undefined, {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

/** The tickets as forge had them at a moment. `cut` changes when time jumped instead of going on. */
export interface Past {
  tickets: TicketSummary[];
  cut: number;
}

/** Plays the last day in a minute, or one ticket from the backlog to the truck. */
export function Replay({
  world,
  history,
  tickets,
  followed,
  onFollow,
  onPast,
  onClose,
}: {
  world: World;
  /** The last days in full, as they were read when this opened. */
  history: Ticket[];
  tickets: TicketSummary[];
  followed?: string;
  onFollow: (id?: string) => void;
  onPast: (past?: Past) => void;
  onClose: () => void;
}) {
  // NOTE: what happens while it plays must not move the timeline.
  const [{ full, others, end }] = useState(() => {
    const read = new Set(history.map(({ id }) => id));

    return { full: history, others: tickets.filter((t) => !read.has(t.id)), end: Date.now() };
  });
  const [seconds, setSeconds] = useState(0);
  const [cut, setCut] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [seen, setSeen] = useState(followed);
  const all: Moment[] = useMemo(() => momentsOf(full, end - DAY_MS, end), [full, end]);
  const hero: Ticket | undefined = full.find(({ id }) => id === followed);
  const { line, moments } = useMemo(() => {
    const mine: Moment[] = hero ? momentsOf([hero], 0, end) : all;
    const from: number = (mine[0]?.at ?? end) - 1000;
    const until: number = hero && isOver(hero) ? Math.min(end, mine.at(-1)!.at + 1000) : end;
    const times: number[] = mine.map(({ at }) => at);

    return { line: timelineOf(times, from, until, hero ? LIFE_S : DAY_S), moments: mine };
  }, [hero, all, end]);

  const jump = (to: number) => {
    setSeconds(to);
    setCut((before) => before + 1);
  };
  if (seen !== followed) {
    setSeen(followed);
    setIsPlaying(true);
    jump(0);
  }

  const isOverNow: boolean = seconds >= line.length;
  const now: number = line.at(seconds);
  const tick = useEffectEvent(() => setSeconds((s) => Math.min(line.length, s + TICK_S)));
  useEffect(() => {
    if (!isPlaying || isOverNow) return;
    const timer = setInterval(tick, TICK_S * 1000);

    return () => clearInterval(timer);
  }, [isPlaying, isOverNow]);

  // Only when something happened since: everything else stays as it is.
  const count: number = all.filter(({ at }) => at <= now).length;
  const early: number = moments.filter(({ at }) => at <= now).length;
  const tell = useEffectEvent(() =>
    onPast({
      cut,
      tickets: [
        ...others.filter((t) => isOver(t) && shippedAt(t) <= now),
        ...full.flatMap((t) => asOf(t, now) ?? []),
      ],
    }),
  );
  useEffect(() => tell(), [count, early, cut]);
  useEffect(() => {
    if (!followed) {
      world.show('all');
      return;
    }
    // After the people are where they were then.
    const timer = setTimeout(() => world.show({ ticket: followed }), 150);

    return () => clearTimeout(timer);
  }, [world, followed, cut]);
  useEffect(() => world.setPace(isPlaying ? PACE : 0), [world, isPlaying]);
  const leave = useEffectEvent(() => onPast());
  useEffect(
    () => () => {
      world.setPace(1);
      leave();
    },
    [world],
  );

  const toggle = () => {
    if (isOverNow) jump(0);
    setIsPlaying(isOverNow || !isPlaying);
  };
  useShortcut(' ', toggle);
  const last: Moment | undefined = moments[early - 1];
  const shipped: number = all.filter((m) => m.kind === 'shipped' && m.at <= now).length;

  return (
    <ModeBar label="Replay">
      <div className="flex items-baseline gap-3">
        <h2 className="flex-none text-subtitle font-semibold tabular-nums">{clock(now)}</h2>
        <p className="text-muted min-w-0 flex-1 truncate text-body">
          {last ? saysMoment(last) : 'Nothing happened in the last day'}
        </p>
        <p className="text-muted flex-none text-caption">{shipped} shipped</p>
      </div>
      <div className="relative">
        <input
          type="range"
          aria-label="Time"
          aria-valuetext={clock(now)}
          min={0}
          max={line.length}
          step={TICK_S}
          value={seconds}
          onChange={(e) => jump(Number(e.target.value))}
          className="of-time block w-full"
        />
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-2 top-full h-1.5">
          {moments
            .filter(({ kind }) => kind === 'shipped' || kind === 'failed' || kind === 'sentBack')
            .map((m) => (
              <i
                key={`${m.ticket.id}${m.kind}${m.at}`}
                className={cx(
                  'absolute top-0 -translate-x-1/2 rounded-full',
                  // A dot for what shipped, a line for what went wrong.
                  m.kind === 'shipped' ? 'size-1.5' : 'h-2.5 w-0.5',
                )}
                style={{
                  left: `${(line.secondsAt(m.at) / line.length) * 100}%`,
                  background: m.kind === 'shipped' ? 'var(--color-ok)' : 'var(--color-bad)',
                }}
              />
            ))}
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <button type="button" className="tk-btn tk-pri" onClick={toggle}>
          {isOverNow ? 'Play again' : isPlaying ? 'Pause' : 'Play'}
        </button>
        <label className="text-muted flex min-w-0 flex-1 items-center gap-2 text-body">
          Follow
          <select
            value={hero?.id ?? ''}
            onChange={(e) => onFollow(e.target.value || undefined)}
            className="tk-field h-8 min-w-0 flex-1 px-2.5 py-0 text-body"
          >
            <option value="">Everyone</option>
            {full.map(({ id, key, title }) => (
              <option key={id} value={id}>
                {key} {title}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="tk-btn" onClick={onClose}>
          Back to now
        </button>
      </div>
    </ModeBar>
  );
}

/** Goes from stop to stop and says what happened, aloud when the office is not muted. */
export function Tour({
  world,
  stops: given,
  isMuted,
  onEnd,
  onClose,
}: {
  world: World;
  stops: Stop[];
  isMuted: boolean;
  /** It got to its end: what needs you can open. */
  onEnd: () => void;
  onClose: () => void;
}) {
  const [stops] = useState(given);
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState<number>();
  const stop: Stop = stops[index]!;
  const isLast: boolean = index === stops.length - 1;
  const next = () => (isLast ? onEnd() : setIndex(index + 1));
  const goOn = useEffectEvent(next);

  useEffect(() => {
    world.setCalm(true);

    return () => {
      world.setCalm(false);
      hush();
    };
  }, [world]);
  useEffect(() => world.show(stop.look), [world, stop]);
  const after: string | undefined = stops[index + 1]?.says;
  useEffect(() => {
    const stopIt = speak(stop.says, { isMuted, onEnd: () => goOn(), onLoad: setLoaded });
    if (after && !isMuted) void prepare(after);

    return stopIt;
  }, [stop, after, isMuted]);
  useShortcut(' ', next);

  return (
    <ModeBar label="What did I miss?">
      <div aria-live="polite">
        <h2 className="text-title font-semibold">{stop.title}</h2>
        <p className="mt-1 text-body [overflow-wrap:anywhere]">{stop.says}</p>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className="tk-btn tk-pri" onClick={next}>
          {isLast ? 'Done' : 'Next'}
        </button>
        {index > 0 && (
          <button type="button" className="tk-btn" onClick={() => setIndex(index - 1)}>
            Back
          </button>
        )}
        <span className="text-muted ml-auto text-caption">
          {loaded === undefined
            ? `${index + 1} of ${stops.length}`
            : `Getting the voice, only the first time: ${Math.round(loaded)}%`}
        </span>
        <button type="button" className="tk-btn" onClick={onClose}>
          Stop the tour
        </button>
      </div>
    </ModeBar>
  );
}

const MOST_NEWS = 3;
const POINTER_MS = 2500;

/** Keeps the screen on for as long as it is up. */
function useAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    let isOff = false;
    const ask = async () => {
      if (document.hidden || !('wakeLock' in navigator)) return;
      const got = await navigator.wakeLock.request('screen').catch(() => undefined);
      if (isOff) void got?.release();
      else lock = got;
    };
    void ask();
    // The browser lets go of it whenever the page is hidden.
    document.addEventListener('visibilitychange', ask);

    return () => {
      isOff = true;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release();
    };
  }, []);
}

/** The office as a live broadcast: it cuts to what happens, and else goes round by itself. */
export function Tv({
  world,
  cast,
  doing,
  tickets,
  shipped,
  onClose,
}: {
  world: World;
  cast: Cast;
  doing: ReadonlyMap<string, Doing>;
  tickets: TicketSummary[];
  /** What just landed on the pallets. */
  shipped: TicketSummary[];
  onClose: () => void;
}) {
  const [turn, setTurn] = useState(1);
  const [scene, setScene] = useState<Scene>(() => nextScene(0, cast, doing).scene);
  const [news, setNews] = useState<Scene[]>([]);
  const [seen, setSeen] = useState({ tickets, shipped });
  const [time, setTime] = useState(() => new Date());
  const [isTouched, setIsTouched] = useState(false);

  if (seen.tickets !== tickets || seen.shipped !== shipped) {
    setSeen({ tickets, shipped });
    const fresh: Scene[] = newsOf(seen.tickets, tickets);
    if (fresh.length) setNews([...news, ...fresh].slice(-MOST_NEWS));
    const [first] = shipped;
    // The party does not wait.
    if (first && seen.shipped !== shipped)
      setScene({
        look: 'done',
        title: `${shipped.map(({ key }) => key).join(', ')} shipped`,
        text: first.title,
        seconds: 16,
      });
  }

  const cutOn = useEffectEvent(() => {
    const [first, ...rest] = news;
    if (first) {
      setNews(rest);
      setScene(first);
      return;
    }
    const next = nextScene(turn, cast, doing);
    setTurn(next.turn);
    setScene(next.scene);
  });
  useEffect(() => {
    world.show(scene.look);
    const timer = setTimeout(() => cutOn(), scene.seconds * 1000);

    return () => clearTimeout(timer);
  }, [world, scene]);
  useEffect(() => {
    world.setCalm(true);
    const timer = setInterval(() => setTime(new Date()), 5000);

    return () => {
      world.setCalm(false);
      clearInterval(timer);
    };
  }, [world]);
  useAwake();

  const leave = useEffectEvent(onClose);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const touch = () => {
      setIsTouched(true);
      clearTimeout(timer);
      timer = setTimeout(() => setIsTouched(false), POINTER_MS);
    };
    // NOTE: the browser takes the Esc that ends full screen for itself.
    const onFullscreen = () => !document.fullscreenElement && leave();
    window.addEventListener('pointermove', touch);
    window.addEventListener('keydown', touch);
    document.addEventListener('fullscreenchange', onFullscreen);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', touch);
      window.removeEventListener('keydown', touch);
      document.removeEventListener('fullscreenchange', onFullscreen);
      if (document.fullscreenElement) void document.exitFullscreen();
    };
  }, []);

  const { look } = scene;
  const live: string | undefined =
    typeof look === 'object' && 'member' in look ? doing.get(look.member)?.text : undefined;
  const atWork: number = cast.members.filter(({ mood }) => mood === 'work').length;
  const inLine: number = cast.members.filter(({ mood }) => mood === 'wait').length;
  const stuck: number = cast.members.filter(({ mood }) => mood === 'stuck').length;

  return (
    <div className={cx('absolute inset-0 z-20', !isTouched && 'cursor-none')}>
      <div className="tk-pop absolute top-8 right-8 flex items-center gap-6 rounded-[10px] px-6 py-4">
        {(
          [
            [atWork, 'at work', ''],
            [inLine, inLine === 1 ? 'needs a person' : 'need a person', 'text-human'],
            [stuck, 'stopped', 'text-bad'],
            [cast.shipped.length, 'shipped', 'text-ok'],
          ] as const
        ).map(
          ([count, word, color]) =>
            (count > 0 || !color) && (
              <p key={word} className="flex items-baseline gap-2">
                <b className={cx('text-[26px] font-semibold tabular-nums', color)}>{count}</b>
                <span className="text-muted text-subtitle">{word}</span>
              </p>
            ),
        )}
        <time className="text-[26px] font-semibold tabular-nums" dateTime={time.toISOString()}>
          {time.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
        </time>
      </div>
      <div
        key={`${scene.title}${turn}`}
        className="tk-pop animate-pop absolute bottom-10 left-10 max-w-[70vw] rounded-[10px] px-7 py-5"
      >
        <h2 className="text-[32px] leading-tight font-semibold tracking-[-0.02em]">
          {scene.title}
        </h2>
        <p className="text-muted mt-1 text-title [overflow-wrap:anywhere]">{live ?? scene.text}</p>
      </div>
      <button
        type="button"
        onClick={onClose}
        className={cx(
          'tk-btn tk-pri absolute right-10 bottom-10 transition-opacity focus-visible:opacity-100',
          !isTouched && 'opacity-0',
        )}
      >
        Leave TV mode
        <kbd className="tk-kbd">Esc</kbd>
      </button>
    </div>
  );
}

/** The three ways to watch, beside the mute button. */
export function Ways({
  news,
  onTour,
  onReplay,
  onTv,
}: {
  /** How much happened since you were last here. */
  news: number;
  onTour?: () => void;
  onReplay?: () => void;
  onTv: () => void;
}) {
  return (
    <div role="group" aria-label="Watch" className="tk-pop flex rounded-[9px] p-1">
      <button type="button" className="tk-btn h-7 px-2.5" disabled={!onTour} onClick={onTour}>
        What did I miss?
        {news > 0 && (
          <span className="text-muted font-mono text-caption" title={plural(news, 'thing')}>
            {news}
          </span>
        )}
      </button>
      <button type="button" className="tk-btn h-7 px-2.5" disabled={!onReplay} onClick={onReplay}>
        Replay
      </button>
      <button type="button" className="tk-btn h-7 gap-1.5 px-2.5 max-sm:hidden" onClick={onTv}>
        <Icon name="tv" size={14} />
        TV
      </button>
    </div>
  );
}
