import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useCan, useCreateTicket, useOrganizations } from '../api/queries';
import type { CreateTicket, Priority, RiskLevel, Ticket, TicketType } from '../api/types';
import type { Organization } from '../api/types';
import { PRIORITIES, RISK_LEVELS, TICKET_TYPES } from '../api/types';
import { nudge } from '../lib/nudge';
import { TAG_MAX, isTagTooLong, tagsIn } from '../lib/ticketDraft';
import { toast } from '../lib/toast';
import { Field, invalidIf, isInvalid, useProblems, type Invalid, type Problems } from './Field';
import { Dialog } from './Dialog';

/** The longest risk reason forge's contract takes. One of only spaces counts as none. */
export const REASON_MAX: number = 500;
const isTooLong = (reason?: string): boolean => (reason?.trim().length ?? 0) > REASON_MAX;
const isTicketType = (value?: string): value is TicketType => TICKET_TYPES.some((t) => t === value);
const isPriority = (value?: string): value is Priority => PRIORITIES.some((p) => p === value);
const isRiskLevel = (value?: string): value is RiskLevel => RISK_LEVELS.some((r) => r === value);
export const TITLE_MAX: number = 300;
/** In forge's own pipeline this level has no gates: it merges with nobody's approval. */
export const isUngated = (level: RiskLevel): boolean => level === 'R0';

/** Done criteria, one per line, without the bullets a person may type. */
const criteria = (s: string): string[] =>
  s
    .split('\n')
    .map((l) => l.replace(/^\s*[-*]\s+/, '').trim())
    .filter(Boolean);

/** A form's text by field; one the form does not have is left out or undefined. */
type FormText = Partial<Record<string, string>>;

interface TicketText {
  title: string;
  description: string;
  dod: string[];
  tags: string[];
}

