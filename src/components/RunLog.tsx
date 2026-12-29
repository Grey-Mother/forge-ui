import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from 'react';
import type { RunEvent, RunEventList, RunStatus, RunSummary } from '../api/types';
import { useRunLog, type RunLogRead } from '../api/queries';
import { shortLines, type LogLine } from '../lib/runLog';
import { clock, cx, duration, plural } from '../lib/format';
import { setPref, usePref } from '../lib/prefs';
import { useNow } from '../lib/now';

const OPEN_AT_FIRST: Record<RunStatus, boolean> = {
  requested: false,
  running: true,
  succeeded: false,
  incomplete: true,
  failed: true,
};

type Detail = 'short' | 'all';
const DETAIL_LABEL: Record<Detail, string> = { short: 'Short', all: 'All' };
const ACTIVITY_TICK_MS: number = 1000;
// NOTE: a scroll position at the end can be a fraction off it.
const END_SLACK_PX: number = 8;

const isRunning = (status: RunStatus): boolean => status === 'running';
const isAll = (detail: string): boolean => detail === 'all';
const isError = (line: LogLine): boolean => line.type === 'error';
const isStep = (line: LogLine): boolean => line.type === 'step';
const hasTime = (line: LogLine): line is RunEvent => line.type !== 'tools';

// NOTE: an agent wrote the text, so it is only ever a React text node.
function Line({ line }: { line: LogLine }) {
  return (
    <li className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-2">
      <span className="text-muted tabular-nums">{hasTime(line) && clock(line.time)}</span>
      {isError(line) ? (
        <span className="text-bad font-semibold">
          <span aria-hidden="true">! </span>
          <span className="sr-only">Error: </span>
          {line.text}
        </span>
      ) : (
        <span className={cx(!isStep(line) && 'text-muted font-mono')}>{line.text}</span>
      )}
    </li>
  );
}

/** The lines, in a box that follows the newest one until the person scrolls up. */
function Lines({ lines }: { lines: LogLine[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [follows, setFollows] = useState(true);
  useLayoutEffect(() => {
    if (follows && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines, follows]);

  const onScroll = ({ currentTarget }: UIEvent<HTMLDivElement>): void => {
    const { scrollHeight, scrollTop, clientHeight } = currentTarget;
    const below: number = scrollHeight - scrollTop - clientHeight;
    const atEnd: boolean = below < END_SLACK_PX;
    setFollows(atEnd);
  };
  const jump = (): void => {
    setFollows(true);
    box.current?.focus();
  };

  return (
    <>
      <div
        ref={box}
        role="region"
        aria-label="Log lines"
        // NOTE: so the keyboard can scroll it.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        onScroll={onScroll}
        className="max-h-80 overflow-y-auto"
      >
        <ol className="grid grid-cols-1 gap-1 text-caption">
          {lines.map((line) => (
            <Line key={line.seq} line={line} />
          ))}
        </ol>
      </div>
      {!follows && (
        <button type="button" className="btn btn-sm justify-self-end" onClick={jump}>
          Jump to latest
        </button>
      )}
    </>
  );
}

function LastActivity({ time }: { time: string }) {
  const now: number = useNow(ACTIVITY_TICK_MS);
  const since: number = now - Date.parse(time);
  const quiet: string = duration(since);

  return <p className="text-muted text-caption">Last activity {quiet} ago</p>;
}

function DetailSwitch({ all }: { all: boolean }) {
  const chosen: Detail = all ? 'all' : 'short';

  return (
    <div role="radiogroup" aria-label="Log detail" className="views justify-self-end">
      {Object.entries(DETAIL_LABEL).map(([value, label]) => (
        <label key={value} className="cursor-pointer">
          <input
            type="radio"
            name="log-detail"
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

function Events({ log, going }: { log: RunEventList; going: boolean }) {
  const detail: string = usePref('log');
  const all: boolean = isAll(detail);
  const lines: LogLine[] = useMemo(() => (all ? log.data : shortLines(log.data)), [log.data, all]);
  const newest: RunEvent | undefined = log.data.at(-1);
  const empty: string = emptyText(log, going);
  if (!newest) return <p className="text-muted text-body">{empty}</p>;

  return (
    <>
      <DetailSwitch all={all} />
      <Lines lines={lines} />
      {going && <LastActivity time={newest.time} />}
    </>
  );
}

/** What the run's agent did. `asToday` shows where forge keeps no log, and until it has answered. */
export function RunLog({
  ticketId,
  run,
  asToday,
}: {
  ticketId: string;
  run: RunSummary;
  asToday: ReactNode;
}) {
  const { log, missing, error }: RunLogRead = useRunLog(ticketId, run);
  const [chosen, setChosen] = useState<boolean>();
  const open: boolean = chosen ?? OPEN_AT_FIRST[run.status];
  const unread: boolean = !log && (missing || !error);
  if (unread) return asToday;

  return (
    <details open={open} className="border-line rounded-lg border">
      {/* NOTE: not onToggle, which also fires for the state the log opens in. */}
      <summary
        className="label hover:text-ink cursor-pointer px-3 py-2 select-none"
        onClick={(e) => {
          e.preventDefault();
          setChosen(!open);
        }}
      >
        log · attempt {run.attempt}
      </summary>
      {open && (
        <div className="border-line grid grid-cols-1 gap-2 border-t px-3 py-2.5">
          {log && <Events log={log} going={isRunning(run.status)} />}
          {error && <p className="text-bad text-body">Could not read the log: {error.message}</p>}
        </div>
      )}
    </details>
  );
}
