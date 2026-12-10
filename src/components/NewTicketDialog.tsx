import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useCreateTicket } from '../api/queries';
import type { CreateTicket, Priority, RiskLevel, TicketType } from '../api/types';
import { PRIORITIES, RISK_LEVELS, TICKET_TYPES } from '../api/types';
import { toast } from '../lib/toast';
import { Dialog } from './Dialog';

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
  };
}

const LABEL = 'label mb-1 block';

export function NewTicketDialog({ onClose }: { onClose: () => void }) {
  const create = useCreateTicket();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const body = toCreateTicket(form);
    if (typeof body === 'string') return setError(body);
    setError('');
    create.mutate(body, {
      onSuccess: (ticket) => {
        toast(`${ticket.key} submitted. It is at ${ticket.station}.`);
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
            Submitting starts the real pipeline: forge requests a plan run at once (a build run for
            R0), and agents work on the repositories you name.
          </p>
          <label>
            <span className={LABEL}>Title</span>
            <input
              name="title"
              maxLength={300}
              autoFocus
              autoComplete="off"
              className="field w-full"
            />
          </label>
          <label>
            <span className={LABEL}>Description (Markdown)</span>
            <textarea name="description" rows={5} className="field w-full resize-y" />
          </label>
          <div className="grid gap-3.5 sm:grid-cols-2">
            <label>
              <span className={LABEL}>Repositories, one per line</span>
              <textarea
                name="repositories"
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
                rows={2}
                spellCheck={false}
                className="field w-full resize-y font-mono text-[13px]"
              />
            </label>
          </div>
          <label>
            <span className={LABEL}>Done when, one criterion per line</span>
            <textarea name="dod" rows={3} className="field w-full resize-y" />
          </label>
          <div className="grid gap-3.5 sm:grid-cols-3">
            <label>
              <span className={LABEL}>Type</span>
              <select name="type" defaultValue="" className="field w-full">
                <option value="">triage (default)</option>
                {TICKET_TYPES.filter((t) => t !== 'triage').map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label>
              <span className={LABEL}>Priority</span>
              <select name="priority" defaultValue="" className="field w-full">
                <option value="">not set</option>
                {PRIORITIES.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <label>
              <span className={LABEL}>Risk</span>
              <select name="risk" defaultValue="" className="field w-full">
                <option value="">not set</option>
                {RISK_LEVELS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            <span className={LABEL}>Why this risk level (optional)</span>
            <input name="reason" autoComplete="off" className="field w-full" />
          </label>
        </div>
        <div className="border-line flex items-center gap-2 border-t px-4 py-3">
          <p role="alert" className="text-bad mr-auto text-[13px]">
            {error}
          </p>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-pri" disabled={create.isPending}>
            {create.isPending ? 'Submitting…' : 'Submit ticket'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
