import type { ReactNode } from 'react';
import type { Role } from '../api/types';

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
