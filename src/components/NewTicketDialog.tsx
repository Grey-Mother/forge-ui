import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useCreateTicket } from '../api/queries';
import type { CreateTicket, Priority, RiskLevel, Ticket, TicketType } from '../api/types';
import { PRIORITIES, RISK_LEVELS, TICKET_TYPES } from '../api/types';
import { nudge } from '../lib/nudge';
import { getPref, setPref, toUserId, usePref } from '../lib/prefs';
import { toast } from '../lib/toast';
import { Field, invalidIf, isInvalid, useProblems, type Invalid, type Problems } from './Field';
import { Dialog } from './Dialog';

/** The longest risk reason forge's contract takes. One of only spaces counts as none. */
const REASON_MAX: number = 500;
const isTooLong = (reason?: string): boolean => (reason?.trim().length ?? 0) > REASON_MAX;
const isTicketType = (value?: string): value is TicketType => TICKET_TYPES.some((t) => t === value);
const isPriority = (value?: string): value is Priority => PRIORITIES.some((p) => p === value);
const isRiskLevel = (value?: string): value is RiskLevel => RISK_LEVELS.some((r) => r === value);
const TITLE_MAX: number = 300;
const TAG_MAX: number = 100;
const isRepository = (name: string): boolean => /^[\w.-]+\/[\w.-]+$/.test(name);
const isTagTooLong = (tag: string): boolean => tag.length > TAG_MAX;

const lines = (s: string) =>
  s
    .split(/[\n,]/)
    .map((l) => l.trim())
    .filter(Boolean);

/** Done criteria, one per line, without the bullets a person may type. */
const criteria = (s: string): string[] =>
  s
    .split('\n')
    .map((l) => l.replace(/^\s*[-*]\s+/, '').trim())
    .filter(Boolean);

interface TicketText {
  title: string;
  description: string;
  repositories: string[];
  dod: string[];
  tags: string[];
}

function textOf(form: Record<string, string>): TicketText {
  const text: TicketText = {
    title: form.title?.trim() ?? '',
    description: form.description?.trim() ?? '',
    repositories: lines(form.repositories ?? ''),
    dod: criteria(form.dod ?? ''),
    tags: lines(form.tags ?? ''),
  };

  return text;
}

/** What is wrong with the title and the description. */
const wordsProblems = ({ title, description }: TicketText): Problems => ({
  ...(!title && { title: 'Give the ticket a title.' }),
  ...(title.length > TITLE_MAX && {
    title: `The title can be at most ${TITLE_MAX} characters.`,
  }),
  ...(!description && { description: 'Describe what to build.' }),
});

/** What is wrong with the repositories, the done criteria and the tags. */
function listsProblems({ repositories, dod, tags }: TicketText): Problems {
  const bad: string | undefined = repositories.find((r) => !isRepository(r));
  const problems: Problems = {
    ...(!repositories.length && { repositories: 'Name at least one repository, as owner/name.' }),
    ...(bad && { repositories: `"${bad}" is not a repository name. Write it as owner/name.` }),
    ...(!dod.length && { dod: 'Add at least one done criterion.' }),
    ...(tags.some(isTagTooLong) && { tags: `A tag can be at most ${TAG_MAX} characters.` }),
  };

  return problems;
}

type Choices = Pick<CreateTicket, 'type' | 'priority' | 'risk' | 'status'>;

/** The form's choices that hold one of forge's values; an empty one is left to forge. */
function choicesOf(form: Record<string, string>): Choices {
  const reason: string | undefined = form.reason?.trim();
  const choices: Choices = {
    ...(isTicketType(form.type) && { type: form.type }),
    ...(isPriority(form.priority) && { priority: form.priority }),
    ...(isRiskLevel(form.risk) && { risk: { level: form.risk, ...(reason && { reason }) } }),
    ...(isStatus(form.status) && { status: form.status }),
  };

  return choices;
}

/** The form's text as the body of POST /v1/tickets, or what is wrong with it. */
export function toCreateTicket(form: Record<string, string>): CreateTicket | Invalid {
  const text: TicketText = textOf(form);
  const invalid: Invalid | undefined = invalidIf({
    ...wordsProblems(text),
    ...listsProblems(text),
    ...(isTooLong(form.reason) && {
      reason: `The risk reason can be at most ${REASON_MAX} characters.`,
    }),
  });

  if (invalid) return invalid;
  const { title, description, repositories, dod, tags } = text;
  const ticket: CreateTicket = {
    title,
    description,
    origin: 'ui',
    repositories,
    dod,
    ...(tags.length && { tags }),
    ...choicesOf(form),
  };

  return ticket;
}

