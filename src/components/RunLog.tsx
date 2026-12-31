import type { Dispatch, ReactNode, RefObject, SetStateAction, UIEvent } from 'react';
import type { RunEvent, RunEventList, RunSummary } from '../api/types';
import { linesOf, logText, type LogDetail, type LogLine } from '../lib/runLog';
import { LAST_ACTIVITY_TICK_MS, LOG_END_SLACK_PX, TERMINAL } from '../lib/constants';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cx, dateTime, duration, plural, stamp } from '../lib/format';
import { useRunLog, type RunLogRead } from '../api/queries';
import { STATION_LABEL } from '../lib/pipeline';
import { setPref, usePref } from '../lib/prefs';
import { isRunning } from '../lib/passes';
import { CopyButton } from './CopyButton';
import { SwarmLine } from './SwarmLine';
import { useNow } from '../lib/now';
import { Dialog } from './Dialog';
import { Icon } from './ui';

interface Following {
  box: RefObject<HTMLDivElement | null>;
  follows: boolean;
  onScroll: (e: UIEvent<HTMLDivElement>) => void;
  jump: () => void;
}

const DETAIL_LABEL: Record<LogDetail, string> = { short: 'Short', all: 'All', errors: 'Errors' };

const isDetail = (value: string): value is LogDetail => value in DETAIL_LABEL;
const isError = (line: LogLine): boolean => line.type === 'error';
const isStep = (line: LogLine): boolean => line.type === 'step';
const hasTime = (line: LogLine): line is RunEvent => line.type !== 'tools';

/** A tool call with the tool's name, its first word, in the agent's colour. */
function ToolCall({ text }: { text: string }): ReactNode {
  const [tool = ''] = text.split(' ', 1);
  const rest: string = text.slice(tool.length);

  return (
    <span className="text-muted">
      <span className="text-(--tk-agent)">{tool}</span>
      {rest}
    </span>
  );
}

function LineText({ line }: { line: LogLine }): ReactNode {
  if (isError(line))
    return (
      <span className="text-bad font-semibold">
        <span aria-hidden="true">! </span>
        <span className="sr-only">Error: </span>
        {line.text}
      </span>
    );

  if (line.type === 'tool') return <ToolCall text={line.text} />;

  return <span className={isStep(line) ? 'text-ink font-medium' : 'text-muted'}>{line.text}</span>;
}

// NOTE: an agent wrote the text, so it is only ever a React text node.
function Line({ line }: { line: LogLine }): ReactNode {
  return (
    <li
      className={cx(
        'grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2 rounded px-1.5 py-0.5 [overflow-wrap:anywhere] whitespace-pre-wrap',
        isError(line) ? 'bg-bad/8' : 'hover:bg-panel2',
      )}
    >
      {hasTime(line) ? (
        <time dateTime={line.time} title={dateTime(line.time)} className="text-plan tabular-nums">
          {stamp(line.time)}
        </time>
      ) : (
        <span />
      )}
      <LineText line={line} />
    </li>
  );
}

/** Keeps a box at its newest line until the person scrolls up. */
function useFollowNewest(lines: LogLine[]): Following {
  const box: RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null);
  const [follows, setFollows]: [boolean, Dispatch<SetStateAction<boolean>>] = useState(true);
  useLayoutEffect(() => {
    if (follows && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines, follows]);

  // NOTE: a box in a dialog has no height until the dialog is shown, which is after the effect above.
  useEffect(() => {
    const el: HTMLDivElement | null = box.current;
    if (!el || !follows || !globalThis.ResizeObserver) return;
    const sizes = new ResizeObserver(() => (el.scrollTop = el.scrollHeight));
    sizes.observe(el);

    return () => sizes.disconnect();
  }, [follows]);

  const onScroll = ({ currentTarget }: UIEvent<HTMLDivElement>): void => {
    const { scrollHeight, scrollTop, clientHeight } = currentTarget;
    const below: number = scrollHeight - scrollTop - clientHeight;
    const atEnd: boolean = below < LOG_END_SLACK_PX;
    setFollows(atEnd);
  };

  const jump = (): void => {
    setFollows(true);
    box.current?.focus();
  };

  const following: Following = { box, follows, onScroll, jump };

  return following;
}

