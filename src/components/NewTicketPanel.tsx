import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useCan, useCreateTicket, useIsCreating } from '../api/queries';
import {
  PRIORITIES,
  RISK_LEVELS,
  TICKET_TYPES,
  type CreateTicket,
  type Organization,
  type RiskLevel,
} from '../api/types';
import { capital, cx } from '../lib/format';
import { RISK_MEANS } from '../lib/pipeline';
import {
  type TicketDraft,
  type DraftField,
  missingField,
  withTags,
  nextStep,
} from '../lib/ticketDraft';
import { toast } from '../lib/toast';
import { isInvalid } from './Field';
import {
  REASON_MAX,
  TITLE_MAX,
  createdText,
  isUngated,
  rememberOrganization,
  toCreateTicket,
  useOrganizationChoice,
} from './NewTicketDialog';
import { Receipt, ReceiptTop } from './TicketPanel';
import { ColumnIcon, Icon } from './ui';

type SetDraft = (edit: (draft: TicketDraft) => TicketDraft) => void;

type Start = NonNullable<CreateTicket['status']>;

interface Editing {
  draft: TicketDraft;
  onDraft: SetDraft;
}

interface Option {
  value: string;
  label: string;
  title?: string;
  disabled?: boolean;
}

// NOTE: forge calls a ticket without a type "triage", so that one is sent as none.
const TYPES: Option[] = TICKET_TYPES.map((t) => ({
  value: t === 'triage' ? '' : t,
  label: capital(t),
}));
const PRIORITY_OPTIONS: Option[] = PRIORITIES.map((p) => ({ value: p, label: capital(p) }));

/** One choice of a few. Pressing the picked one lets it go, where none is an answer too. */
function Pick({
  name,
  options,
  value,
  onPick,
}: {
  name: string;
  options: Option[];
  value: string;
  onPick: (value: string) => void;
}) {
  return (
    <>
      <span className="text-muted">{name}</span>
      <span
        role="group"
        aria-label={name}
        className="bg-panel2 flex flex-wrap gap-0.5 justify-self-start rounded-[7px] p-0.5"
      >
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            title={o.title}
            disabled={o.disabled}
            aria-pressed={value === o.value}
            onClick={() => onPick(value === o.value ? '' : o.value)}
            className="text-muted enabled:hover:text-ink aria-pressed:bg-bg aria-pressed:text-ink h-[26px] rounded-[5px] px-[9px] text-[12.5px] font-medium transition-colors duration-160 disabled:opacity-40 aria-pressed:[box-shadow:0_1px_2px_rgb(0_0_0/0.1)] dark:aria-pressed:bg-[#34343a]"
          >
            {o.label}
          </button>
        ))}
      </span>
    </>
  );
}

function Tags({ draft, onDraft }: Editing) {
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      onDraft((d) => withTags(d, d.tag, true));
    } else if (e.key === 'Backspace' && !draft.tag)
      onDraft((d) => ({ ...d, tags: d.tags.slice(0, -1), tagProblem: '' }));
  };

  return (
    <>
      <span className="text-muted self-start leading-7">Tags</span>
      <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-[5px] gap-y-1">
        {draft.tags.map((tag) => (
          <button
            key={tag}
            type="button"
            aria-label={`Remove tag ${tag}`}
            onClick={() => onDraft((d) => ({ ...d, tags: d.tags.filter((t) => t !== tag) }))}
            className="bg-panel2 inline-flex h-6 max-w-full items-center gap-1.5 rounded-full pr-2 pl-2.5 text-[12.5px] font-medium hover:bg-(--tk-hover)"
          >
            {tag}
            <Icon name="close" size={8} className="text-muted" />
          </button>
        ))}
        <input
          value={draft.tag}
          onChange={(e) => onDraft((d) => withTags(d, e.target.value))}
          onKeyDown={onKeyDown}
          onBlur={() => draft.tag.trim() && onDraft((d) => withTags(d, d.tag, true))}
          placeholder={draft.tags.length ? '' : 'ui, api, infra…'}
          aria-label="Tags. Press comma or Enter to add one"
          aria-invalid={!!draft.tagProblem}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="aria-invalid:text-bad placeholder:text-muted h-7 min-w-[70px] flex-[1_1_70px] bg-transparent outline-none"
        />
        <span aria-live="polite" className="text-bad w-full text-[12.5px] empty:hidden">
          {draft.tagProblem}
        </span>
      </div>
    </>
  );
}