const isStatus = (value?: string): value is NonNullable<CreateTicket['status']> =>
  value === 'ready' || value === 'in_progress';

const BACKLOG: NonNullable<CreateTicket['status']> = 'ready';

// NOTE: the button that submitted carries the status; without one the ticket is saved, never started.
function statusOf(event: Event): string {
  const submitter: unknown = 'submitter' in event ? event.submitter : null;
  const status: string = submitter instanceof HTMLButtonElement ? submitter.value : BACKLOG;

  return status;
}

const isBacklog = (t: Pick<Ticket, 'status'>): boolean => t.status === BACKLOG;

type Defaults = Record<string, string> | undefined;

/** The ticket's text: title, description, repositories, tags and done criteria. */
function TextFields({ defaults, problems }: { defaults: Defaults; problems: Problems }) {
  return (
    <>
      <Field name="title" label="Title" problems={problems}>
        {(props) => (
          <input
            {...props}
            defaultValue={defaults?.title}
            maxLength={TITLE_MAX}
            required
            autoFocus
            autoComplete="off"
            className="field w-full"
          />
        )}
      </Field>
      <Field name="description" label="Description (Markdown)" problems={problems}>
        {(props) => (
          <textarea
            {...props}
            rows={5}
            required
            defaultValue={defaults?.description}
            className="field w-full resize-y"
          />
        )}
      </Field>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field name="repositories" label="Repositories, one per line" problems={problems}>
          {(props) => (
            <textarea
              {...props}
              defaultValue={defaults?.repositories}
              rows={2}
              required
              placeholder="owner/name"
              spellCheck={false}
              className="field text-body w-full resize-y font-mono"
            />
          )}
        </Field>
        <Field name="tags" label="Tags, comma separated" problems={problems}>
          {(props) => (
            <textarea
              {...props}
              defaultValue={defaults?.tags}
              rows={2}
              spellCheck={false}
              className="field text-body w-full resize-y font-mono"
            />
          )}
        </Field>
      </div>
      <Field name="dod" label="Done when, one criterion per line" problems={problems}>
        {(props) => (
          <textarea
            {...props}
            rows={3}
            required
            defaultValue={defaults?.dod}
            className="field w-full resize-y"
          />
        )}
      </Field>
    </>
  );
}

