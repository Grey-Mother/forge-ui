import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useCreateTicket } from '../api/queries';
import type { CreateTicket, Priority, RiskLevel, Ticket, TicketType } from '../api/types';
import { PRIORITIES, RISK_LEVELS, TICKET_TYPES } from '../api/types';
import { toast } from '../lib/toast';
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

/** What is wrong with the title or the description, or nothing. */
function wordsProblem({ title, description }: TicketText): string | undefined {
  if (!title) return 'Give the ticket a title.';
  if (title.length > TITLE_MAX) return `The title can be at most ${TITLE_MAX} characters.`;
  if (!description) return 'Describe what to build.';
  return undefined;
}

/** What is wrong with the repositories, the done criteria or the tags, or nothing. */
function listsProblem({ repositories, dod, tags }: TicketText): string | undefined {
  if (!repositories.length) return 'Name at least one repository, as owner/name.';
  const bad: string | undefined = repositories.find((r) => !isRepository(r));
  if (bad) return `"${bad}" is not a repository name. Write it as owner/name.`;
  if (!dod.length) return 'Add at least one done criterion.';
  if (tags.some(isTagTooLong)) return `A tag can be at most ${TAG_MAX} characters.`;
  return undefined;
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
export function toCreateTicket(form: Record<string, string>): CreateTicket | string {
  const text: TicketText = textOf(form);
  const tooLong: string | undefined = isTooLong(form.reason)
    ? `The risk reason can be at most ${REASON_MAX} characters.`
    : undefined;

  const problem: string | undefined = wordsProblem(text) ?? listsProblem(text) ?? tooLong;
  if (problem) return problem;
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
const LABEL = 'label mb-1 block';
const NOT_SET: string = 'not set';
const NEW_TYPE: string = 'triage (default)';

type Defaults = Record<string, string> | undefined;

const isTriage = (type: TicketType): boolean => type === 'triage';
const blankFor = (value?: string): string | undefined => (value ? undefined : NOT_SET);

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label>
      <span className={LABEL}>{label}</span>
      {children}
    </label>
  );
}

/** The ticket's title and description. */
function AboutFields({ defaults }: { defaults: Defaults }) {
  return (
    <>
      <Field label="Title">
        <input
          name="title"
          defaultValue={defaults?.title}
          maxLength={TITLE_MAX}
          autoFocus
          autoComplete="off"
          className="field w-full"
        />
      </Field>
      <Field label="Description (Markdown)">
        <textarea
          name="description"
          rows={5}
          defaultValue={defaults?.description}
          className="field w-full resize-y"
        />
      </Field>
    </>
  );
}

/** The ticket's repositories and tags. */
function ListFields({ defaults }: { defaults: Defaults }) {
  return (
    <div className="grid gap-3.5 sm:grid-cols-2">
      <Field label="Repositories, one per line">
        <textarea
          name="repositories"
          defaultValue={defaults?.repositories}
          rows={2}
          placeholder="owner/name"
          spellCheck={false}
          className="field w-full resize-y font-mono text-[13px]"
        />
      </Field>
      <Field label="Tags, comma separated">
        <textarea
          name="tags"
          defaultValue={defaults?.tags}
          rows={2}
          spellCheck={false}
          className="field w-full resize-y font-mono text-[13px]"
        />
      </Field>
    </div>
  );
}

