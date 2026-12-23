import { useState, type FormEvent } from 'react';
import { useCreateToken } from '../api/queries';
import {
  TOKEN_DAYS,
  type CreatedToken,
  type Me,
  type TokenAccess,
  type TokenDays,
} from '../api/types';
import { DAY_MS, day } from '../lib/format';
import { nudge } from '../lib/nudge';
import { ACCESS_DOES, ACCESS_NAME, accessFor } from '../lib/tokens';
import { Dialog } from './Dialog';
import { Field, useProblems, type Problems } from './Field';
import { RadioCards } from './RadioCards';

const MAX_TOKEN_NAME: number = 100;

/** A token's name, how long it works and what it may do. The page shows the token itself. */
export function NewTokenDialog({
  me,
  onCreated,
  onClose,
}: {
  me: Me;
  onCreated: (created: CreatedToken) => void;
  onClose: () => void;
}) {
  const create = useCreateToken();
  const { problems, setProblems, onInput } = useProblems();
  const choices: TokenAccess[] = accessFor(me);
  const [name, setName] = useState('');
  const [days, setDays] = useState<TokenDays>(90);
  const [access, setAccess] = useState<TokenAccess>(choices.includes('write') ? 'write' : 'read');
  const [opened] = useState(() => Date.now());
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (create.isPending) return;
    if (!name.trim()) {
      const missing: Problems = { token_name: 'Give it a name, such as the computer it is for.' };
      setProblems(missing);
      nudge(e.currentTarget, missing);
      return;
    }

    create.mutate({ name: name.trim(), access, expires_in_days: days }, { onSuccess: onCreated });
  };

  return (
    <Dialog
      title="New token"
      onClose={onClose}
      busy={create.isPending}
      className="w-[min(520px,94vw)]"
    >
      <form onSubmit={submit} onInput={onInput} noValidate className="flex min-h-0 flex-col">
        <div className="grid gap-5 overflow-y-auto p-4">
          <Field name="token_name" label="Name" problems={problems}>
            {(props) => (
              <input
                {...props}
                data-autofocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Claude Code on my laptop"
                maxLength={MAX_TOKEN_NAME}
                autoComplete="off"
                className="field h-9 w-full py-0"
              />
            )}
          </Field>
          <div className="flex flex-wrap items-end gap-3">
            <Field name="token_days" label="Expiration" problems={problems}>
              {(props) => (
                <select
                  {...props}
                  value={days}
                  onChange={(e) =>
                    setDays(TOKEN_DAYS.find((d) => d === Number(e.target.value)) ?? days)
                  }
                  className="field h-9 py-0"
                >
                  {TOKEN_DAYS.map((d) => (
                    <option key={d} value={d}>
                      {d} days
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <p className="text-muted py-2 text-caption">
              Works until {day(opened + days * DAY_MS)}
            </p>
          </div>
          <div>
            <RadioCards
              legend="What can it do?"
              field={{ name: 'access' }}
              cards={choices.map((choice) => ({
                value: choice,
                name: ACCESS_NAME[choice],
                does: ACCESS_DOES[choice],
              }))}
              value={access}
              onPick={setAccess}
            />
            {choices.length === 1 && (
              <p className="text-muted mt-1.5 text-caption">
                Your role can only read, so its tokens too.
              </p>
            )}
          </div>
        </div>
        <div className="border-line flex items-center gap-2 border-t px-4 py-3">
          <p role="alert" className="text-bad mr-auto text-caption empty:hidden">
            {create.error?.message}
          </p>
          <button
            type="button"
            className="btn ml-auto"
            onClick={onClose}
            disabled={create.isPending}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-pri" aria-disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create token'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
