import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { cx } from '../lib/format';
import { TERMINAL } from '../lib/constants';
import { CopyButton } from './CopyButton';
import { Dialog } from './Dialog';
import { Icon } from './ui';

/** A key with its colon, a text, or a number, true, false or null. The rest is punctuation. */
const TOKEN: RegExp = /("(?:\\.|[^"\\])*"(?:\s*:)?|-?\d[\d.eE+-]*|\b(?:true|false|null)\b)/;

function colourOf(token: string): string {
  if (token.endsWith(':')) return 'text-plan';
  if (token.startsWith('"')) return 'text-ok';

  return 'text-warn';
}

/** Indented JSON in colour. An agent wrote it, so it is only text. */
function Coloured({ text, className }: { text: string; className: string }): ReactNode {
  // NOTE: split keeps what the group matched, at every odd place.
  const parts: string[] = text.split(TOKEN);

  return (
    <pre
      // NOTE: so the keyboard can scroll it.
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      className={cx(
        'overflow-auto font-mono leading-normal [overflow-wrap:anywhere] whitespace-pre-wrap',
        className,
      )}
    >
      {parts.map((part, i) =>
        i % 2 ? (
          <span key={i} className={colourOf(part)}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </pre>
  );
}

/** A value as JSON on the log's black, which opens over the page as the log does. */
export function Json({
  value,
  title,
  onEnlarge,
}: {
  value: unknown;
  title: string;
  /** It was opened over the page. */
  onEnlarge?: () => void;
}): ReactNode {
  const [isBig, setIsBig]: [boolean, Dispatch<SetStateAction<boolean>>] = useState(false);
  const text: string = JSON.stringify(value, null, 2);

  return (
    <div className={cx(TERMINAL, 'relative')}>
      <Coloured text={text} className="max-h-96 py-2.5 pr-12 pl-3 text-micro" />
      <button
        type="button"
        className="tk-icon absolute top-1.5 right-3"
        aria-label="Open the result on the whole page"
        title="Open the result on the whole page"
        onClick={() => {
          setIsBig(true);
          onEnlarge?.();
        }}
      >
        <Icon name="expand" />
      </button>
      {isBig && (
        <Dialog title={title} onClose={() => setIsBig(false)} className={cx(TERMINAL, 'tk-full')}>
          <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
            <div className="flex justify-end">
              <CopyButton text={text} label="Copy JSON" className="btn-sm" />
            </div>
            <Coloured text={text} className="min-h-0 flex-1 text-caption" />
          </div>
        </Dialog>
      )}
    </div>
  );
}
