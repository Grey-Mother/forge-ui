import { useId, useState, type ReactNode } from 'react';

const labelOf = (armed: boolean, verb: string, what: string): string =>
  armed ? `Click again to ${verb.toLowerCase()} ${what}` : `${verb} ${what}`;

function Warning({ id, text }: { id: string; text?: string }): ReactNode {
  return (
    <p id={id} role="alert" className="text-bad text-caption basis-full">
      {text}
    </p>
  );
}

/** Takes something away on the second click; the first only asks. Leaving the button starts over. */
export function TwoClickButton({
  verb,
  what,
  busy,
  warns,
  onConfirm,
}: {
  verb: string;
  /** What it takes away, for who does not see what the button is next to. */
  what: string;
  busy: boolean;
  /** What else the second click does, said once the first one asks. */
  warns?: string;
  onConfirm: () => void;
}): ReactNode {
  const [armed, setArmed]: [boolean, (on: boolean) => void] = useState<boolean>(false);
  const warningId: string = useId();
  const isWarning: boolean = armed && !!warns;
  const press = (): void => (armed ? onConfirm() : setArmed(true));

  return (
    <>
      <button
        type="button"
        className="btn btn-sm btn-danger"
        data-armed={armed}
        disabled={busy}
        aria-label={labelOf(armed, verb, what)}
        aria-describedby={isWarning ? warningId : undefined}
        onClick={press}
        onBlur={() => setArmed(false)}
      >
        {armed ? `${verb}?` : verb}
      </button>
      {isWarning && <Warning id={warningId} text={warns} />}
    </>
  );
}
