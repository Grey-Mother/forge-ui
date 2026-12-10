import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useList, useRemove, useSave, useUpdate } from '../api/queries';
import type { ColumnId, Priority, RiskLevel, StoredTicket, Ticket } from '../api/types';
import { PRIORITIES, RISK_LEVELS } from '../api/types';
import {
  COLUMNS,
  PART_PALETTE,
  httpsUrl,
  refsOf,
  ticketKey,
  topOrder,
  urlPath,
} from '../lib/board';
import { newId } from '../lib/format';
import { Dialog } from './Dialog';
import { Markdown } from './Markdown';
import { Avatar, ColumnIcon, PriorityBars } from './ui';

export type TicketDialogTarget =
  { ticket: Ticket } | { col?: ColumnId; refs?: string[]; who?: string; part?: string };

function Choice({
  name,
  value,
  current,
  onPick,
  type = 'radio',
  children,
}: {
  name: string;
  value: string;
  current: string | string[];
  onPick: (value: string) => void;
  type?: 'radio' | 'checkbox';
  children: ReactNode;
}) {
  const checked = Array.isArray(current) ? current.includes(value) : current === value;
  return (
    <label className="chip relative cursor-pointer">
      <input
        type={type}
        name={name}
        value={value}
        checked={checked}
        onChange={() => onPick(value)}
        className="pointer-events-none absolute opacity-0"
      />
      {children}
    </label>
  );
}

function Group({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="label mb-1.5">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </fieldset>
  );
}

