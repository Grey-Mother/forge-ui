import type { ReactNode, SVGProps } from 'react';
import type { Priority, Risk, RiskLevel, TicketStatus } from '../api/types';
import { PRIORITY_LEVEL, type ColumnId } from '../lib/board';
import { cx, nameColor } from '../lib/format';
import { STATUS_LABEL, WAITING_FOR_CHECKS } from '../lib/pipeline';

type IconName =
  | 'plus'
  | 'close'
  | 'spark'
  | 'arrow'
  | 'check'
  | 'search'
  | 'board'
  | 'pipeline'
  | 'ticket'
  | 'design'
  | 'artifact'
  | 'agent'
  | 'settings'
  | 'sun'
  | 'moon'
  | 'filter'
  | 'pr'
  | 'merged'
  | 'corner'
  | 'alert'
  | 'people';

const PATHS: Record<IconName, ReactNode> = {
  plus: <path d="M8 3v10M3 8h10" />,
  alert: <path d="M8 14.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM8 4.8v3.6M8 11h.01" />,
  close: <path d="m4 4 8 8M12 4l-8 8" />,
  spark: <path d="M8 1.5v13M1.5 8h13M3.4 3.4l9.2 9.2M12.6 3.4l-9.2 9.2" strokeWidth="2" />,
  arrow: <path d="M5 11 11 5M6 5h5v5" />,
  check: <path d="m3.5 8.3 3 3 6-6.4" />,
  search: <path d="M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10ZM11 11l3 3" />,
  board: (
    <>
      <rect x="2" y="2" width="12" height="12" rx="2" />
      <path d="M5 5v6M8 5v3M11 5v4.5" />
    </>
  ),
  pipeline: (
    <>
      <circle cx="3" cy="8" r="1.6" />
      <circle cx="8" cy="8" r="1.6" />
      <circle cx="13" cy="8" r="1.6" />
      <path d="M4.6 8h1.8M9.6 8h1.8" />
    </>
  ),
  ticket: (
    <path
      d="M2 4h12v2.5a1.5 1.5 0 0 0 0 3V12H2V9.5a1.5 1.5 0 0 0 0-3zM9.5 7v2"
      strokeLinejoin="round"
    />
  ),
  design: (
    <path d="M2.5 3h11v8h-11zM2.5 8.5l3-2.5 3 2.5 2-1.5 3 2.5M6 13.5h4" strokeLinejoin="round" />
  ),
  artifact: (
    <path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5zM2.5 5 8 8.2 13.5 5M8 8.2v6" strokeLinejoin="round" />
  ),
  agent: (
    <>
      <rect x="3" y="5" width="10" height="8" rx="2" />
      <path d="M8 5V2.5M6 9v1M10 9v1" />
    </>
  ),
  // Sliders, not a gear: at this size a gear looks like the sun of the dark mode button.
  settings: (
    <path d="M2.5 5h6M12.5 5h1M2.5 11h1M7.5 11h6M10.5 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM5.5 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />
  ),
  sun: (
    <>
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" />
    </>
  ),
  moon: <path d="M13 9.5A5.5 5.5 0 0 1 6.5 3 5.5 5.5 0 1 0 13 9.5Z" strokeLinejoin="round" />,
  filter: <path d="M2.5 3.5h11L9.3 8.6v3.9l-2.6 1.2V8.6z" strokeLinejoin="round" />,
  pr: (
    <>
      <circle cx="4.5" cy="3.5" r="1.5" />
      <circle cx="4.5" cy="12.5" r="1.5" />
      <circle cx="11.5" cy="12.5" r="1.5" />
      <path d="M4.5 5v6M11.5 11V6.5a2 2 0 0 0-2-2H7.5M9 3l-1.5 1.5L9 6" />
    </>
  ),
  merged: (
    <>
      <circle cx="4.5" cy="3.5" r="1.5" />
      <circle cx="4.5" cy="12.5" r="1.5" />
      <circle cx="11.5" cy="8" r="1.5" />
      <path d="M4.5 5v6M4.5 5.5c0 2 2 2.5 5.5 2.5" />
    </>
  ),
  people: (
    <>
      <circle cx="6" cy="5.5" r="2.5" />
      <path d="M1.8 13.5a4.2 4.2 0 0 1 8.4 0M10.6 3.3a2.5 2.5 0 0 1 0 4.4M11.8 9.6a4.2 4.2 0 0 1 2.4 3.9" />
    </>
  ),
  corner: <path d="M5 3v6.5a1.5 1.5 0 0 0 1.5 1.5H12M9.5 8.5 12 11l-2.5 2.5" />,
};

export function Icon({
  name,
  size = 14,
  ...rest
}: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
      className="shrink-0"
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}