/** A select of `options`, with an empty first option labelled `blank` when there is one. */
function Choice({
  name,
  label,
  options,
  value = '',
  blank,
}: {
  name: string;
  label: string;
  options: readonly string[];
  value?: string;
  blank?: string;
}) {
  return (
    <Field label={label}>
      <select name={name} defaultValue={value} className="field w-full">
        {blank && <option value="">{blank}</option>}
        {options.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </Field>
  );
}

/** A new ticket leaves its type to forge, which makes it triage; an edit picks one of all four. */
function TypeChoice({ defaults }: { defaults: Defaults }) {
  const options: readonly TicketType[] = defaults
    ? TICKET_TYPES
    : TICKET_TYPES.filter((t) => !isTriage(t));

  const blank: string | undefined = defaults ? undefined : NEW_TYPE;

  return <Choice name="type" label="Type" options={options} value={defaults?.type} blank={blank} />;
}

function ReasonField({ editing }: { editing: boolean }) {
  const label: string = editing
    ? 'Why this risk level (needed to lower it)'
    : 'Why this risk level (optional)';

  return (
    <Field label={label}>
      <input name="reason" maxLength={REASON_MAX} autoComplete="off" className="field w-full" />
    </Field>
  );
}

/** The ticket's choices: type, priority, and risk with its reason. */
function ChoiceFields({ defaults }: { defaults: Defaults }) {
  const priority: string | undefined = defaults?.priority;
  const risk: string | undefined = defaults?.risk;
  return (
    <>
      <div className="grid gap-3.5 sm:grid-cols-3">
        <TypeChoice defaults={defaults} />
        <Choice
          name="priority"
          label="Priority"
          options={PRIORITIES}
          value={priority}
          blank={blankFor(priority)}
        />
        <Choice
          name="risk"
          label="Risk"
          options={RISK_LEVELS}
          value={risk}
          blank={blankFor(risk)}
        />
      </div>
      <ReasonField editing={!!defaults} />
    </>
  );
}

/** The ticket's text: title, description, repositories, tags and done criteria. */
function TextFields({ defaults }: { defaults: Defaults }) {
  return (
    <>
      <AboutFields defaults={defaults} />
      <ListFields defaults={defaults} />
      <Field label="Done when, one criterion per line">
        <textarea
          name="dod"
          rows={3}
          defaultValue={defaults?.dod}
          className="field w-full resize-y"
        />
      </Field>
    </>
  );
}

/**
 * The fields of a ticket form. Without `defaults` it is a new ticket; with them, an edit, where
 * forge can change a type, a priority or a risk but not take one away.
 */
export function TicketFields({ defaults }: { defaults?: Record<string, string> }) {
  return (
    <>
      <TextFields defaults={defaults} />
      <ChoiceFields defaults={defaults} />
    </>
  );
}

const isText = (value: FormDataEntryValue): value is string => typeof value === 'string';
const isTextEntry = (entry: [string, FormDataEntryValue]): entry is [string, string] =>
  isText(entry[1]);

/** What is wrong with a form, where a body would otherwise be. */
export const isProblem = (body: unknown): body is string => typeof body === 'string';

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

/** Creating a ticket: what is wrong with the form shows as `error`; forge's refusal is a toast. */
function useCreateSubmit(onClose: () => void) {
  const create = useCreateTicket();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fields: Record<string, string> = textFieldsOf(e.currentTarget);
    const form: Record<string, string> = { ...fields, status: statusOf(e.nativeEvent) };
    const body: CreateTicket | string = toCreateTicket(form);
    if (isProblem(body)) {
      setError(body);
      return;
    }

    setError('');
    create.mutate(body, {
      onSuccess: (ticket) => {
        const said: string = createdText(ticket);
        toast(said);
        onClose();
        void navigate(`/tickets/${ticket.id}`);
      },
    });
  };

  return { error, submit, pending: create.isPending };
}

function NewTicketButtons({
  error,
  pending,
  onClose,
}: {
  error: string;
  pending: boolean;
  onClose: () => void;
}) {
  return (
    <div className="border-line flex items-center gap-2 border-t px-4 py-3">
      <p role="alert" className="text-bad mr-auto text-[13px]">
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
  const { error, submit, pending } = useCreateSubmit(onClose);
  return (
    <Dialog title="New ticket" onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
        <div className="grid gap-3.5 overflow-y-auto p-4">
          <p className="border-human/40 bg-human/8 rounded-lg border px-3 py-2 text-[13px]">
            Start now starts the real pipeline: forge requests a plan run at once (a build run for
            R0), and agents work on the repositories you name. Save to backlog keeps the ticket at
            intake until someone moves it to Plan.
          </p>
          <TicketFields />
        </div>
        <NewTicketButtons error={error} pending={pending} onClose={onClose} />
      </form>
    </Dialog>
  );
}
