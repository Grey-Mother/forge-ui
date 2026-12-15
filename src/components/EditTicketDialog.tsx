import { useState, type FormEvent } from 'react';
import { useEditTicket } from '../api/queries';
import { RISK_LEVELS } from '../api/types';
import type { CreateTicket, Risk, RiskLevel, Ticket, UpdateTicket } from '../api/types';
import { toast } from '../lib/toast';
import { Dialog } from './Dialog';
import { TicketFields, toCreateTicket } from './NewTicketDialog';

/** Forge counts a ticket without a risk as the highest level. */
const UNSET_RISK: RiskLevel = 'R3';
const levelOf = (risk?: Risk): RiskLevel => risk?.level ?? UNSET_RISK;
const lowers = (from: RiskLevel, to: RiskLevel): boolean =>
  RISK_LEVELS.indexOf(to) < RISK_LEVELS.indexOf(from);

/** The ticket as the form's text, which is also what "unchanged" is measured against. */
export function formOf(ticket: Ticket): Record<string, string> {
  const form: Record<string, string> = {
    title: ticket.title,
    description: ticket.description,
    repositories: ticket.repositories.join('\n'),
    tags: ticket.tags.join(', '),
    dod: ticket.dod.join('\n'),
    type: ticket.type,
    priority: ticket.priority ?? '',
    risk: ticket.risk?.level ?? '',
    reason: '',
  };
  return form;
}

/**
 * The form's text as the body of PATCH /v1/tickets/{id}, with only the fields that changed, or
 * what is wrong with it. Lowering the risk needs a reason, as forge's 400 says.
 */
export function toUpdateTicket(
  ticket: Ticket,
  form: Record<string, string>,
): UpdateTicket | string {
  const next: CreateTicket | string = toCreateTicket(form);
  if (typeof next === 'string') return next;
  const was: Record<string, string> = formOf(ticket);
  const changed = (name: string): boolean => (form[name] ?? '').trim() !== was[name]!.trim();
  const risk: Risk | false | undefined = (changed('risk') || changed('reason')) && next.risk;
  const from: RiskLevel = levelOf(ticket.risk);
  if (risk && lowers(from, risk.level) && !risk.reason)
    return `Lowering the risk from ${from} to ${risk.level} needs a reason.`;
  const body: UpdateTicket = {
    ...(changed('title') && { title: next.title }),
    ...(changed('description') && { description: next.description }),
    ...(changed('repositories') && { repositories: next.repositories }),
    ...(changed('tags') && { tags: next.tags ?? [] }),
    ...(changed('dod') && { dod: next.dod }),
    ...(changed('type') && next.type && { type: next.type }),
    ...(changed('priority') && next.priority && { priority: next.priority }),
    ...(risk && { risk }),
  };
  if (!Object.keys(body).length) return 'Nothing changed.';
  return body;
}

export function EditTicketDialog({ ticket, onClose }: { ticket: Ticket; onClose: () => void }) {
  const edit = useEditTicket();
  const [error, setError] = useState('');

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const body: UpdateTicket | string = toUpdateTicket(ticket, form);
    if (typeof body === 'string') return setError(body);
    setError('');
    edit.mutate(
      { id: ticket.id, body },
      {
        onSuccess: () => {
          toast(`${ticket.key} saved.`);
          onClose();
        },
        // NOTE: forge's own words for a 400 or a 409; it saved nothing.
        onError: (refusal: Error) => setError(refusal.message),
      },
    );
  };

  return (
    <Dialog title={`Edit ${ticket.key}`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
        <div className="grid gap-3.5 overflow-y-auto p-4">
          <TicketFields defaults={formOf(ticket)} />
        </div>
        <div className="border-line flex items-center gap-2 border-t px-4 py-3">
          <p role="alert" className="text-bad mr-auto text-[13px]">
            {error}
          </p>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-pri" disabled={edit.isPending}>
            {edit.isPending ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
