import type { ReactNode } from 'react';

export interface Gap {
  what: string;
  /** What forge has to add: the table and the endpoint. */
  needs: ReactNode;
}

/** An honest empty state: forge serves nothing for this yet, and here is what it would take. */
export function NotInForge({ title, gaps }: { title: string; gaps: Gap[] }) {
  return (
    <section aria-label={title} className="border-line rounded-xl border border-dashed p-4">
      <h2 className="text-subtitle font-semibold">{title}</h2>
      <dl className="mt-2 grid gap-2.5">
        {gaps.map((g) => (
          <div key={g.what} className="grid gap-0.5 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-3">
            <dt className="label pt-0.5">{g.what}</dt>
            <dd className="text-muted text-body [&_code]:text-ink [&_code]:font-mono [&_code]:text-caption">
              {g.needs}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
