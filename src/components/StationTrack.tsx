import { Link } from 'react-router';
import type { Station } from '../api/types';
import { cx } from '../lib/format';
import { STATION_LABEL, STEP_LABEL, stationSteps, type StepState } from '../lib/pipeline';

type Tracked = Parameters<typeof stationSteps>[0];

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

/**
 * Five thin segments, one per station: where a ticket is on the floor, at a glance. With `href`,
 * each segment links to its station; its hit area is taller than the bar it draws.
 */
export function StationBar({
  ticket,
  href,
}: {
  ticket: Tracked;
  href?: (station: Station) => string;
}) {
  return (
    <div
      role={href ? 'group' : 'img'}
      aria-label={describe(ticket)}
      className="grid min-w-44 grid-cols-5 gap-1"
    >
      {stationSteps(ticket).map(({ station, state, attempt }) => {
        const title = `${STATION_LABEL[station]}: ${STEP_LABEL[state]}${attempt > 1 ? ` · attempt ${attempt}` : ''}`;
        const bar = (
          <i
            className={cx(
              'block h-2 rounded-sm transition-transform',
              ACTIVE.includes(state) && 'animate-breathe',
              href && 'group-hover/seg:scale-y-150',
            )}
            style={{
              background:
                state === 'skipped'
                  ? `repeating-linear-gradient(90deg, ${STEP_COLOR[state]} 0 3px, transparent 3px 6px)`
                  : STEP_COLOR[state],
              opacity: state === 'succeeded' ? 0.5 : 1,
            }}
          />
        );
        return href ? (
          <Link
            key={station}
            to={href(station)}
            title={title}
            aria-label={`Open at ${title}`}
            className="group/seg -my-2 block py-2"
          >
            {bar}
          </Link>
        ) : (
          <span key={station} title={title}>
            {bar}
          </span>
        );
      })}
    </div>
  );
}

export { STEP_COLOR };
