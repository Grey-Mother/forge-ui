import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { ArtifactType, ListedArtifact } from '../api/types';
import { ARTIFACT_COLOR, ARTIFACT_LABEL } from '../lib/artifacts';
import { ago, cx } from '../lib/format';
import { Receipt, ReceiptTop } from './TicketPanel';

/** How many the list shows; the Artifacts page has them all. */
const MOST = 60;

/** Every artifact as a list to search, beside the office's whiteboard. */
export function LibraryPanel({
  artifacts,
  problem,
  onOpen,
  onPoint,
  onClose,
}: {
  /** Left out until forge has answered. */
  artifacts?: ListedArtifact[];
  problem?: string;
  onOpen: (id: string) => void;
  /** The mouse or the focus is on one, or left it. */
  onPoint: (id?: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [type, setType] = useState<ArtifactType>();
  const types: ArtifactType[] = useMemo(
    () => [...new Set(artifacts?.map((a) => a.type))],
    [artifacts],
  );
  const words: string[] = text.toLowerCase().split(/\s+/).filter(Boolean);
  const found: ListedArtifact[] = (artifacts ?? []).filter((a) => {
    const all: string = [a.name, ...a.tickets.map(({ key }) => key)].join(' ').toLowerCase();

    return (!type || a.type === type) && words.every((word) => all.includes(word));
  });

  return (
    <Receipt>
      <header className="flex flex-none flex-col gap-3 pt-4 pr-3.5 pb-3 pl-5">
        <ReceiptTop onClose={onClose}>
          <h2 className="text-title font-semibold">Plans and designs</h2>
        </ReceiptTop>
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Search plans and designs"
          placeholder="Search by name or ticket"
          className="tk-field h-8 w-full px-2.5 py-0 text-body"
        />
        {types.length > 1 && (
          <div role="group" aria-label="Type" className="flex flex-wrap gap-1">
            {[undefined, ...types].map((t) => (
              <button
                key={t ?? 'all'}
                type="button"
                aria-pressed={type === t}
                onClick={() => setType(t)}
                className={cx('tk-btn h-7 px-2.5', type === t && 'bg-panel2')}
              >
                {t ? ARTIFACT_LABEL[t] : 'All'}
              </button>
            ))}
          </div>
        )}
      </header>
      <div className="mx-5 min-h-0 flex-auto overflow-x-hidden overflow-y-auto border-t border-dashed border-(--tk-faint) py-2">
        {!artifacts && problem && (
          <p role="status" className="text-muted py-3 text-body">
            {problem}
          </p>
        )}
        {!artifacts && !problem && (
          <div role="status" aria-label="Loading plans and designs">
            {['82%', '58%', '74%', '66%', '90%'].map((width) => (
              <div key={width} className="flex flex-col gap-2 px-2 py-2.5">
                <span className="orbit-sk h-3 rounded-md" style={{ width }} />
                <span className="orbit-sk h-2.5 w-1/3 rounded-md" />
              </div>
            ))}
          </div>
        )}
        {artifacts && !found.length && (
          <p role="status" className="text-muted py-3 text-body">
            {artifacts.length ? 'Nothing matches.' : 'None yet. The first plan shows up here.'}
          </p>
        )}
        <ul>
          {found.slice(0, MOST).map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => onOpen(a.id)}
                onPointerEnter={() => onPoint(a.id)}
                onPointerLeave={() => onPoint()}
                onFocus={() => onPoint(a.id)}
                onBlur={() => onPoint()}
                className="hover:bg-panel2 flex w-full flex-col gap-0.5 rounded-lg px-2 py-2 text-left transition-colors"
              >
                <span className="text-body font-medium [overflow-wrap:anywhere]">{a.name}</span>
                <span className="text-muted flex items-center gap-1.5 text-caption">
                  <i
                    aria-hidden="true"
                    className="size-2 rounded-full"
                    style={{ background: ARTIFACT_COLOR[a.type] }}
                  />
                  {ARTIFACT_LABEL[a.type]}
                  {a.tickets.length > 0 && (
                    <span className="font-mono">{a.tickets.map(({ key }) => key).join(', ')}</span>
                  )}
                  <time dateTime={a.created} className="ml-auto">
                    {ago(a.created)}
                  </time>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {found.length > MOST && (
          <p className="text-muted py-3 text-caption">
            The newest {MOST} of {found.length}.{' '}
            <Link to="/artifacts" className="underline underline-offset-2">
              See them all in Artifacts
            </Link>
          </p>
        )}
      </div>
    </Receipt>
  );
}
