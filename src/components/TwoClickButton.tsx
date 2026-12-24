import { useState, type ReactNode } from 'react';

/** Takes something away on the second click; the first only asks. Leaving the button starts over. */
export function TwoClickButton({
  verb,
  what,
  busy,
  onConfirm,
}: {
  verb: string;
  /** What it takes away, for who does not see what the button is next to. */
  what: string;
  busy: boolean;
  onConfirm: () => void;
}): ReactNode {
  const [armed, setArmed]: [boolean, (on: boolean) => void] = useState<boolean>(false);
  const press = (): void => (armed ? onConfirm() : setArmed(true));

  return (
    <button
      type="button"
      className="btn btn-sm btn-danger"
      data-armed={armed}
      disabled={busy}
      aria-label={armed ? `Click again to ${verb.toLowerCase()} ${what}` : `${verb} ${what}`}
      onClick={press}
      onBlur={() => setArmed(false)}
    >
      {armed ? `${verb}?` : verb}
    </button>
  );
}