/** Whether new lines are followed, as `tail -f` does, and how long the agent has been quiet. */
function Tail({ follows, time }: { follows: boolean; time: string }): ReactNode {
  const now: number = useNow(LAST_ACTIVITY_TICK_MS);
  const quiet: string = duration(now - Date.parse(time));

  return (
    <p className="text-muted flex items-center gap-2 text-caption">
      <i
        className={cx('size-2 rounded-full', follows ? 'bg-claude animate-pulse' : 'bg-dim')}
        aria-hidden="true"
      />
      <span className={cx('font-medium', follows && 'text-(--tk-agent)')}>
        {follows ? 'Live' : 'Paused'}
      </span>
      <span>Last activity {quiet} ago</span>
    </p>
  );
}

function Lines({
  lines,
  big,
  newest,
}: {
  lines: LogLine[];
  big: boolean;
  /** When the agent last did something, while it works. */
  newest?: string;
}): ReactNode {
  const { box, follows, onScroll, jump }: Following = useFollowNewest(lines);

  return (
    <>
      <div
        ref={box}
        role="region"
        aria-label="Log lines"
        data-autofocus={big || undefined}
        // NOTE: so the keyboard can scroll it.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        onScroll={onScroll}
        className={cx('overflow-y-auto', big ? 'min-h-0 flex-1' : 'max-h-80')}
      >
        <ol className={cx('grid grid-cols-1 font-mono', big ? 'text-caption' : 'text-micro')}>
          {lines.map((line) => (
            <Line key={line.seq} line={line} />
          ))}
        </ol>
        {newest && (
          <span
            aria-hidden="true"
            className="bg-ink mt-1 ml-1.5 block h-3 w-1.5 animate-pulse motion-reduce:animate-none"
          />
        )}
        {!lines.length && <p className="text-muted px-1.5 text-body">No lines to show here.</p>}
      </div>
      <div className="flex min-h-7 items-center justify-between gap-2">
        {newest ? <Tail follows={follows} time={newest} /> : <span />}
        {!follows && (
          <button type="button" className="tk-btn tk-line h-7 px-2.5 text-caption" onClick={jump}>
            Jump to latest
          </button>
        )}
      </div>
    </>
  );
}

function DetailSwitch({ chosen }: { chosen: LogDetail }): ReactNode {
  // NOTE: the log can be on the page and over it at once, and radios of one name are one choice.
  const name: string = useId();

  return (
    <div role="radiogroup" aria-label="Log detail" className="views">
      {Object.entries(DETAIL_LABEL).map(([value, label]) => (
        <label key={value} className="cursor-pointer">
          <input
            type="radio"
            name={name}
            className="sr-only"
            checked={value === chosen}
            onChange={() => setPref('log', value)}
          />
          {label}
        </label>
      ))}
    </div>
  );
}

function emptyText({ has_events, kept_days }: RunEventList, going: boolean): string {
  // NOTE: forge sets has_events just before it stores the first batch.
  if (going) return 'The agent is at work. No events yet.';
  const days: string = plural(kept_days, 'day');
  const deleted: string = `This log was deleted: forge keeps a log for ${days}.`;
  const text: string = has_events ? deleted : 'This run has no log.';

  return text;
}

