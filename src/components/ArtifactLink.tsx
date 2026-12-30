import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useArtifact } from '../api/queries';
import type { ArtifactSummary } from '../api/types';
import { isLink, linkIn, openable, tableIn } from '../lib/artifacts';
import { cx } from '../lib/format';
import { setPref, usePref } from '../lib/prefs';
import { altOf } from '../lib/screenshots';
import { Dialog } from './Dialog';
import { Markdown } from './Markdown';
import { PlanContents, PlanText } from './PlanText';
import { Picture } from './Screenshots';
import { Icon } from './ui';

/** A link as a card: its site, then the rest of its address. An `s3://` one cannot be opened. */
function LinkCard({ link }: { link: string }) {
  const [, site, path] = /^\w+:\/\/([^/?#]+)(.*)$/.exec(link) ?? [];
  const text = (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="truncate text-subtitle font-medium">{site ?? link}</span>
      <span className="text-muted text-caption [overflow-wrap:anywhere]">{path || '/'}</span>
    </span>
  );
  const look = 'shadow-card flex items-center gap-3 rounded-lg p-3.5';
  if (!openable(link)) return <div className={look}>{text}</div>;
  return (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      className={`${look} hover:bg-panel2/60 transition-colors`}
    >
      {text}
      <Icon name="arrow" className="text-muted shrink-0" />
    </a>
  );
}

const MAX_ROWS = 200;
const isNumber = (cell: string): boolean => /^[-+]?[$€£]?[\d,.]+%?$/.test(cell);

function DataTable({ rows: [head = [], ...rows] }: { rows: string[][] }) {
  const numeric: boolean[] = head.map((_, i) => rows.every((row) => isNumber(row[i]!)));
  const side = (i: number): string => (numeric[i] ? 'text-right' : 'text-left');
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-body tabular-nums">
        <thead>
          <tr>
            {head.map((cell, i) => (
              <th
                key={i}
                className={`text-muted pr-3.5 pb-2 text-caption font-normal whitespace-nowrap last:pr-0 ${side(i)}`}
              >
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, MAX_ROWS).map((row, r) => (
            <tr key={r}>
              {row.map((cell, i) => (
                <td key={i} className={`border-line border-t py-2 pr-3.5 last:pr-0 ${side(i)}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > MAX_ROWS && (
        <p className="text-muted mt-2 text-caption">
          The first {MAX_ROWS} of {rows.length} rows
        </p>
      )}
    </div>
  );
}

/** The content before forge answers: a title and two sections, spaced as Markdown is. */
export function ContentSkeleton() {
  return (
    <div role="status" aria-label="Loading content" className="flex flex-col gap-5">
      {[['82%'], ['16%', '97%', '92%', '58%'], ['28%', '95%', '70%']].map(([head, ...lines]) => (
        <div key={head}>
          <span className="flex h-6.5 items-center">
            <span className="orbit-sk h-3.5 rounded-md" style={{ width: head }} />
          </span>
          {lines.map((width) => (
            <span key={width} className="flex h-5.75 items-center">
              <span className="orbit-sk h-2.5 rounded-md" style={{ width }} />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/** What an artifact holds, read when shown: a link, a table, an image, or else Markdown. */
export function ArtifactContent({ id, modified }: { id: string; modified?: string }) {
  const { data, error, isPending } = useArtifact(id, modified);
  const link: string | undefined = data && isLink(data.content) ? linkIn(data.content) : undefined;
  const table: string[][] | undefined = useMemo(
    () => (data?.type === 'data' ? tableIn(data.content) : undefined),
    [data],
  );
  if (error) return <p className="text-bad text-body">{error.message}</p>;
  if (isPending) return <ContentSkeleton />;
  if (data.type === 'image')
    return (
      <Picture
        content={data.content}
        alt={data.image ? altOf(data.image) : data.name}
        className="mx-auto max-w-full"
      />
    );

  if (link) return <LinkCard link={link} />;
  if (table) return <DataTable rows={table} />;
  // NOTE: a key, so what was folded in one plan is not folded in the next.
  if (data.type === 'plan') return <PlanText key={id}>{data.content}</PlanText>;
  return <Markdown>{data.content}</Markdown>;
}

/** The way to an artifact on the Artifacts page, where it has its tickets, its edit and its URL. */
export function OpenInArtifacts({ id }: { id: string }) {
  return (
    <Link to={`/artifacts?id=${id}`} className="btn btn-sm">
      Open in Artifacts
      <Icon name="arrow" size={11} />
    </Link>
  );
}

const FULL: string = 'full';

/** An artifact over the page, or on all of it. The size someone picks stays for the next one. */
export function ArtifactDialog({
  artifact: { id, name },
  onClose,
  header,
  className,
}: {
  artifact: Pick<ArtifactSummary, 'id' | 'name'>;
  onClose: () => void;
  header?: ReactNode;
  /** How it looks when it is not on the whole page. */
  className: string;
}) {
  const isFull: boolean = usePref('artifact') === FULL;
  const { data } = useArtifact(id);
  const box = useRef<HTMLDivElement>(null);
  const isPlan: boolean = data?.type === 'plan' && !isLink(data.content);
  const isWide: boolean = data?.type === 'data' || data?.type === 'image';
  const size: string = isFull ? 'Shrink' : 'Expand to the whole page';

  return (
    <Dialog
      title={name}
      onClose={onClose}
      className={isFull ? 'tk-full' : className}
      header={
        <>
          {header}
          <button
            type="button"
            aria-label={size}
            title={size}
            className="tk-icon"
            onClick={() => setPref('artifact', isFull ? '' : FULL)}
          >
            <Icon name={isFull ? 'shrink' : 'expand'} />
          </button>
        </>
      }
    >
      <div className="flex min-h-0 flex-1">
        {isFull && isPlan && data && <PlanContents content={data.content} box={box} />}
        <div ref={box} className="min-h-0 min-w-0 flex-1 overflow-y-auto px-5.5 pt-5.5 pb-10">
          <div className={cx(isFull && !isWide && 'mx-auto max-w-[760px]')}>
            <ArtifactContent id={id} />
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/** An artifact's name. Lists leave its content out, so a click fetches it and shows it. */
export function ArtifactLink({
  artifact,
  className = 'min-w-0 truncate text-left underline-offset-2 hover:underline',
  children = artifact.name,
  title,
}: {
  artifact: Pick<ArtifactSummary, 'id' | 'name'>;
  className?: string;
  /** What to click, when that is not its name. */
  children?: ReactNode;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" title={title} onClick={() => setOpen(true)} className={className}>
        {children}
      </button>
      {open && (
        <ArtifactDialog
          artifact={artifact}
          onClose={() => setOpen(false)}
          header={<OpenInArtifacts id={artifact.id} />}
          className="w-[min(860px,94vw)]"
        />
      )}
    </>
  );
}
