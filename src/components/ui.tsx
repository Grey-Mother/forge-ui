import type { ReactNode, SVGProps } from 'react';
import type { ColumnId, Priority, RiskLevel, TicketStatus } from '../api/types';
import { PRIORITY_LEVEL } from '../lib/board';
import { cx, nameColor } from '../lib/format';
import { STATUS_LABEL } from '../lib/pipeline';

type IconName =
  | 'plus'
  | 'close'
  | 'spark'
  | 'arrow'
  | 'check'
  | 'comment'
  | 'doc'
  | 'grip'
  | 'search'
  | 'board'
  | 'pipeline'
  | 'list'
  | 'design'
  | 'artifact'
  | 'agent'
  | 'settings'
  | 'sun'
  | 'moon';

const PATHS: Record<IconName, ReactNode> = {
  plus: <path d="M8 3v10M3 8h10" />,
  close: <path d="m4 4 8 8M12 4l-8 8" />,
  spark: <path d="M8 1.5v13M1.5 8h13M3.4 3.4l9.2 9.2M12.6 3.4l-9.2 9.2" strokeWidth="2" />,
  arrow: <path d="M5 11 11 5M6 5h5v5" />,
  check: <path d="m3.5 8.3 3 3 6-6.4" />,
  comment: <path d="M2.5 3h11v7.5H7L4 13v-2.5H2.5z" strokeLinejoin="round" />,
  doc: <path d="M4 2h5.5L12 4.5V14H4zM6 8h4M6 10.5h4" strokeLinejoin="round" />,
  grip: (
    <g fill="currentColor" stroke="none">
      {[3, 8, 13].flatMap((y) =>
        [5.5, 10.5].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.4" />),
      )}
    </g>
  ),
  search: <path d="M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10ZM11 11l3 3" />,
  board: <path d="M2.5 2.5h3v11h-3zM6.5 2.5h3v7h-3zM10.5 2.5h3v9h-3z" strokeLinejoin="round" />,
  pipeline: (
    <>
      <circle cx="3" cy="8" r="1.6" />
      <circle cx="8" cy="8" r="1.6" />
      <circle cx="13" cy="8" r="1.6" />
      <path d="M4.6 8h1.8M9.6 8h1.8" />
    </>
  ),
  list: <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />,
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
  settings: (
    <>
      <circle cx="8" cy="8" r="2.2" />
      <path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6 5 5M11 11l1.4 1.4M3.6 12.4 5 11M11 5l1.4-1.4" />
    </>
  ),
  sun: (
    <>
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" />
    </>
  ),
  moon: <path d="M13 9.5A5.5 5.5 0 0 1 6.5 3 5.5 5.5 0 1 0 13 9.5Z" strokeLinejoin="round" />,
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

export function Avatar({ name, size = 22 }: { name?: string; size?: number }) {
  const style = { width: size, height: size, fontSize: size * 0.45 };
  if (!name)
    return (
      <span
        aria-hidden="true"
        style={style}
        className="border-dim text-soft grid shrink-0 place-items-center rounded-full border border-dashed font-mono"
      >
        +
      </span>
    );
  const color = name === 'Claude' ? 'var(--color-claude)' : nameColor(name);
  return (
    <span
      aria-hidden="true"
      style={{
        ...style,
        color,
        background: `color-mix(in srgb, ${color} 18%, transparent)`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 35%, transparent)`,
      }}
      className="grid shrink-0 place-items-center rounded-full font-mono font-medium"
    >
      {name[0]}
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

export function PriorityTag({ prio }: { prio?: Priority | '' }) {
  if (!prio) return null;
  return (
    <span
      title={`${prio} priority`}
      className={cx(
        'inline-flex items-center gap-1 font-mono text-[11px]',
        prio === 'high' ? 'text-bad' : prio === 'medium' ? 'text-muted' : 'text-soft',
      )}
    >
      <PriorityBars prio={prio} />
      {prio}
    </span>
  );
}

const COLUMN_ICON: Record<ColumnId, ReactNode> = {
  ready: (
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
  doing: (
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

export function PartTag({ name, color }: { name?: string; color?: string }) {
  return (
    <span className="text-muted inline-flex items-center gap-1.5 font-mono text-[11px]">
      <i
        className="size-1.5 shrink-0 rounded-full"
        style={{ background: color ?? 'var(--color-soft)' }}
      />
      <span className="truncate">{name || 'No part'}</span>
    </span>
  );
}

const RISK_COLOR: Record<RiskLevel, string> = {
  R0: 'var(--color-ok)',
  R1: 'var(--color-run)',
  R2: 'var(--color-warn)',
  R3: 'var(--color-bad)',
};

export function RiskBadge({ risk }: { risk?: RiskLevel }) {
  if (!risk)
    return (
      <span
        className="text-soft font-mono text-[11px]"
        title="No risk set: treated as R3 until someone sets one"
      >
        –
      </span>
    );
  return (
    <span
      className="rounded px-1.5 py-0.5 font-mono text-[11px] font-medium"
      style={{
        color: RISK_COLOR[risk],
        background: `color-mix(in srgb, ${RISK_COLOR[risk]} 15%, transparent)`,
      }}
    >
      {risk}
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

export function StatusBadge({ status }: { status: TicketStatus }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 text-[12.5px] whitespace-nowrap"
      style={{ color: STATUS_COLOR[status] }}
    >
      <i
        className={cx(
          'size-1.5 rounded-full bg-current',
          status === 'in_progress' && 'animate-breathe',
        )}
      />
      {STATUS_LABEL[status]}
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
        <h1 className="text-[22px] leading-tight font-medium tracking-tight text-balance">
          {title}
          {accent && <em className="font-serif text-[1.12em] font-normal"> {accent}</em>}
        </h1>
        {lede && <p className="text-muted mt-1 max-w-[80ch] text-[13px]">{lede}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="border-line text-soft rounded-lg border border-dashed px-3 py-6 text-center font-mono text-[11px]">
      {children}
    </div>
  );
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="panel px-4 py-3">
      <div className="label">{label}</div>
      <div
        className="mt-1 text-2xl font-medium tracking-tight tabular-nums"
        style={{ color: tone }}
      >
        {value}
      </div>
    </div>
  );
}
