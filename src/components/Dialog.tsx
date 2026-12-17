import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cx } from '../lib/format';
import { Icon } from './ui';

function TitleBar({
  id,
  title,
  asks,
  header,
  busy,
  onClose,
}: {
  id: string;
  title: string;
  asks: boolean;
  header?: ReactNode;
  busy: boolean;
  onClose?: () => void;
}) {
  return (
    <div className="border-line flex min-h-12 items-center gap-3 border-b py-2 pr-2 pl-4">
      <h2
        id={id}
        className={
          asks ? 'text-title min-w-0 py-1 font-semibold [overflow-wrap:anywhere]' : 'label truncate'
        }
      >
        {title}
      </h2>
      <div className="ml-auto flex items-center gap-2">
        {header}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="text-soft hover:text-ink hover:bg-panel2 grid size-8 place-items-center rounded-lg"
          >
            <Icon name="close" />
          </button>
        )}
      </div>
    </div>
  );
}

/** A modal on the native <dialog>: focus trap, Escape and the backdrop come from the platform. */
export function Dialog({
  title,
  asks = false,
  onClose,
  className,
  header,
  busy = false,
  children,
}: {
  title: string;
  /** Whether the title is what the dialog has to say, and not a name for what is in it. */
  asks?: boolean;
  /** Left out for a dialog that only goes away when what it waits for has happened. */
  onClose?: () => void;
  className?: string;
  /** Extra controls in the title bar. */
  header?: ReactNode;
  /** While true the dialog cannot be closed: a request is in flight and its answer shows here. */
  busy?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    opener.current ??= document.activeElement;
    if (dialog && !dialog.open) {
      dialog.showModal();
      // NOTE: React drops the autofocus attribute, and without one the Close button gets the focus.
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }

    return () => {
      const back: Element | null = opener.current;
      if (back instanceof HTMLElement && back.isConnected) back.focus();
    };
  }, []);

  // NOTE: a browser closes a dialog on a second Escape whatever `cancel` says, so a busy one reopens.
  const held: boolean = busy || !onClose;
  const close = () => {
    if (held) ref.current?.showModal();
    else onClose?.();
  };

  return (
    // The click handler only closes on the backdrop; keyboard users have Escape and the Close button.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={close}
      onCancel={(e) => held && e.preventDefault()}
      onClick={(e) => e.target === e.currentTarget && !held && onClose?.()}
      className={cx('w-[min(680px,94vw)]', className)}
    >
      <div className="flex max-h-[calc(100dvh-32px)] flex-col">
        <TitleBar
          id={titleId}
          title={title}
          asks={asks}
          header={header}
          busy={busy}
          onClose={onClose}
        />
        {children}
      </div>
    </dialog>
  );
}