export function TicketDialog({
  target,
  onClose,
  onOpenPlan,
}: {
  target: TicketDialogTarget;
  onClose: () => void;
  onOpenPlan: (id: string) => void;
}) {
  const editing = 'ticket' in target ? target.ticket : undefined;
  const preset = 'ticket' in target ? {} : target;
  const tickets = useList('tickets');
  const designs = useList('designs');
  const parts = useList('parts');
  const people = useList('people');
  const comments = useList('planComments');
  const saveTicket = useSave('tickets');
  const updateTicket = useUpdate('tickets');
  const removeTicket = useRemove('tickets');
  const savePart = useSave('parts');

  const [title, setTitle] = useState(editing?.title ?? '');
  const [desc, setDesc] = useState(editing?.desc ?? '');
  const [editingDesc, setEditingDesc] = useState(!editing?.desc);
  const [pr, setPr] = useState(editing?.pr ?? '');
  const [col, setCol] = useState<ColumnId>(editing?.col ?? preset.col ?? 'ready');
  const [prio, setPrio] = useState<Priority | ''>(editing ? (editing.prio ?? '') : 'medium');
  const [risk, setRisk] = useState<RiskLevel | ''>(editing?.risk ?? '');
  const [part, setPart] = useState(editing?.part ?? preset.part ?? parts[0]?.name ?? '');
  const [newPart, setNewPart] = useState('');
  const [who, setWho] = useState(editing?.who ?? preset.who ?? '');
  const [refs, setRefs] = useState<string[]>(editing ? refsOf(editing) : (preset.refs ?? []));
  const [armed, setArmed] = useState(false);

  // Keeps links the ticket still carries after their design was removed.
  const refOptions = [...new Set([...designs.map((d) => d.url), ...refs])];
  const openComments = editing
    ? comments.filter((c) => c.ticket === editing.id && !c.resolved).length
    : 0;

  /** Adds the typed part if it is new, and returns the part to use. */
  const takeNewPart = () => {
    const name = newPart.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!name) return part;
    const existing = parts.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (!existing)
      savePart.mutate({
        id: newId('part'),
        name,
        color: PART_PALETTE[parts.length % PART_PALETTE.length]!,
      });
    setNewPart('');
    setPart(existing?.name ?? name);
    return existing?.name ?? name;
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const now = Date.now();
    const body = {
      title: title.trim(),
      desc: desc.trim(),
      part: takeNewPart(),
      who,
      col,
      prio,
      pr: httpsUrl(pr.trim()),
      refs,
      updatedAt: now,
      ...(risk && { risk }),
    };
    // A ticket that changes column goes to the top of it, and a person moving it ends Claude's turn.
    const moved = (!editing || editing.col !== col) && {
      order: topOrder(tickets, col),
      claude: false,
    };
    if (editing) {
      const patch: Partial<StoredTicket> = { ...body, ...moved };
      if (!risk) patch.risk = undefined;
      updateTicket.mutate({ id: editing.id, patch });
    } else {
      saveTicket.mutate({ id: newId('t'), createdAt: now, order: 0, ...body, ...moved });
    }
    onClose();
  };

  const kind = editing ? ticketKey(editing) || 'edit ticket' : 'new ticket';
  return (
    <Dialog
      title={kind}
      onClose={onClose}
      header={
        editing && (
          <Link to={`/tickets/${editing.id}`} onClick={onClose} className="btn-ghost">
            Open page
          </Link>
        )
      }
    >
      <form onSubmit={submit} className="flex min-h-0 flex-col">
        <div className="grid gap-3.5 overflow-y-auto p-4">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ticket title"
            aria-label="Title"
            required
            maxLength={200}
            autoComplete="off"
            autoFocus
            className="placeholder:text-soft bg-transparent py-0.5 text-xl font-medium tracking-tight outline-none"
          />
          {editingDesc ? (
            <textarea
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              onBlur={() => desc.trim() && setEditingDesc(false)}
              onKeyDown={(e) =>
                e.key === 'Enter' &&
                (e.metaKey || e.ctrlKey) &&
                e.currentTarget.form?.requestSubmit()
              }
              placeholder="Describe the work: what to build, why, and what done looks like…"
              aria-label="Description (Markdown)"
              maxLength={20000}
              className="field max-h-[40vh] min-h-40 resize-y text-[15px] leading-relaxed [field-sizing:content]"
            />
          ) : (
            <div className="group relative">
              <div className="border-line max-h-[40vh] overflow-auto rounded-lg border px-3.5 py-2.5">
                <Markdown>{desc}</Markdown>
              </div>
              <button
                type="button"
                onClick={() => setEditingDesc(true)}
                className="btn btn-sm absolute top-2 right-2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              >
                Edit description
              </button>
            </div>
          )}
          {editing && (editing.col === 'plan' || editing.plan) && (
            <fieldset>
              <legend className="label mb-1.5">plan</legend>
              <div className="flex flex-wrap items-center gap-2">
                <span className="label">
                  {editing.planState === 'running'
                    ? 'The plan agent is writing the plan…'
                    : editing.plan
                      ? `Plan ready${editing.approved ? ' · approved' : ''}${openComments ? ` · ${openComments} open comment${openComments > 1 ? 's' : ''}` : ''}`
                      : editing.planState === 'failed'
                        ? 'Planning failed.'
                        : 'No plan yet: the plan agent drafts it.'}
                </span>
                <span className="flex-1" />
                <button
                  type="button"
                  className="btn btn-sm btn-pri"
                  onClick={() => {
                    onClose();
                    onOpenPlan(editing.id);
                  }}
                >
                  Open plan
                </button>
              </div>
            </fieldset>
          )}
          {editing?.review && (
            <fieldset>
              <legend className="label mb-1.5">review agent notes</legend>
              <div className="bg-panel2 max-h-[30vh] overflow-auto rounded-lg px-3 py-2.5">
                <Markdown className="!text-[13px]">{editing.review}</Markdown>
              </div>
            </fieldset>
          )}
          <input
            value={pr}
            onChange={(e) => setPr(e.target.value)}
            type="url"
            placeholder="Pull request link (optional)"
            aria-label="Pull request link"
            maxLength={500}
            autoComplete="off"
            className="field"
          />
          <Group legend="status">
            {COLUMNS.map((c) => (
              <Choice
                key={c.id}
                name="col"
                value={c.id}
                current={col}
                onPick={(v) => setCol(v as ColumnId)}
              >
                <ColumnIcon id={c.id} color={col === c.id ? 'currentColor' : c.color} />
                {c.name}
              </Choice>
            ))}
          </Group>
          <Group legend="priority">
            {PRIORITIES.map((p) => (
              <Choice
                key={p}
                name="prio"
                value={p}
                current={prio}
                onPick={(v) => setPrio(v as Priority)}
              >
                <PriorityBars prio={p} />
                {p[0]!.toUpperCase() + p.slice(1)}
              </Choice>
            ))}
          </Group>
          <Group legend="risk">
            {RISK_LEVELS.map((r) => (
              <Choice
                key={r}
                name="risk"
                value={r}
                current={risk}
                onPick={(v) => setRisk(v as RiskLevel)}
              >
                {r}
              </Choice>
            ))}
            <Choice name="risk" value="" current={risk} onPick={() => setRisk('')}>
              Not set
            </Choice>
          </Group>
          <Group legend="part">
            {parts.map((p) => (
              <Choice key={p.id} name="part" value={p.name} current={part} onPick={setPart}>
                <i className="size-1.5 rounded-full" style={{ background: p.color }} />
                {p.name}
              </Choice>
            ))}
            <input
              value={newPart}
              onChange={(e) => setNewPart(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                takeNewPart();
              }}
              placeholder="+ new part"
              maxLength={40}
              aria-label="Add a new part"
              autoComplete="off"
              className="chip placeholder:text-soft w-28 cursor-text border-dashed bg-transparent outline-none focus:w-40"
            />
          </Group>
          <Group legend="assignee">
            {[...people.map((p) => p.name), ''].map((name) => (
              <Choice key={name} name="who" value={name} current={who} onPick={setWho}>
                <span className="-ml-1">
                  <Avatar name={name} size={18} />
                </span>
                {name || 'Unassigned'}
              </Choice>
            ))}
          </Group>
          <Group legend="designs">
            {refOptions.length ? (
              refOptions.map((url) => (
                <Choice
                  key={url}
                  type="checkbox"
                  name="ref"
                  value={url}
                  current={refs}
                  onPick={(v) =>
                    setRefs((r) => (r.includes(v) ? r.filter((x) => x !== v) : [...r, v]))
                  }
                >
                  {designs.find((d) => d.url === url)?.name ?? urlPath(url).slice(0, 48)}
                </Choice>
              ))
            ) : (
              <span className="label">No designs yet. Add them on the Designs page.</span>
            )}
          </Group>
          {editing && (
            <p className="label">Last changed {new Date(editing.updatedAt).toLocaleString()}</p>
          )}
        </div>
        <div className="border-line flex flex-wrap gap-2 border-t px-4 py-3">
          {editing && (
            <button
              type="button"
              data-armed={armed}
              className="btn btn-danger"
              onClick={() => {
                if (!armed) return setArmed(true);
                removeTicket.mutate(editing.id);
                onClose();
              }}
            >
              {armed ? 'Click again to delete' : 'Delete'}
            </button>
          )}
          <span className="flex-1" />
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-pri">
            {editing ? 'Save changes' : 'Create ticket'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