function Choices({ draft, onDraft }: Editing) {
  const canUngate: boolean = useCan('risks:ungate');
  const isLocked = (r: RiskLevel): boolean => isUngated(r) && !canUngate;
  const risks: Option[] = RISK_LEVELS.map((r) => ({
    value: r,
    label: r,
    title: isLocked(r) ? `${RISK_MEANS[r]}: approvers only` : RISK_MEANS[r],
    disabled: isLocked(r),
  }));
  const pick = (field: 'type' | 'priority' | 'risk') => (value: string) =>
    onDraft((d) => ({ ...d, [field]: value }));

  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 gap-y-1">
      <Pick name="Type" options={TYPES} value={draft.type} onPick={pick('type')} />
      <Pick
        name="Priority"
        options={PRIORITY_OPTIONS}
        value={draft.priority}
        onPick={pick('priority')}
      />
      <Pick name="Risk" options={risks} value={draft.risk} onPick={pick('risk')} />
      {draft.risk && (
        <input
          value={draft.reason}
          maxLength={REASON_MAX}
          onChange={(e) => onDraft((d) => ({ ...d, reason: e.target.value }))}
          placeholder="Why this level?"
          aria-label="Reason for the risk level"
          className="tk-field col-start-2 h-8 px-2.5 py-0 text-body"
        />
      )}
      <Tags draft={draft} onDraft={onDraft} />
    </div>
  );
}

const TEXT =
  'placeholder:text-muted block w-full resize-none bg-transparent text-subtitle leading-[21px] outline-none [field-sizing:content]';

/** Lines of plain text with a dot before each: a copy behind the field draws the dots. */
function Criteria({ draft, onDraft, id }: Editing & { id: string }) {
  return (
    <div className="grid max-h-32 grid-cols-[minmax(0,1fr)] overflow-y-auto text-subtitle leading-[21px]">
      <div aria-hidden="true" className="pointer-events-none [grid-area:1/1]">
        {draft.dod.split('\n').map((line, i) => (
          <div
            key={i}
            className="relative min-h-[21px] pl-3.5 break-words whitespace-pre-wrap text-transparent"
          >
            <i className="absolute top-2 left-0 size-[5px] rounded-full bg-(--tk-faint)" />
            {line}
          </div>
        ))}
      </div>
      <textarea
        id={id}
        value={draft.dod}
        rows={1}
        onChange={(e) => onDraft((d) => ({ ...d, dod: e.target.value }))}
        placeholder="How will we know? One per line"
        aria-label="Definition of done, required"
        className={cx(TEXT, 'h-full overflow-hidden pl-3.5 [grid-area:1/1]')}
      />
    </div>
  );
}

/** What the ticket still needs, or who will be asked once it runs. */
function lineOf(draft: TicketDraft, organization?: string): string {
  const next: string | undefined = nextStep(draft, organization);
  if (next) return next;
  if (draft.risk === 'R0') return 'Ready. Nobody needs to approve this one';
  if (draft.risk === 'R1') return 'Ready. A person approves the code';

  return 'Ready. A person approves the plan and the code';
}

/** The line under the title. While a field is missing, pressing it goes to that field. */
function Line({
  draft,
  organization,
  idOf,
}: {
  draft: TicketDraft;
  organization?: string;
  idOf: (field: DraftField) => string;
}): ReactNode {
  const field: DraftField | undefined = missingField(draft, organization);
  const text: string = lineOf(draft, organization);

  return (
    <span aria-live="polite" className="orbit-shimmer tk-shim self-start">
      {field ? (
        <label
          htmlFor={idOf(field)}
          className="cursor-pointer decoration-(--tk-agent) decoration-dotted underline-offset-2 hover:underline"
        >
          {text}
        </label>
      ) : (
        text
      )}
    </span>
  );
}