function textOf(form: FormText): TicketText {
  const text: TicketText = {
    title: form.title?.trim() ?? '',
    description: form.description?.trim() ?? '',
    dod: criteria(form.dod ?? ''),
    tags: tagsIn(form.tags ?? ''),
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

/** What is wrong with the done criteria and the tags. */
function listsProblems({ dod, tags }: TicketText): Problems {
  const problems: Problems = {
    ...(!dod.length && { dod: 'Add at least one done criterion.' }),
    ...(tags.some(isTagTooLong) && { tags: `A tag can be at most ${TAG_MAX} characters.` }),
  };

  return problems;
}

type Choices = Pick<CreateTicket, 'type' | 'priority' | 'risk' | 'status' | 'organization'>;

/** The form's choices that hold one of forge's values; an empty one is left to forge. */
function choicesOf(form: FormText): Choices {
  const reason: string | undefined = form.reason?.trim();
  const choices: Choices = {
    ...(isTicketType(form.type) && { type: form.type }),
    ...(isPriority(form.priority) && { priority: form.priority }),
    ...(isRiskLevel(form.risk) && { risk: { level: form.risk, ...(reason && { reason }) } }),
    ...(isStatus(form.status) && { status: form.status }),
    ...(form.organization && { organization: form.organization }),
  };

  return choices;
}

/**
 * The form has the organization field only when forge works with several. It starts at forge's
 * default and is sent as shown; it is empty, and must be picked, only when forge names no default.
 */
const organizationProblems = (form: FormText): Problems => ({
  ...(form.organization === '' && { organization: 'Choose the organization.' }),
});

/** The form's text as the body of POST /v1/tickets, or what is wrong with it. */
export function toCreateTicket(form: FormText): CreateTicket | Invalid {
  const text: TicketText = textOf(form);
  const invalid: Invalid | undefined = invalidIf({
    ...wordsProblems(text),
    ...listsProblems(text),
    ...organizationProblems(form),
    ...(isTooLong(form.reason) && {
      reason: `The risk reason can be at most ${REASON_MAX} characters.`,
    }),
  });

  if (invalid) return invalid;
  const { title, description, dod, tags } = text;
  const ticket: CreateTicket = {
    title,
    description,
    origin: 'ui',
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

/** The ticket's text: title, description, tags and done criteria. */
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
            data-autofocus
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
      <Field name="tags" label="Tags, comma separated" problems={problems}>
        {(props) => (
          <input
            {...props}
            defaultValue={defaults?.tags}
            spellCheck={false}
            autoComplete="off"
            className="field text-body w-full font-mono"
          />
        )}
      </Field>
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

function reasonNote(isLocked: boolean, editing: boolean): string {
  if (isLocked) return 'approvers only';
  const note: string = editing ? 'needed to lower it' : 'optional';

  return note;
}

/** The ticket's choices: type, priority, and risk with its reason. */
function ChoiceFields({
  defaults,
  problems,
  editing,
}: {
  defaults: Defaults;
  problems: Problems;
  editing: boolean;
}) {
  const canUngate: boolean = useCan('risks:ungate');
  // NOTE: a ticket that has it already can keep it.
  const isLocked = (r: RiskLevel): boolean => isUngated(r) && !canUngate && defaults?.risk !== r;
  const [risk, setRisk] = useState<string>(defaults?.risk ?? '');
  // NOTE: the reason says why nobody has to approve the ticket, so forge takes it only from an approver.
  const isReasonLocked: boolean = isRiskLevel(risk) && isUngated(risk) && !canUngate;
  return (
    <>
      <div className="grid gap-3.5 sm:grid-cols-3">
        <Field name="type" label="Type" problems={problems}>
          {(props) => (
            <select {...props} defaultValue={defaults?.type ?? ''} className="field w-full">
              {!editing && !defaults?.type && <option value="">triage (default)</option>}
              {TICKET_TYPES.filter((t) => editing || t !== 'triage').map((t) => (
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
            <select
              {...props}
              value={risk}
              onChange={(e) => setRisk(e.target.value)}
              className="field w-full"
            >
              {!defaults?.risk && <option value="">not set</option>}
              {RISK_LEVELS.map((r) => (
                <option key={r} value={r} disabled={isLocked(r)}>
                  {isLocked(r) ? `${r} (approvers only)` : r}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <Field
        name="reason"
        label={`Why this risk level (${reasonNote(isReasonLocked, editing)})`}
        problems={problems}
      >
        {(props) => (
          <input
            {...props}
            maxLength={REASON_MAX}
            autoComplete="off"
            disabled={isReasonLocked}
            className="field w-full disabled:cursor-not-allowed disabled:opacity-60"
          />
        )}
      </Field>
    </>
  );
}

/**
 * The fields of a ticket form, filled from `defaults`. When `editing`, forge can change a type, a
 * priority or a risk but not take one away. Each field's problem shows under it.
 */
export function TicketFields({
  defaults,
  problems,
  editing = !!defaults,
}: {
  defaults?: Record<string, string>;
  problems: Problems;
  editing?: boolean;
}) {
  return (
    <>
      <TextFields defaults={defaults} problems={problems} />
      <ChoiceFields defaults={defaults} problems={problems} editing={editing} />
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
export function createdText(ticket: Ticket): string {
  const said: string = isBacklog(ticket)
    ? `${ticket.key} saved to the backlog.`
    : `${ticket.key} started. It is at ${ticket.station}.`;

  return said;
}

/** Whether no organization is picked yet, so the form must ask for one. */
export const isUnpicked = (organization?: string): boolean => organization === '';

/** An organization as its pickers show it, marked when it is forge's default. */
export function organizationLabel({ name, default: isDefault }: Organization): string {
  const label: string = isDefault ? `${name} (default)` : name;

  return label;
}

/** Which organization the ticket is for, shown only when forge works with several. */
function OrganizationField({
  organizations,
  start,
  problems,
}: {
  organizations: Organization[];
  start?: string;
  problems: Problems;
}) {
  return (
    <Field
      name="organization"
      label="GitHub organization (cannot be changed later)"
      problems={problems}
    >
      {(props) => (
        <select {...props} defaultValue={start} required className="field w-full">
          {isUnpicked(start) && <option value="">choose…</option>}
          {organizations.map((organization) => (
            <option key={organization.login} value={organization.login}>
              {organizationLabel(organization)}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/**
 * Why a ticket cannot be sent yet for what forge said of its organizations, or undefined. A
 * ticket sent without one lands in forge's default organization for good, so nothing is sent
 * until the form knows whether there is a choice to make.
 */
function organizationsProblem({
  isPending,
  error,
}: Pick<ReturnType<typeof useOrganizations>, 'isPending' | 'error'>): string | undefined {
  if (isPending) return 'Forge has not said yet which organizations it works with. Try again.';
  if (error) return `Forge did not say which organizations it works with: ${error.message}`;

  return undefined;
}

interface OrganizationChoice {
  /** The organizations to pick from; empty when there is no choice to make. */
  offered: Organization[];
  /** The one the ticket is for: forge's default unless one is picked, '' without either. */
  organization?: string;
  /** Why nothing can be sent yet. */
  unknown?: string;
  /** Asks forge again after it failed to say, so the next try can go through. */
  askAgain: () => void;
}

/** The organization of a new ticket: the one `picked`, or else forge's default, while forge has it. */
export function useOrganizationChoice(picked: string = ''): OrganizationChoice {
  const { data: choices = [], isPending, error, refetch } = useOrganizations();
  const fallback: string = choices.find((o) => o.default)?.login ?? '';
  const wanted: string = picked || fallback;
  const known: string = choices.some(({ login }) => login === wanted) ? wanted : '';
  // NOTE: one organization is no choice: forge gives the ticket its only one.
  const isChoice: boolean = choices.length > 1;

  return {
    offered: isChoice ? choices : [],
    organization: isChoice ? known : undefined,
    // NOTE: with a picker up the person chooses, even when reading the list again has failed since.
    unknown: isChoice ? undefined : organizationsProblem({ isPending, error }),
    askAgain: () => {
      if (error) void refetch();
    },
  };
}

/** Creating a ticket: what is wrong with each field, or forge's refusal as the form's problem. */
function useCreateSubmit(onClose: () => void, onCreated?: (ticket: Ticket) => void) {
  const create = useCreateTicket();
  const navigate = useNavigate();
  const { offered, organization, unknown, askAgain } = useOrganizationChoice();
  const { problems, setProblems, onInput } = useProblems();

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (unknown) {
      setProblems({ form: unknown });
      askAgain();
      return;
    }

    const fields: Record<string, string> = textFieldsOf(e.currentTarget);
    const form: Record<string, string> = { ...fields, status: statusOf(e.nativeEvent) };
    const body: CreateTicket | Invalid = toCreateTicket(form);
    if (isInvalid(body)) {
      setProblems(body.problems);
      nudge(e.currentTarget, body.problems);
      return;
    }

    setProblems({});
    create.mutate(body, {
      onSuccess: (ticket) => {
        const said: string = createdText(ticket);
        toast(said);
        onCreated?.(ticket);
        onClose();
        void navigate(`/tickets/${ticket.id}`);
      },
      onError: (refusal: Error) => setProblems({ form: refusal.message }),
    });
  };

  return { problems, onInput, submit, pending: create.isPending, offered, organization };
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

/** A new ticket's form; `defaults` fills it in, as for a draft of the pipeline sent for review. */
export function NewTicketDialog({
  onClose,
  title = 'New ticket',
  defaults,
  onCreated,
}: {
  onClose: () => void;
  title?: string;
  defaults?: Record<string, string>;
  onCreated?: (ticket: Ticket) => void;
}) {
  const { problems, onInput, submit, pending, offered, organization } = useCreateSubmit(
    onClose,
    onCreated,
  );
  return (
    <Dialog title={title} onClose={onClose}>
      <form onSubmit={submit} onInput={onInput} noValidate className="flex min-h-0 flex-col">
        <div className="grid gap-3.5 overflow-y-auto p-4">
          <p className="border-human/40 bg-human/8 rounded-lg border px-3 py-2 text-body">
            Start now starts the real pipeline: forge requests a plan run at once, and the plan
            picks the repositories to change. Save to backlog keeps the ticket at intake until
            someone moves it to Plan. An R0 ticket is merged without asking anyone.
          </p>
          {offered.length > 0 && (
            <OrganizationField organizations={offered} start={organization} problems={problems} />
          )}
          <TicketFields defaults={defaults} problems={problems} editing={false} />
        </div>
        <NewTicketButtons error={problems.form} pending={pending} onClose={onClose} />
      </form>
    </Dialog>
  );
}