/** A button or link of the side rail; on a phone, of the bar along the bottom. */
export const RAIL_ITEM =
  'group text-muted hover:bg-panel2 hover:text-ink aria-[current=page]:bg-panel2 aria-[current=page]:text-ink relative grid size-8 shrink-0 place-items-center rounded-md transition-colors max-sm:size-10 max-sm:shrink [&_svg]:stroke-[1.25]';

/** The name of a rail item: always there for a screen reader, seen on hover and on keyboard focus. */
export function RailLabel({ children }: { children: ReactNode }) {
  return (
    <span className="bg-ink text-bg pointer-events-none absolute left-full ml-2 rounded-md px-2 py-1 text-caption whitespace-nowrap opacity-0 transition-opacity group-hover:opacity-100 group-hover:delay-300 group-focus-visible:opacity-100 max-sm:sr-only">
      {children}
    </span>
  );
}

export function Avatar({
  name,
  label = name,
  size = 22,
  pending = false,
}: {
  /** Picks the colour: an email, so it stays when the person is renamed. */
  name?: string;
  /** What its letter comes from. */
  label?: string;
  size?: number;
  /** Someone who has not been here yet: only a dashed outline. */
  pending?: boolean;
}) {
  const style = { width: size, height: size, fontSize: size * 0.45 };
  if (!name || !label)
    return (
      <span
        aria-hidden="true"
        style={style}
        className="border-dim text-soft grid shrink-0 place-items-center rounded-full border border-dashed font-mono"
      >
        +
      </span>
    );
  const color = nameColor(name);
  return (
    <span
      aria-hidden="true"
      style={{
        ...style,
        color,
        ...(pending
          ? { border: `1px dashed color-mix(in srgb, ${color} 65%, transparent)` }
          : {
              background: `color-mix(in srgb, ${color} 18%, transparent)`,
              boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 35%, transparent)`,
            }),
      }}
      className="grid shrink-0 place-items-center rounded-full font-mono leading-none font-semibold"
    >
      {[...label][0]!.toUpperCase()}
    </span>
  );
}

export function PriorityBars({ prio }: { prio: Priority }) {
  return (
    <svg width="13" height="11" viewBox="0 0 14 11" aria-hidden="true" className="shrink-0">
      {[1, 2, 3].map((i) => (
        <rect
          key={i}
          x={(i - 1) * 5}
          y={11 - i * 3 - 2}
          width="3.2"
          height={i * 3 + 2}
          rx="1"
          fill="currentColor"
          opacity={i <= PRIORITY_LEVEL[prio] ? 1 : 0.22}
        />
      ))}
    </svg>
  );
}

export function PriorityTag({ prio }: { prio?: Priority }) {
  if (!prio) return null;
  return (
    <span
      title={`${prio} priority`}
      className={cx(
        'inline-flex items-center gap-1 font-mono text-micro',
        prio === 'critical' || prio === 'high'
          ? 'text-bad'
          : prio === 'medium'
            ? 'text-muted'
            : 'text-soft',
      )}
    >
      <PriorityBars prio={prio} />
      {/* NOTE: on a narrow card the bars say it, and the ticket's tag gets the room. */}
      <span className="@max-[200px]:hidden">{prio}</span>
    </span>
  );
}

const COLUMN_ICON: Record<ColumnId, ReactNode> = {
  backlog: (
    <circle
      cx="8"
      cy="8"
      r="6"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeDasharray="2.4 2.2"
    />
  ),
  plan: (
    <path
      d="M8 1.8 14.2 8 8 14.2 1.8 8Z"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
  ),
  build: (
    <>
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M8 4.5A3.5 3.5 0 0 1 8 11.5Z" fill="currentColor" />
    </>
  ),
  review: (
    <>
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M8 8V4.5A3.5 3.5 0 1 1 4.5 8Z" fill="currentColor" />
    </>
  ),
  done: (
    <>
      <circle cx="8" cy="8" r="7" fill="currentColor" />
      <path
        d="m5 8.2 2 2 4-4.2"
        fill="none"
        stroke="var(--color-panel)"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
};

export function ColumnIcon({ id, color }: { id: ColumnId; color: string }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      style={{ color }}
      aria-hidden="true"
      className="shrink-0"
    >
      {COLUMN_ICON[id]}
    </svg>
  );
}

/** A ticket tag, with a stable colour per name. */
export function Tag({ name }: { name: string }) {
  return (
    <span className="text-muted inline-flex min-w-0 items-center gap-1.5 font-mono text-micro">
      <i className="size-1.5 shrink-0 rounded-full" style={{ background: nameColor(name) }} />
      <span className="truncate">{name}</span>
    </span>
  );
}

const RISK_COLOR: Record<RiskLevel, string> = {
  R0: 'var(--color-ok)',
  R1: 'var(--color-run)',
  R2: 'var(--color-warn)',
  R3: 'var(--color-bad)',
};

export function RiskBadge({ risk }: { risk?: Risk }) {
  if (!risk)
    return (
      <span className="text-soft font-mono text-micro" title="No risk level set">
        –
      </span>
    );
  return (
    <span
      title={risk.reason}
      className="rounded px-1.5 py-0.5 font-mono text-micro font-semibold"
      style={{
        color: RISK_COLOR[risk.level],
        background: `color-mix(in srgb, ${RISK_COLOR[risk.level]} 15%, transparent)`,
      }}
    >
      {risk.level}
    </span>
  );
}

const STATUS_COLOR: Record<TicketStatus, string> = {
  ready: 'var(--color-soft)',
  in_progress: 'var(--color-claude)',
  waiting: 'var(--color-human)',
  done: 'var(--color-ok)',
  cancelled: 'var(--color-soft)',
  failed: 'var(--color-bad)',
  rolled_back: 'var(--color-bad)',
};

/** A ticket's status. `checking`: forge waits for its pull requests' checks, so it says that. */
export function StatusBadge({ status, checking }: { status: TicketStatus; checking?: boolean }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 text-caption whitespace-nowrap"
      style={{ color: STATUS_COLOR[status] }}
    >
      <i
        className={cx(
          'size-1.5 rounded-full bg-current',
          status === 'in_progress' && 'animate-breathe',
        )}
      />
      {checking ? WAITING_FOR_CHECKS : STATUS_LABEL[status]}
    </span>
  );
}

export function PageHeader({
  title,
  accent,
  lede,
  children,
}: {
  title: string;
  accent?: string;
  lede?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-6 pt-6 pb-4">
      <div>
        <h1 className="text-display font-bold text-balance">
          {title}
          {accent && <em className="font-serif text-[1.12em] font-normal"> {accent}</em>}
        </h1>
        {lede && <p className="text-muted mt-1 max-w-[80ch] text-body">{lede}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="border-line text-soft rounded-lg border border-dashed px-3 py-6 text-center font-mono text-micro">
      {children}
    </div>
  );
}

/**
 * Where a ticket stands, as one glyph: a dashed ring in the backlog, a turning arc while an agent
 * works, a clock while it waits for a person, a check when it shipped, a cross when it stopped.
 */
export function StatusIcon({ status, size = 14 }: { status: TicketStatus; size?: number }) {
  const label: string = STATUS_LABEL[status];
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    role: 'img',
    'aria-label': label,
  };
  if (status === 'in_progress')
    return (
      <svg {...common} className="text-claude shrink-0 animate-spin [animation-duration:1.6s]">
        <circle
          cx="8"
          cy="8"
          r="5.5"
          fill="none"
          stroke="currentColor"
          strokeOpacity=".2"
          strokeWidth="1.6"
        />
        <path
          d="M8 2.5a5.5 5.5 0 0 1 5.5 5.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  if (status === 'waiting')
    return (
      <svg {...common} className="text-human shrink-0">
        <circle cx="8" cy="8" r="6.5" fill="currentColor" />
        <path
          d="M8 4.8V8l2 1.4"
          fill="none"
          stroke="var(--color-bg)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  if (status === 'done')
    return (
      <svg {...common} className="text-ok shrink-0">
        <circle cx="8" cy="8" r="6.5" fill="currentColor" />
        <path
          d="m5.2 8.2 1.9 1.9 3.7-3.9"
          fill="none"
          stroke="var(--color-bg)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  if (status === 'ready')
    return (
      <svg {...common} className="text-soft shrink-0">
        <circle
          cx="8"
          cy="8"
          r="5.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeDasharray="2.2 2.2"
        />
      </svg>
    );
  return (
    <svg {...common} className="text-bad shrink-0">
      <circle cx="8" cy="8" r="6.5" fill="currentColor" />
      <path
        d="m5.8 5.8 4.4 4.4m0-4.4-4.4 4.4"
        fill="none"
        stroke="var(--color-bg)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** A pull request as a small chip: its number, and whether forge saw it merge. */
export function PrChip({ pr }: { pr: { number: number; merged?: string; merge_error?: string } }) {
  const merged: boolean = !!pr.merged;
  return (
    <span
      className={cx(
        'bg-panel2 border-line inline-flex h-5 items-center gap-1 rounded-md border px-1.5 font-mono text-micro',
        merged ? 'text-run' : pr.merge_error ? 'text-bad' : 'text-muted',
      )}
    >
      <Icon name={merged ? 'merged' : 'pr'} size={11} />
      {merged ? 'Merged' : 'PR'} #{pr.number}
    </span>
  );
}