const isEscape = (e: KeyboardEvent): boolean => e.key === 'Escape';
const isEnter = (e: KeyboardEvent): boolean => e.key === 'Enter';
const isCommand = (e: KeyboardEvent): boolean => e.metaKey || e.ctrlKey;
const isModified = (e: KeyboardEvent): boolean => isCommand(e) || e.altKey;

/**
 * Keeps plain keys typed in the panel from the board's one-key shortcuts. Escape still closes the
 * panel, and modified keys still reach the app (⌘K) or send the ticket (⌘Enter).
 */
function onKeys(e: KeyboardEvent, submit: (status: Start) => void): void {
  if (isEnter(e) && isCommand(e)) {
    e.preventDefault();
    submit('in_progress');
  } else if (!isModified(e) && !isEscape(e)) e.stopPropagation();
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="tk-cut py-2.5">
      <h3 className="mb-[3px] font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** Which organization the ticket is for. There is no way back to none: forge would then choose. */
function OrganizationPick({
  id,
  offered,
  organization,
  onPick,
}: {
  id: string;
  offered: Organization[];
  organization?: string;
  onPick: (organization: string) => void;
}) {
  return (
    <Part title="GitHub organization">
      <select
        id={id}
        value={organization}
        onChange={(e) => onPick(e.target.value)}
        aria-label="GitHub organization, required. It cannot be changed later"
        className="tk-field mt-1.5 h-8 px-2.5 py-0 text-body"
      >
        <option value="" disabled>
          Choose…
        </option>
        {offered.map(({ login, name }) => (
          <option key={login} value={login}>
            {name}
          </option>
        ))}
      </select>
      <p className="text-muted mt-1.5 text-[12.5px]">It cannot be changed later.</p>
    </Part>
  );
}

type Checked = { body: CreateTicket } | { problem: string } | { fix: Partial<TicketDraft> };

/** The draft as forge takes it, or what keeps it: a tag to fix in the field, or another problem. */
function checked(draft: TicketDraft, status: Start, organization?: string): Checked {
  const { tags, tag, tagProblem, ...text } = withTags(draft, draft.tag, true);
  // NOTE: a repeated tag is only dropped; one that is still in the field needs fixing.
  if (tag) return { fix: { tags, tag, tagProblem } };
  const body = toCreateTicket({ ...text, tags: tags.join(','), status, organization });
  const result: Checked = isInvalid(body)
    ? { problem: Object.values(body.problems).join(' ') }
    : { body };

  return result;
}

interface Creating {
  submit: (status: Start) => void;
  problem?: string;
  pending: boolean;
}

/**
 * Sends the draft to forge, unless a tag is wrong; what forge refuses stays to be fixed. The board
 * keeps this, so a panel opened again still says why the last one was refused.
 */
export function useCreate({ draft, onDraft }: Editing, onCreated: () => void): Creating {
  const [problem, setProblem] = useState<string>();
  const { organization, unknown, askAgain } = useOrganizationChoice(draft.organization);
  const create = useCreateTicket({
    onSuccess: (ticket, body) => {
      rememberOrganization(body);
      toast(createdText(ticket));
      onCreated();
    },
    onError: ({ message }) => {
      setProblem(message);
      toast(`New ticket: ${message}`);
    },
  });

  const pending: boolean = useIsCreating();
  const submit = (status: Start) => {
    if (nextStep(draft, organization) || pending) return;
    if (unknown) {
      askAgain();
      return setProblem(unknown);
    }

    const next: Checked = checked(draft, status, organization);
    if ('fix' in next) return onDraft((d) => ({ ...d, ...next.fix }));
    if ('problem' in next) return setProblem(next.problem);
    setProblem(undefined);
    create.mutate(next.body);
  };

  return { submit, problem, pending };
}

/** A new ticket, written on the paper it will be read on. The board keeps the draft. */
export function NewTicketPanel({
  onClose,
  creating: { submit, problem, pending },
  ...editing
}: Editing & { onClose: () => void; creating: Creating }) {
  const { draft, onDraft } = editing;
  // NOTE: asked here too, as the board stays open for hours: forge may have got a second one since.
  const { offered, organization } = useOrganizationChoice(draft.organization);
  const isOff: boolean = pending || !!nextStep(draft, organization);
  const base: string = useId();
  const idOf = (field: DraftField): string => `${base}${field}`;
  return (
    <Receipt>
      {/* NOTE: focusable, so a click on its text keeps focus here and off the board's shortcuts. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <form
        aria-label="New ticket"
        tabIndex={-1}
        className="flex min-h-0 flex-auto flex-col outline-none"
        onSubmit={(e) => e.preventDefault()}
        onKeyDown={(e) => onKeys(e, submit)}
      >
        <header className="flex flex-none flex-col gap-[5px] pt-4 pr-3.5 pb-3 pl-5">
          <ReceiptTop onClose={onClose}>
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-(--tk-text)">
              <ColumnIcon id="backlog" color="var(--color-muted)" />
              New ticket
            </span>
          </ReceiptTop>
          <input
            id={idOf('title')}
            autoFocus
            value={draft.title}
            // NOTE: the draft is cleared once forge has the ticket, so nothing is added meanwhile.
            readOnly={pending}
            maxLength={TITLE_MAX}
            onChange={(e) => onDraft((d) => ({ ...d, title: e.target.value }))}
            placeholder="Title"
            aria-label="Title, required"
            autoComplete="off"
            className="placeholder:text-muted w-full bg-transparent pr-2.5 text-[18px] leading-[1.3] font-semibold tracking-[-0.015em] outline-none"
          />
          <Line draft={draft} organization={organization} idOf={idOf} />
        </header>
        <div
          inert={pending}
          className="mx-5 min-h-0 flex-auto overflow-y-auto border-t border-dashed border-(--tk-faint) pb-3"
        >
          <Part title="Ticket">
            <textarea
              id={idOf('description')}
              value={draft.description}
              rows={2}
              onChange={(e) => onDraft((d) => ({ ...d, description: e.target.value }))}
              placeholder="What should change, and why? Markdown works"
              aria-label="Description, required"
              className={cx(TEXT, 'max-h-[189px] min-h-[42px]')}
            />
          </Part>
          <Part title="Definition of done">
            <Criteria {...editing} id={idOf('dod')} />
          </Part>
          {offered.length > 0 && (
            <OrganizationPick
              id={idOf('organization')}
              offered={offered}
              organization={organization}
              onPick={(login) => onDraft((d) => ({ ...d, organization: login }))}
            />
          )}
          <Part title="Details">
            <Choices {...editing} />
          </Part>
        </div>
        <footer className="flex flex-none flex-wrap items-center gap-1.5 border-t border-dashed border-(--tk-faint) px-5 pt-3 pb-[22px]">
          {problem && (
            <p role="alert" className="text-bad w-full text-[12.5px]">
              {problem}
            </p>
          )}
          <button
            type="button"
            disabled={isOff}
            onClick={() => submit('in_progress')}
            className="tk-btn tk-pri pr-[9px]"
          >
            Start now{' '}
            <kbd aria-hidden="true" className="tk-kbd max-[699px]:hidden">
              ⌘ Enter
            </kbd>
          </button>
          <button
            type="button"
            disabled={isOff}
            onClick={() => submit('ready')}
            className="tk-btn tk-line"
          >
            Save to backlog
          </button>
          <kbd aria-hidden="true" className="tk-kbd text-muted ml-auto max-[699px]:hidden">
            Esc
          </kbd>
        </footer>
      </form>
    </Receipt>
  );
}
