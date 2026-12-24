import { useSaveMyAiCredential, useRemoveAiCredential, useMyAiCredentials } from '../api/queries';
import { useEffect, useState, useRef, type FormEvent, type ReactNode } from 'react';
import type { AiCredential, AiProvider, AiProblem } from '../api/types';
import { useProblems, Field, type Problems } from './Field';
import { isInvalidRequest, isConflict } from '../api';
import { dateTime, ago, day } from '../lib/format';
import { TwoClickButton } from './TwoClickButton';
import type { RefObject } from 'react';
import { nudge } from '../lib/nudge';
import { toast } from '../lib/toast';

const PROVIDER: AiProvider = 'claude';
const MISSING: string = 'Paste the token first.';
const REFUSED: string = 'This is not a Claude token. Paste what claude setup-token printed.';

const PROBLEM_SAYS: Record<AiProblem, string> = {
  refused: 'Claude refused this token',
  limit: 'Your plan reached its limit',
};

const isClaude = ({ provider }: AiCredential): boolean => provider === PROVIDER;

type FieldRef = RefObject<HTMLInputElement | null>;

interface Refusal extends Pick<ReturnType<typeof useProblems>, 'problems' | 'onInput'> {
  refuse: (form: HTMLFormElement, message: string) => void;
}

interface TokenSaving extends Omit<Refusal, 'refuse'> {
  isSaving: boolean;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
}

/** Why the token was not taken, shown under its field. */
function useRefusal(): Refusal {
  const { problems, setProblems, onInput }: ReturnType<typeof useProblems> = useProblems();
  const refuse = (form: HTMLFormElement, message: string): void => {
    const refused: Problems = { claude_token: message };
    setProblems(refused);
    nudge(form, refused);
  };

  return { problems, onInput, refuse };
}

/** Sends the token in `field` to forge, and says under the field why forge did not take it. */
function useSaveToken(field: FieldRef, onSaved: () => void): TokenSaving {
  const save: ReturnType<typeof useSaveMyAiCredential> = useSaveMyAiCredential();
  const { problems, onInput, refuse }: Refusal = useRefusal();
  const onSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const form: HTMLFormElement = e.currentTarget;
    const token: string = field.current?.value.trim() ?? '';
    if (save.isPending) return;
    if (!token) {
      refuse(form, MISSING);
      return;
    }

    save.mutate(
      { provider: PROVIDER, token },
      {
        onSuccess: () => {
          form.reset();
          toast('Your Claude plan is saved.');
          onSaved();
        },
        onError: (error) => {
          const why: string = isInvalidRequest(error) ? REFUSED : error.message;
          refuse(form, why);
        },
        // NOTE: the mutation's variables have the token.
        onSettled: save.reset,
      },
    );
  };

  return { problems, isSaving: save.isPending, onInput, onSubmit };
}

// NOTE: not a controlled input, so the token is in no state and goes with the field.
function TokenField({ field, problems }: { field: FieldRef; problems: Problems }): ReactNode {
  return (
    <div data-secret>
      <Field name="claude_token" label="Claude token" problems={problems}>
        {(props) => (
          <input
            {...props}
            ref={field}
            type="password"
            autoComplete="off"
            className="field h-9 w-full py-0"
          />
        )}
      </Field>
    </div>
  );
}

function TokenForm({
  onSaved,
  onCancel,
}: {
  onSaved: () => void;
  onCancel?: () => void;
}): ReactNode {
  const field: FieldRef = useRef<HTMLInputElement>(null);
  const { problems, isSaving, onInput, onSubmit }: TokenSaving = useSaveToken(field, onSaved);
  const isReplacing: boolean = !!onCancel;
  useEffect(() => {
    if (isReplacing) field.current?.focus();
  }, [isReplacing]);

  return (
    <form onSubmit={onSubmit} onInput={onInput} noValidate className="grid gap-3">
      <p className="text-muted text-body">
        Run <code>claude setup-token</code> in a terminal, and paste the token it prints.
      </p>
      <TokenField field={field} problems={problems} />
      <div className="flex justify-end gap-2">
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel} disabled={isSaving}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-pri" aria-disabled={isSaving}>
          {isSaving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}

function Problem({ problem, at }: { problem: AiProblem; at?: string }): ReactNode {
  return (
    <p className="text-bad text-body">
      {PROBLEM_SAYS[problem]}
      {at && (
        <>
          {' '}
          <time dateTime={at} title={dateTime(at)}>
            {ago(at)}
          </time>
        </>
      )}
    </p>
  );
}

function Since({ created }: { created: string }): ReactNode {
  return (
    <div className="min-w-0 flex-1">
      <p className="text-body font-semibold">Claude</p>
      <p className="text-muted text-caption">
        since{' '}
        <time dateTime={created} title={dateTime(created)}>
          {day(created)}
        </time>
      </p>
    </div>
  );
}

function RemovePlan({
  provider,
  onRemoved,
}: {
  provider: AiProvider;
  onRemoved: () => void;
}): ReactNode {
  const remove: ReturnType<typeof useRemoveAiCredential> = useRemoveAiCredential();
  const confirm = (): void =>
    remove.mutate(
      { provider },
      {
        onSuccess: () => {
          toast('Your Claude plan was removed.');
          onRemoved();
        },
        onError: (error) => toast(error.message),
      },
    );

  return (
    <TwoClickButton
      verb="Remove"
      what="your Claude plan"
      busy={remove.isPending}
      onConfirm={confirm}
    />
  );
}

function SavedPlan({ plan, onChanged }: { plan: AiCredential; onChanged: () => void }): ReactNode {
  const { provider, problem, last_failed, created }: AiCredential = plan;
  const [replacing, setReplacing]: [boolean, (on: boolean) => void] = useState<boolean>(false);
  const closeForm = (): void => {
    setReplacing(false);
    onChanged();
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Since created={created} />
        {!replacing && (
          <button type="button" className="btn btn-sm" onClick={() => setReplacing(true)}>
            Replace
          </button>
        )}
        <RemovePlan provider={provider} onRemoved={onChanged} />
      </div>
      {problem && <Problem problem={problem} at={last_failed} />}
      {replacing && <TokenForm onSaved={closeForm} onCancel={closeForm} />}
    </>
  );
}

function Plan({ onChanged }: { onChanged: () => void }): ReactNode {
  const {
    data: plans,
    error,
    isPending,
  }: ReturnType<typeof useMyAiCredentials> = useMyAiCredentials();

  const plan: AiCredential | undefined = plans?.find(isClaude);
  if (isConflict(error))
    return <p className="text-muted text-body">Forge takes no AI plans here.</p>;

  if (isPending) return <p className="text-muted text-body">Loading your AI plans…</p>;
  if (!plans)
    return (
      <p role="alert" className="text-bad text-body">
        Your AI plans could not be loaded. {error.message}
      </p>
    );

  if (!plan) return <TokenForm onSaved={onChanged} />;

  return <SavedPlan plan={plan} onChanged={onChanged} />;
}

/** The person's own AI plans, which pay for the runs of the tickets they create. */
export function AiPlans(): ReactNode {
  const box: RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null);
  // NOTE: the button or field that had the focus goes with the change.
  const focusBox = (): void => box.current?.focus();

  return (
    <div
      ref={box}
      tabIndex={-1}
      className="panel grid min-w-0 content-start gap-3 p-5 outline-none"
    >
      <Plan onChanged={focusBox} />
    </div>
  );
}
