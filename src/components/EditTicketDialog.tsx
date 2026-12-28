import { useState, type FormEvent } from 'react';
import { useEditTicket } from '../api/queries';
import { RISK_LEVELS } from '../api/types';
import type { LinkedTicket } from '../api/types';
import type { CreateTicket, Risk, RiskLevel, Ticket, UpdateTicket } from '../api/types';
import { isBacklog, plainReason } from '../lib/board';
import { keysOf } from '../lib/links';
import { nudge } from '../lib/nudge';
import { toast } from '../lib/toast';
import { Dialog } from './Dialog';
import { invalidIf, isInvalid, useProblems, type Invalid } from './Field';
import { TicketFields, textFieldsOf, toCreateTicket } from './NewTicketDialog';
import { WaitsForPicker } from './WaitsForPicker';

/** Forge counts a ticket without a risk as the highest level. */
const UNSET_RISK: RiskLevel = 'R3';
type Form = Record<string, string>;

const levelOf = (risk?: Risk): RiskLevel => risk?.level ?? UNSET_RISK;
const lowers = (from: RiskLevel, to: RiskLevel): boolean =>
  RISK_LEVELS.indexOf(to) < RISK_LEVELS.indexOf(from);

/** The ticket as the form's text, which is also what "unchanged" is measured against. */
function formOf(ticket: Ticket): Form {
  const form: Form = {
    title: ticket.title,
    description: ticket.description,
    tags: ticket.tags.join(', '),
    dod: ticket.dod.join('\n'),
    type: ticket.type,
    priority: ticket.priority ?? '',
    risk: ticket.risk?.level ?? '',
    reason: '',
  };

  return form;
}

/** Whether the person changed a field's text, whatever the spaces around it. */
const changedIn =
  (was: Form, form: Form) =>
  (name: string): boolean =>
    (form[name] ?? '').trim() !== (was[name] ?? '').trim();

/** The risk to send: only when its level or its reason was touched. */
function riskChange(next: CreateTicket, changed: (name: string) => boolean): Risk | undefined {
  const touched: boolean = changed('risk') || changed('reason');
  const risk: Risk | undefined = touched ? next.risk : undefined;

  return risk;
}

/** Forge's own 400, said before the request: lowering the risk needs a reason. */
function riskError(ticket: Ticket, risk?: Risk): string | undefined {
  const from: RiskLevel = levelOf(ticket.risk);
  if (!risk || !lowers(from, risk.level) || risk.reason) return undefined;
  const error: string = `Lowering the risk from ${from} to ${risk.level} needs a reason.`;

  return error;
}

/** The text fields that changed, as forge takes them. */
function textChanges(next: CreateTicket, changed: (name: string) => boolean): UpdateTicket {
  const body: UpdateTicket = {
    ...(changed('title') && { title: next.title }),
    ...(changed('description') && { description: next.description }),
    ...(changed('tags') && { tags: next.tags ?? [] }),
    ...(changed('dod') && { dod: next.dod }),
  };

  return body;
}

/** The choices that changed. Forge can change a type or a priority, but not take one away. */
function choiceChanges(next: CreateTicket, changed: (name: string) => boolean): UpdateTicket {
  const body: UpdateTicket = {
    ...(changed('type') && next.type && { type: next.type }),
    ...(changed('priority') && next.priority && { priority: next.priority }),
  };

  return body;
}

/** The tickets it waits for, when they are not the same ones as before in whatever order. */
function linksChange(was: LinkedTicket[] = [], now: LinkedTicket[] = was): UpdateTicket {
  const waits_for: string[] = keysOf(now);
  const before: string[] = keysOf(was);
  const same: boolean =
    before.length === waits_for.length && before.every((key) => waits_for.includes(key));

  const body: UpdateTicket = { ...(!same && { waits_for }) };

  return body;
}

/**
 * The form's text as the body of PATCH /v1/tickets/{id}, with only the fields that changed, or
 * what is wrong with it.
 */
export function toUpdateTicket(
  ticket: Ticket,
  form: Form,
  waitsFor?: LinkedTicket[],
): UpdateTicket | Invalid {
  const next: CreateTicket | Invalid = toCreateTicket(form);
  if (isInvalid(next)) return next;
  const was: Form = formOf(ticket);
  const changed: (name: string) => boolean = changedIn(was, form);
  const risk: Risk | undefined = riskChange(next, changed);
  const error: string | undefined = riskError(ticket, risk);
  if (error) return { problems: { reason: error } };
  const body: UpdateTicket = {
    ...textChanges(next, changed),
    ...choiceChanges(next, changed),
    ...(risk && { risk }),
    ...linksChange(ticket.waits_for, waitsFor),
  };

  const unchanged = invalidIf(Object.keys(body).length ? {} : { form: 'Nothing changed.' });
  if (unchanged) return unchanged;
  return body;
}

/** Saving an edit: what is wrong with each field, or forge's refusal as the form's problem. */
function useSaveEdit(opened: Ticket, waitsFor: LinkedTicket[] | undefined, onClose: () => void) {
  const edit = useEditTicket();
  const { problems, setProblems, onInput } = useProblems();
  const save = (body: UpdateTicket) =>
    edit.mutate(
      { id: opened.id, body },
      {
        onSuccess: () => {
          toast(`${opened.key} saved.`);
          onClose();
        },
        // NOTE: forge's own reason for a 400 or a 409, in plain words; it saved nothing.
        onError: (refusal: Error) => setProblems({ form: plainReason(refusal.message, opened) }),
      },
    );

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form: Form = textFieldsOf(e.currentTarget);
    const body: UpdateTicket | Invalid = toUpdateTicket(opened, form, waitsFor);
    if (isInvalid(body)) {
      setProblems(body.problems);
      nudge(e.currentTarget, body.problems);
      return;
    }

    setProblems({});
    save(body);
  };

  return { problems, onInput, submit, saving: edit.isPending };
}

export function EditTicketDialog({ ticket, onClose }: { ticket: Ticket; onClose: () => void }) {
  // NOTE: the ticket as it was on open; a change polled in since is not the person's edit.
  const [opened] = useState<Ticket>(ticket);
  const [waitsFor, setWaitsFor] = useState<LinkedTicket[] | undefined>(opened.waits_for);
  const { problems, onInput, submit, saving } = useSaveEdit(opened, waitsFor, onClose);
  return (
    <Dialog title={`Edit ${opened.key}`} onClose={onClose} busy={saving}>
      <form onSubmit={submit} onInput={onInput} noValidate className="flex min-h-0 flex-col">
        <div className="grid gap-3.5 overflow-y-auto p-4">
          <TicketFields defaults={formOf(opened)} problems={problems} />
          {isBacklog(opened) && waitsFor && (
            <div>
              <span className="label mb-1 block">Waits for</span>
              <WaitsForPicker picked={waitsFor} onChange={setWaitsFor} self={opened.id} />
            </div>
          )}
        </div>
        <div className="border-line flex items-center gap-2 border-t px-4 py-3">
          <p role="alert" className="text-bad text-body mr-auto">
            {problems.form}
          </p>
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn-pri" disabled={saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