function Events({
  log,
  going,
  onEnlarge,
}: {
  log: RunEventList;
  going: boolean;
  /** Opens the log over the page. Left out where it already is. */
  onEnlarge?: () => void;
}): ReactNode {
  const pref: string = usePref('log');
  const detail: LogDetail = isDetail(pref) ? pref : 'short';
  const [find, setFind]: [string, Dispatch<SetStateAction<string>>] = useState('');
  const lines: LogLine[] = useMemo(() => linesOf(log.data, detail, find), [log.data, detail, find]);

  const big: boolean = !onEnlarge;
  const newest: RunEvent | undefined = log.data.at(-1);
  if (!newest)
    return (
      <div className="text-muted text-body">
        <p>{emptyText(log, going)}</p>
        {going && (
          <p className="tk-shim mt-1">
            <SwarmLine />
          </p>
        )}
      </div>
    );

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {big && (
          <>
            <input
              type="search"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder="Find in the log"
              aria-label="Find in the log"
              className="bg-panel2 placeholder:text-muted mr-auto h-8.5 w-72 max-w-full rounded-[7px] px-3 text-body outline-none"
            />
            <CopyButton text={logText(lines)} label="Copy log" className="btn-sm" />
          </>
        )}
        <DetailSwitch chosen={detail} />
        {onEnlarge && (
          <button
            type="button"
            className="tk-icon"
            aria-label="Open the log on the whole page"
            title="Open the log on the whole page"
            onClick={onEnlarge}
          >
            <Icon name="expand" />
          </button>
        )}
      </div>
      <Lines lines={lines} big={big} newest={going ? newest.time : undefined} />
    </>
  );
}

function BigLog({
  run,
  onClose,
  children,
}: {
  run: RunSummary;
  onClose: () => void;
  children: ReactNode;
}): ReactNode {
  return (
    <Dialog
      title={`Log · ${STATION_LABEL[run.station]}, attempt ${run.attempt}`}
      onClose={onClose}
      className={cx(TERMINAL, 'tk-full')}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">{children}</div>
    </Dialog>
  );
}

/** A run's log over the page from the start, for where there is no smaller one to open it from. */
export function RunLogDialog({
  ticketId,
  run,
  onClose,
}: {
  ticketId: string;
  run: RunSummary;
  onClose: () => void;
}): ReactNode {
  const { log, missing, error }: RunLogRead = useRunLog(ticketId, run, true);

  return (
    <BigLog run={run} onClose={onClose}>
      {log && <Events log={log} going={isRunning(run.status)} />}
      {!log && !error && (
        <p className="text-muted text-body">{missing ? 'No log.' : 'Reading the log…'}</p>
      )}
      {error && <p className="text-bad text-body">Could not read the log: {error.message}</p>}
    </BigLog>
  );
}

/** What the run's agent did. `asToday` shows where forge keeps no log, and until it has answered. */
export function RunLog({
  ticketId,
  run,
  asToday,
  onEnlarge,
  startsOpen,
}: {
  ticketId: string;
  run: RunSummary;
  asToday: ReactNode;
  /** The log was opened over the page. */
  onEnlarge?: () => void;
  /** Open from the start. */
  startsOpen?: boolean;
}): ReactNode {
  const [open, setOpen]: [boolean, Dispatch<SetStateAction<boolean>>] = useState(!!startsOpen);
  const { log, missing, error }: RunLogRead = useRunLog(ticketId, run, open);
  const [isBig, setIsBig]: [boolean, Dispatch<SetStateAction<boolean>>] = useState(false);
  const enlarge = (): void => {
    setIsBig(true);
    onEnlarge?.();
  };

  const going: boolean = isRunning(run.status);
  const failure: ReactNode = error && (
    <p className="text-bad text-body">Could not read the log: {error.message}</p>
  );

  const unread: boolean = !log && (missing || !error);
  if (unread) return asToday;

  return (
    <details open={open} className="border-line overflow-hidden rounded-lg border">
      {/* NOTE: not onToggle, which also fires for the state the log opens in. */}
      <summary
        className="label hover:text-ink cursor-pointer px-3 py-2 select-none rounded-lg -outline-offset-2"
        onClick={(e) => {
          e.preventDefault();
          setOpen(!open);
        }}
      >
        log · attempt {run.attempt}
      </summary>
      {open && (
        <div className={cx(TERMINAL, 'border-line grid grid-cols-1 gap-2 border-t px-3 py-2.5')}>
          {log && <Events log={log} going={going} onEnlarge={enlarge} />}
          {failure}
        </div>
      )}
      {isBig && log && (
        <BigLog run={run} onClose={() => setIsBig(false)}>
          <Events log={log} going={going} />
          {failure}
        </BigLog>
      )}
    </details>
  );
}
