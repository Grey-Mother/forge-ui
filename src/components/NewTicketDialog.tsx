import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useCreateTicket } from '../api/queries';
import type { CreateTicket, Priority, RiskLevel, Ticket, TicketType } from '../api/types';
import { PRIORITIES, RISK_LEVELS, TICKET_TYPES } from '../api/types';
import { toast } from '../lib/toast';
import { Dialog } from './Dialog';

/** The longest risk reason forge's contract takes. One of only spaces counts as none. */
const REASON_MAX: number = 500;

const isTooLong = (reason?: string): boolean => (reason?.trim().length ?? 0) > REASON_MAX;

const lines = (s: string) =>
  s
    .split(/[\n,]/)
    .map((l) => l.trim())
    .filter(Boolean);

/** The form's text as the body of POST /v1/tickets, or what is wrong with it. */
export function toCreateTicket(form: Record<string, string>): CreateTicket | string {
  const title = form.title?.trim() ?? '';
  const description = form.description?.trim() ?? '';
  const repositories = lines(form.repositories ?? '');
  const dod = (form.dod ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*[-*]\s+/, '').trim())
    .filter(Boolean);
  const tags = lines(form.tags ?? '');
  if (!title) return 'Give the ticket a title.';
  if (title.length > 300) return 'The title can be at most 300 characters.';
  if (!description) return 'Describe what to build.';
  if (!repositories.length) return 'Name at least one repository, as owner/name.';
  const bad = repositories.find((r) => !/^[\w.-]+\/[\w.-]+$/.test(r));
  if (bad) return `"${bad}" is not a repository name. Write it as owner/name.`;
  if (!dod.length) return 'Add at least one done criterion.';
  if (tags.some((t) => t.length > 100)) return 'A tag can be at most 100 characters.';
  if (isTooLong(form.reason)) return `The risk reason can be at most ${REASON_MAX} characters.`;
  return {
    title,
    description,
    origin: 'ui',
    repositories,
    dod,
    ...(tags.length && { tags }),
    ...(form.type && { type: form.type as TicketType }),
    ...(form.priority && { priority: form.priority as Priority }),
    ...(form.risk && {
      risk: {
        level: form.risk as RiskLevel,
        ...(form.reason?.trim() && { reason: form.reason.trim() }),
      },
    }),
    ...(isStatus(form.status) && { status: form.status }),
  };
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

type Defaults = Record<string, string> | undefined;

/** The ticket's text: title, description, repositories, tags and done criteria. */
function TextFields({ defaults }: { defaults: Defaults }) {
  return (
    <>
      <label>
        <span className={LABEL}>Title</span>
        <input
          name="title"
          defaultValue={defaults?.title}
          maxLength={300}
          autoFocus
          autoComplete="off"
          className="field w-full"
        />
      </label>
      <label>
        <span className={LABEL}>Description (Markdown)</span>
        <textarea
          name="description"
          rows={5}
          defaultValue={defaults?.description}
          className="field w-full resize-y"
        />
      </label>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <label>
          <span className={LABEL}>Repositories, one per line</span>
          <textarea
            name="repositories"
            defaultValue={defaults?.repositories}
            rows={2}
            placeholder="owner/name"
            spellCheck={false}
            className="field w-full resize-y font-mono text-[13px]"
          />
        </label>
        <label>
          <span className={LABEL}>Tags, comma separated</span>
          <textarea
            name="tags"
            defaultValue={defaults?.tags}
            rows={2}
            spellCheck={false}
            className="field w-full resize-y font-mono text-[13px]"
          />
        </label>
      </div>
      <label>
        <span className={LABEL}>Done when, one criterion per line</span>
        <textarea
          name="dod"
          rows={3}
          defaultValue={defaults?.dod}
          className="field w-full resize-y"
        />
      </label>
    </>
  );
}

/** The ticket's choices: type, priority, and risk with its reason. */
function ChoiceFields({ defaults }: { defaults: Defaults }) {
  return (
    <>
      <div className="grid gap-3.5 sm:grid-cols-3">
        <label>
          <span className={LABEL}>Type</span>
          <select name="type" defaultValue={defaults?.type ?? ''} className="field w-full">
            {!defaults && <option value="">triage (default)</option>}
            {TICKET_TYPES.filter((t) => defaults || t !== 'triage').map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          <span className={LABEL}>Priority</span>
          <select name="priority" defaultValue={defaults?.priority ?? ''} className="field w-full">
            {!defaults?.priority && <option value="">not set</option>}
            {PRIORITIES.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label>
          <span className={LABEL}>Risk</span>
          <select name="risk" defaultValue={defaults?.risk ?? ''} className="field w-full">
            {!defaults?.risk && <option value="">not set</option>}
            {RISK_LEVELS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        <span className={LABEL}>
          {defaults ? 'Why this risk level (needed to lower it)' : 'Why this risk level (optional)'}
        </span>
        <input name="reason" maxLength={REASON_MAX} autoComplete="off" className="field w-full" />
      </label>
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

/** A form's text fields by name; FormData can also hold files, which these forms never have. */
export function textFieldsOf(form: HTMLFormElement): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [name, value] of new FormData(form)) if (isText(value)) fields[name] = value;

  return fields;
}

export function NewTicketDialog({ onClose }: { onClose: () => void }) {
  const create = useCreateTicket();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fields: Record<string, string> = textFieldsOf(e.currentTarget);
    const form: Record<string, string> = { ...fields, status: statusOf(e.nativeEvent) };
    const body = toCreateTicket(form);
    if (typeof body === 'string') return setError(body);
    setError('');
    create.mutate(body, {
      onSuccess: (ticket) => {
        toast(
          isBacklog(ticket)
            ? `${ticket.key} saved to the backlog.`
            : `${ticket.key} started. It is at ${ticket.station}.`,
        );
        onClose();
        void navigate(`/tickets/${ticket.id}`);
      },
    });
  };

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
        <div className="border-line flex items-center gap-2 border-t px-4 py-3">
          <p role="alert" className="text-bad mr-auto text-[13px]">
            {error}
          </p>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            name="status"
            value="ready"
            className="btn"
            disabled={create.isPending}
          >
            Save to backlog
          </button>
          <button
            type="submit"
            name="status"
            value="in_progress"
            className="btn btn-pri"
            disabled={create.isPending}
          >
            {create.isPending ? 'Submitting…' : 'Start now'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
