import type { Station } from '../api/types';
import { cx } from '../lib/format';
import { STATION_LABEL, STEP_LABEL, stationSteps, type StepState } from '../lib/pipeline';

type Tracked = Parameters<typeof stationSteps>[0];
import { Icon } from './ui';

const STEP_COLOR: Record<StepState, string> = {
  pending: 'var(--color-dim)',
  skipped: 'var(--color-dim)',
  cancelled: 'var(--color-soft)',
  requested: 'var(--color-claude)',
  running: 'var(--color-claude)',
  waiting: 'var(--color-human)',
  succeeded: 'var(--color-ok)',
  incomplete: 'var(--color-warn)',
  failed: 'var(--color-bad)',
};
const ACTIVE: StepState[] = ['requested', 'running'];

const describe = (t: Tracked) =>
  stationSteps(t)
    .map((s) => `${STATION_LABEL[s.station]}: ${STEP_LABEL[s.state]}`)
    .join(', ');

/** Five thin segments, one per station: where a ticket is on the floor, at a glance. */
export function StationBar({ ticket }: { ticket: Tracked }) {
  return (
    <div role="img" aria-label={describe(ticket)} className="grid min-w-44 grid-cols-5 gap-1">
      {stationSteps(ticket).map(({ station, state, attempt }) => (
        <i
          key={station}
          title={`${STATION_LABEL[station]}: ${STEP_LABEL[state]}${attempt > 1 ? ` · attempt ${attempt}` : ''}`}
          className={cx('h-2 rounded-sm', ACTIVE.includes(state) && 'animate-breathe')}
          style={{
            background:
              state === 'skipped'
                ? `repeating-linear-gradient(90deg, ${STEP_COLOR[state]} 0 3px, transparent 3px 6px)`
                : STEP_COLOR[state],
            opacity: state === 'succeeded' ? 0.5 : 1,
          }}
        />
      ))}
    </div>
  );
}

function StepNode({ state }: { state: StepState }) {
  const color = STEP_COLOR[state];
  const active = ACTIVE.includes(state);
  const filled = state !== 'pending' && state !== 'skipped' && state !== 'requested';
  return (
    <span className="relative grid size-8 place-items-center">
      {(active || state === 'waiting') && (
        <span
          className="animate-breathe absolute -inset-1 rounded-full"
          style={{ boxShadow: `0 0 0 2px color-mix(in srgb, ${color} 45%, transparent)` }}
        />
      )}
      <span
        className="relative grid size-8 place-items-center rounded-full"
        style={{
          color: filled ? 'var(--color-bg)' : color,
          background: filled ? color : 'var(--color-panel)',
          boxShadow: `inset 0 0 0 2px ${color}`,
          borderStyle: 'dashed',
        }}
      >
        {state === 'succeeded' && <Icon name="check" strokeWidth={2.2} />}
        {(state === 'failed' || state === 'cancelled') && <Icon name="close" strokeWidth={2.2} />}
        {state === 'running' && (
          <Icon name="spark" size={13} className="animate-spin [animation-duration:3s]" />
        )}
        {state === 'waiting' && <span className="text-[13px] leading-none font-semibold">!</span>}
        {state === 'incomplete' && (
          <span className="text-[13px] leading-none font-semibold">~</span>
        )}
      </span>
    </span>
  );
}

/**
 * The ticket's journey through the stations. Each station is a button: picking one shows its runs.
 */
export function StationTrack({
  ticket,
  selected,
  onSelect,
}: {
  ticket: Tracked;
  selected: Station;
  onSelect: (station: Station) => void;
}) {
  const steps = stationSteps(ticket);
  return (
    <ol aria-label="Stations" className="grid @md:grid-cols-5">
      {steps.map(({ station, state, attempt }, i) => {
        const reached = state !== 'pending';
        const on = station === selected;
        return (
          <li key={station} className="relative">
            {i > 0 && (
              <span
                aria-hidden="true"
                className="absolute top-6 right-1/2 hidden h-0.5 w-full -translate-y-1/2 @md:block"
                style={{
                  background: reached ? STEP_COLOR.succeeded : 'var(--color-line)',
                  opacity: reached ? 0.55 : 1,
                }}
              />
            )}
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(station)}
              className={cx(
                'relative flex w-full items-center gap-3 rounded-lg px-2 py-1.5 transition-colors @md:flex-col @md:gap-1.5 @md:px-1 @md:py-2 @md:text-center',
                on ? 'bg-panel2' : 'hover:bg-panel2/60',
              )}
            >
              <StepNode state={state} />
              <span className="grid min-w-0 gap-0.5 text-left @md:gap-1.5 @md:text-center">
                <span className={cx('text-[13px] font-medium', !reached && 'text-soft')}>
                  {STATION_LABEL[station]}
                </span>
                <span
                  className="font-mono text-[11px] leading-tight"
                  style={{ color: reached ? STEP_COLOR[state] : 'var(--color-soft)' }}
                >
                  {STEP_LABEL[state]}
                  {attempt > 1 && <span className="block">attempt {attempt}</span>}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export { STEP_COLOR };
