import type { PlanVersion } from '../lib/planVersions';
import { ArtifactLink } from './ArtifactLink';
import { GATE_STATUS } from './GateDetail';
import type { ReactNode } from 'react';
import { Icon } from './ui';

export function PlanStatus({ status }: Pick<PlanVersion, 'status'>): ReactNode {
  if (!status) return null;
  const { says, color }: { says: string; color: string } = GATE_STATUS[status];

  return (
    <span className="text-muted ml-auto flex flex-none items-center gap-1.5 text-caption whitespace-nowrap">
      <i aria-hidden="true" className="size-1.5 rounded-full" style={{ background: color }} />
      {says}
    </span>
  );
}

const isOne = (count: number): boolean => count === 1;

export function OlderPlans({ count, children }: { count: number; children: ReactNode }): ReactNode {
  if (!count) return null;

  return (
    <details>
      <summary className="text-muted hover:text-ink cursor-pointer text-caption select-none">
        {isOne(count) ? '1 older plan' : `${count} older plans`}
      </summary>
      {children}
    </details>
  );
}

function PlanRow({ version: { plan, label, status } }: { version: PlanVersion }): ReactNode {
  return (
    <li className="flex min-w-0 items-center gap-2 text-body">
      <Icon name="artifact" size={13} className="text-muted shrink-0" />
      <ArtifactLink artifact={plan} title={plan.name}>
        {label}
      </ArtifactLink>
      <PlanStatus status={status} />
    </li>
  );
}

export function PlanVersions({ versions }: { versions: PlanVersion[] }): ReactNode {
  const [newest, ...older]: PlanVersion[] = versions;
  if (!newest) return null;

  return (
    <>
      <ul>
        {/* NOTE: by its plan, so that an open one never turns into a newer one. */}
        <PlanRow key={newest.plan.id} version={newest} />
      </ul>
      {/* NOTE: by the newest plan, so that the fold closes when another one arrives. */}
      <OlderPlans key={newest.plan.id} count={older.length}>
        <ul className="mt-1.5 grid grid-cols-1 gap-1.5">
          {older.map((version) => (
            <PlanRow key={version.plan.id} version={version} />
          ))}
        </ul>
      </OlderPlans>
    </>
  );
}
