import { useId, type ReactNode } from 'react';
import { cx } from '../lib/format';

/** A card with a title: a part of Home. */
export function Block({
  title,
  aside,
  className,
  children,
}: {
  title: string;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const id: string = useId();
  return (
    <section
      aria-labelledby={id}
      className={cx(
        'flex min-w-0 flex-col rounded-[14px] px-5 py-4 shadow-[0_0_0_1px_var(--color-line)]',
        className,
      )}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className="text-subtitle font-semibold">
          {title}
        </h2>
        {aside && <span className="text-muted">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

/** The figure of a block, and what it is of. */
export function Figure({ value, says }: { value: string; says: string }) {
  return (
    <p aria-live="polite" className="mt-2">
      <span className="block text-[24px] leading-[1.2] font-semibold tracking-[-0.02em] tabular-nums">
        {value}
      </span>
      <span className="text-muted mt-0.5 block">{says}</span>
    </p>
  );
}
