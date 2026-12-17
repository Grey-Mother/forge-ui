import type { ReactNode } from 'react';
import type { Role } from '../api/types';

const STRANDS: number = 4;
const WAVES: number = 24;
const POINTS: number = WAVES * 16;

/** One closed line of the ring: a circle whose radius swings in and out as it goes round. */
function strand(n: number): string {
  const phase: number = (n * 2 * Math.PI) / STRANDS;
  const at = (i: number): string => {
    const turn: number = (i * 2 * Math.PI) / POINTS;
    const r: number = 48 + 7 * Math.sin(WAVES * turn + phase);

    const x: string = (60 + r * Math.cos(turn)).toFixed(2);
    const y: string = (60 + r * Math.sin(turn)).toFixed(2);
    const point: string = `${x} ${y}`;

    return point;
  };

  const points: string = Array.from({ length: POINTS }, (_, i) => at(i)).join('L');
  const path: string = `M${points}Z`;

  return path;
}

const RING: string[] = Array.from({ length: STRANDS }, (_, n) => strand(n));

/** A guilloche, the engraved ring of a banknote or a share certificate, around the app's mark. */
export function Seal() {
  return (
    <span className="relative grid size-40 place-items-center">
      <svg viewBox="0 0 120 120" aria-hidden="true" className="seal absolute inset-0">
        {RING.map((d) => (
          <path key={d} d={d} pathLength={1} />
        ))}
      </svg>
      <img
        src="/logo.png"
        alt=""
        width="76"
        height="76"
        className="rounded-full [image-rendering:pixelated]"
      />
    </span>
  );
}

// NOTE: a diamond already means a gate on the pipeline, so the approver has an octagon.
const MARK: Record<Role, ReactNode> = {
  viewer: <circle cx="9" cy="9" r="7.3" />,
  member: <rect x="2" y="2" width="14" height="14" rx="3" />,
  approver: <path d="M5.9 1.6h6.2l4.3 4.3v6.2l-4.3 4.3H5.9l-4.3-4.3V5.9Z" strokeLinejoin="round" />,
  admin: (
    <path d="M2.2 2h13.6v7.6c0 3.6-3 5.9-6.8 7.2-3.8-1.3-6.8-3.6-6.8-7.2Z" strokeLinejoin="round" />
  ),
};

/** The role's mark. Its name always stands beside it, so a screen reader skips it. */
export function RoleMark({ role }: { role: Role }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      aria-hidden="true"
      className={role === 'approver' ? 'text-human shrink-0' : 'text-muted shrink-0'}
    >
      {MARK[role]}
    </svg>
  );
}