/** The ticket's choices: type, priority, and risk with its reason. */
function ChoiceFields({ defaults, problems }: { defaults: Defaults; problems: Problems }) {
  return (
    <>
      <div className="grid gap-3.5 sm:grid-cols-3">
        <Field name="type" label="Type" problems={problems}>
          {(props) => (
            <select {...props} defaultValue={defaults?.type ?? ''} className="field w-full">
              {!defaults && <option value="">triage (default)</option>}
              {TICKET_TYPES.filter((t) => defaults || t !== 'triage').map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          )}
        </Field>
        <Field name="priority" label="Priority" problems={problems}>
          {(props) => (
            <select {...props} defaultValue={defaults?.priority ?? ''} className="field w-full">
              {!defaults?.priority && <option value="">not set</option>}
              {PRIORITIES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          )}
        </Field>
        <Field name="risk" label="Risk" problems={problems}>
          {(props) => (
            <select {...props} defaultValue={defaults?.risk ?? ''} className="field w-full">
              {!defaults?.risk && <option value="">not set</option>}
              {RISK_LEVELS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <Field
        name="reason"
        label={
          defaults ? 'Why this risk level (needed to lower it)' : 'Why this risk level (optional)'
        }
        problems={problems}
      >
        {(props) => (
          <input {...props} maxLength={REASON_MAX} autoComplete="off" className="field w-full" />
        )}
      </Field>
    </>
  );
}

/**
 * The fields of a ticket form. Without `defaults` it is a new ticket; with them, an edit, where
 * forge can change a type, a priority or a risk but not take one away. Each field's problem shows
 * under it.
 */
export function TicketFields({
  defaults,
  problems,
}: {
  defaults?: Record<string, string>;
  problems: Problems;
}) {
  return (
    <>
      <TextFields defaults={defaults} problems={problems} />
      <ChoiceFields defaults={defaults} problems={problems} />
    </>
  );
}

const isText = (value: FormDataEntryValue): value is string => typeof value === 'string';
const isTextEntry = (entry: [string, FormDataEntryValue]): entry is [string, string] =>
  isText(entry[1]);

/** A form's text fields by name; FormData can also hold files, which these forms never have. */
export function textFieldsOf(form: HTMLFormElement): Record<string, string> {
  const entries: [string, string][] = [...new FormData(form)].filter(isTextEntry);
  const fields: Record<string, string> = Object.fromEntries(entries);

  return fields;
}

/** What to say once forge has the ticket: saved to the backlog, or started. */
function createdText(ticket: Ticket): string {
  const said: string = isBacklog(ticket)
    ? `${ticket.key} saved to the backlog.`
    : `${ticket.key} started. It is at ${ticket.station}.`;

  return said;
}

/** Creating a ticket: what is wrong with each field, or forge's refusal as the form's problem. */
function useCreateSubmit(onClose: () => void) {
  const create = useCreateTicket();
  const navigate = useNavigate();
  const { problems, setProblems, onInput } = useProblems();

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fields: Record<string, string> = textFieldsOf(e.currentTarget);
    const form: Record<string, string> = { ...fields, status: statusOf(e.nativeEvent) };
    const body: CreateTicket | Invalid = toCreateTicket(form);
    const me: string = getPref('me') || toUserId(fields.me ?? '');
    if (isInvalid(body) || !me) {
      const wrong: Problems = {
        ...(!me && { me: 'Say who you are, so forge knows whose ticket it is.' }),
        ...(isInvalid(body) && body.problems),
      };
      setProblems(wrong);
      nudge(e.currentTarget, wrong);
      return;
    }

    setPref('me', me);
    setProblems({});
    create.mutate(body, {
      onSuccess: (ticket) => {
        const said: string = createdText(ticket);
        toast(said);
        onClose();
        void navigate(`/tickets/${ticket.id}`);
      },
      onError: (refusal: Error) => setProblems({ form: refusal.message }),
    });
  };

  return { problems, onInput, submit, pending: create.isPending };
}

function NewTicketButtons({
  error,
  pending,
  onClose,
}: {
  error?: string;
  pending: boolean;
  onClose: () => void;
}) {
  return (
    <div className="border-line flex items-center gap-2 border-t px-4 py-3">
      <p role="alert" className="text-bad text-body mr-auto">
        {error}
      </p>
      <button type="button" className="btn" onClick={onClose}>
        Cancel
      </button>
      <button type="submit" name="status" value="ready" className="btn" disabled={pending}>
        Save to backlog
      </button>
      <button
        type="submit"
        name="status"
        value="in_progress"
        className="btn btn-pri"
        disabled={pending}
      >
        {pending ? 'Submitting…' : 'Start now'}
      </button>
    </div>
  );
}

export function NewTicketDialog({ onClose }: { onClose: () => void }) {
  const { problems, onInput, submit, pending } = useCreateSubmit(onClose);
  const me = usePref('me');
  return (
    <Dialog title="New ticket" onClose={onClose}>
      <form onSubmit={submit} onInput={onInput} noValidate className="flex min-h-0 flex-col">
        <div className="grid gap-3.5 overflow-y-auto p-4">
          <p className="border-human/40 bg-human/8 rounded-lg border px-3 py-2 text-body">
            Start now starts the real pipeline: forge requests a plan run at once (a build run for
            R0), and agents work on the repositories you name. Save to backlog keeps the ticket at
            intake until someone moves it to Plan.
          </p>
          {!me && (
            <Field name="me" label="Your name, kept in this browser" problems={problems}>
              {(props) => (
                <input
                  {...props}
                  required
                  maxLength={100}
                  autoComplete="username"
                  spellCheck={false}
                  className="field w-full"
                />
              )}
            </Field>
          )}
          <TicketFields problems={problems} />
        </div>
        <NewTicketButtons error={problems.form} pending={pending} onClose={onClose} />
      </form>
    </Dialog>
  );
}
