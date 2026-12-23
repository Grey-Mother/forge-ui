import { useEffect, useState } from 'react';
import { cx } from '../lib/format';
import { Icon } from './ui';

/** How long "Copied" stays on the button. */
const SAID_MS: number = 2_000;
const COPIED: string = 'Copied';

/** Copies `text`, and says so on the button itself; next to it when the browser refuses. */
export function CopyButton({
  text,
  label = 'Copy',
  failed = 'Could not copy. Select the text and copy it.',
  className,
  ...button
}: {
  text: string;
  label?: string;
  failed?: string;
  className?: string;
  'aria-label'?: string;
  'data-autofocus'?: boolean;
}) {
  const [said, setSaid] = useState('');
  useEffect(() => {
    // NOTE: that it failed, and what to do about it, stays to be read.
    if (said !== COPIED) return;
    const timer = setTimeout(() => setSaid(''), SAID_MS);
    return () => clearTimeout(timer);
  }, [said]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setSaid(COPIED);
    } catch {
      setSaid(failed);
    }
  };

  const copied: boolean = said === COPIED;
  return (
    <>
      <button
        type="button"
        {...button}
        aria-label={copied ? undefined : button['aria-label']}
        className={cx('btn', className)}
        onClick={() => void copy()}
      >
        {copied && <Icon name="check" />}
        {copied ? COPIED : label}
      </button>
      <span
        role="status"
        className={
          copied || !said ? 'sr-only' : 'text-bad order-last w-full text-center text-caption'
        }
      >
        {said}
      </span>
    </>
  );
}
