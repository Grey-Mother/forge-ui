import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useList, useRemove, useSave, useUpdate } from '../api/queries';
import type { PlanComment, Ticket } from '../api/types';
import { planCost, ticketKey, topOrder } from '../lib/board';
import { ago, cx, newId, plural } from '../lib/format';
import { planQuotes, toQuote } from '../lib/markdown';
import { setPref, usePref } from '../lib/prefs';
import { toast } from '../lib/toast';
import { Dialog } from './Dialog';
import { MdLink } from './Markdown';
import { Avatar, Icon } from './ui';

// ---- the plan, with every line commentable ----

interface PlanDoc {
  source: string;
  /** Quotes of lines that have an open comment. */
  marked: Set<string>;
  selected: string | null;
  select: (quote: string) => void;
}
const PlanDocContext = createContext<PlanDoc | null>(null);

type BlockTag = 'p' | 'li' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'pre';
type HastNode = NonNullable<ExtraProps['node']>;

function quoteOf(source: string, node: HastNode | undefined) {
  if (!node?.position) return '';
  const start = node.position.start.offset ?? 0;
  let end = node.position.end.offset ?? start;
  // A list item's quote stops where its nested list starts.
  const nested = node.children.find(
    (c) => c.type === 'element' && (c.tagName === 'ul' || c.tagName === 'ol'),
  );
  if (node.tagName === 'li' && nested?.position?.start.offset) end = nested.position.start.offset;
  const text = source.slice(start, end);
  return toQuote(
    node.tagName === 'pre'
      ? text.replace(/^\s*```[^\n]*\n?/, '').replace(/\n?\s*```\s*$/, '')
      : text,
  );
}

function Block({
  tag: Tag,
  node,
  children,
}: {
  tag: BlockTag;
  node?: HastNode;
  children?: ReactNode;
}) {
  const doc = useContext(PlanDocContext)!;
  const quote = quoteOf(doc.source, node);
  const Wrapper = Tag === 'pre' ? 'div' : Tag;
  return (
    // The whole line is a click target for the mouse; the button inside is the keyboard's way in.
    <Wrapper
      className="blk"
      data-quote={quote}
      data-has={doc.marked.has(quote)}
      data-selected={doc.selected === quote}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a') || getSelection()?.toString()) return;
        e.stopPropagation();
        doc.select(quote);
      }}
    >
      {Tag === 'pre' ? <pre>{children}</pre> : children}
      <button
        type="button"
        className="blk-btn"
        aria-label="Comment on this line"
        aria-pressed={doc.selected === quote}
      >
        <Icon name="comment" size={13} />
      </button>
    </Wrapper>
  );
}

const block = (tag: BlockTag) =>
  function PlanBlock({ node, children }: { children?: ReactNode } & ExtraProps) {
    return (
      <Block tag={tag} node={node}>
        {children}
      </Block>
    );
  };

const PLAN_COMPONENTS: Components = {
  p: block('p'),
  li: block('li'),
  h1: block('h1'),
  h2: block('h2'),
  h3: block('h3'),
  h4: block('h4'),
  h5: block('h5'),
  h6: block('h6'),
  pre: block('pre'),
  a: MdLink,
};
const PLUGINS = [remarkGfm];

// ---- the rail: checks, design update, comments ----

function Verdict({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span
      className={cx(
        'rounded px-1.5 py-0.5 font-mono text-[10px] font-medium',
        ok ? 'text-ok bg-ok/12' : 'text-bad bg-bad/12',
      )}
    >
      {children}
    </span>
  );
}

function Fold({
  open,
  summary,
  children,
}: {
  open?: boolean;
  summary: ReactNode;
  children: ReactNode;
}) {
  return (
    <details open={open} className="bg-panel shadow-card rounded-lg px-2.5 py-2">
      <summary className="flex cursor-pointer items-center gap-2 text-[13px] font-medium">
        {summary}
      </summary>
      {children}
    </details>
  );
}

function Checks({ ticket }: { ticket: Ticket }) {
  const checks = ticket.planChecks ?? [];
  if (!checks.length) return null;
  const cost = planCost(ticket);
  return (
    <>
      <h3 className="label">
        checks · {checks.filter((c) => c.pass).length} of {checks.length} pass
        {cost && ` · ≈ ${cost} to build`}
      </h3>
      {checks.map((c) => (
        <Fold
          key={c.name}
          open={!c.pass || /cost/i.test(c.name)}
          summary={
            <>
              <Verdict ok={c.pass}>{c.pass ? 'PASS' : 'CHANGES'}</Verdict>
              {c.name}
            </>
          }
        >
          <p className="text-muted mt-1.5 text-[12.5px] whitespace-pre-wrap [overflow-wrap:anywhere]">
            {c.notes || 'No notes.'}
          </p>
        </Fold>
      ))}
    </>
  );
}

function CommentCard({
  comment,
  anchored,
  onJump,
}: {
  comment: PlanComment;
  anchored: boolean;
  onJump: () => void;
}) {
  const update = useUpdate('planComments');
  const remove = useRemove('planComments');
  const [armed, setArmed] = useState(false);
  return (
    <li
      className={cx(
        'bg-panel shadow-card grid gap-1.5 rounded-lg px-3 py-2.5 text-[13.5px]',
        comment.resolved && 'opacity-50',
      )}
    >
      {comment.quote && (
        <button
          type="button"
          onClick={onJump}
          disabled={!anchored}
          title={anchored ? 'Show this line in the plan' : undefined}
          className="border-claude text-muted line-clamp-2 border-l-2 pl-2 text-left text-xs"
        >
          {comment.quote}
        </button>
      )}
      <div className="label flex items-center gap-1.5">
        <Avatar name={comment.by} />
        <b className="text-ink font-sans text-[12.5px] font-medium">{comment.by || 'Someone'}</b>
        <span>
          {ago(comment.at)}
          {comment.quote && !anchored && ' · earlier version'}
        </span>
        <button
          type="button"
          className="hover:text-ink ml-auto rounded px-1"
          onClick={() => update.mutate({ id: comment.id, patch: { resolved: !comment.resolved } })}
        >
          {comment.resolved ? 'Reopen' : 'Resolve'}
        </button>
        <button
          type="button"
          className="hover:text-ink rounded px-1"
          onClick={() => (armed ? remove.mutate(comment.id) : setArmed(true))}
        >
          {armed ? 'Sure?' : 'Delete'}
        </button>
      </div>
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{comment.text}</p>
    </li>
  );
}

export function PlanDialog({ ticketId, onClose }: { ticketId: string; onClose: () => void }) {
  const ticket = useList('tickets').find((t) => t.id === ticketId);
  return ticket ? <PlanView ticket={ticket} onClose={onClose} /> : null;
}

function PlanView({ ticket, onClose }: { ticket: Ticket; onClose: () => void }) {
  const tickets = useList('tickets');
  const people = useList('people');
  const allComments = useList('planComments');
  const updateTicket = useUpdate('tickets');
  const saveComment = useSave('planComments');
  const me = usePref('me');
  const docRef = useRef<HTMLElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<string | null>(null); // the plan as text, while editing it

  const plan = ticket.plan ?? '';
  const running = ticket.planState === 'running';
  const comments = allComments.filter((c) => c.ticket === ticket.id).sort((a, b) => a.at - b.at);
  const open = comments.filter((c) => !c.resolved);
  const quotes = new Set(planQuotes(plan));
  const key = ticketKey(ticket);

  const send = () => {
    const body = text.trim();
    if (!body) return;
    if (!me) return toast("Pick your name next to 'commenting as' first.");
    saveComment.mutate({
      id: newId('c'),
      ticket: ticket.id,
      quote: selected ?? '',
      text: body.slice(0, 2000),
      by: me,
      at: Date.now(),
      resolved: false,
    });
    setText('');
    setSelected(null);
  };

  const jump = (quote: string) => {
    setSelected(quote);
    docRef.current
      ?.querySelector(`[data-quote="${CSS.escape(quote)}"]`)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const toggleEdit = () => {
    if (draft === null) return setDraft(plan);
    const next = draft.trim().slice(0, 20000);
    if (next !== plan)
      updateTicket.mutate({
        id: ticket.id,
        patch: { plan: next, planState: 'ready', updatedAt: Date.now() },
      });
    setDraft(null);
  };

  const approve = () => {
    // Approving queues the ticket at the top of Build, without Claude: /forge picks it up from there.
    updateTicket.mutate({
      id: ticket.id,
      patch: {
        col: 'doing',
        order: topOrder(tickets, 'doing'),
        approved: true,
        claude: false,
        updatedAt: Date.now(),
      },
    });
    toast(`${key || 'Ticket'} approved and queued in Build.`);
    onClose();
  };

  const state = running
    ? 'The plan agent is writing…'
    : ticket.planState === 'failed'
      ? 'Planning failed.'
      : ticket.approved && ticket.col !== 'plan'
        ? 'Approved'
        : ticket.planChecks?.some((c) => !c.pass)
          ? 'Some checks still want changes: read them before approving'
          : open.length
            ? `${plural(open.length, 'open comment')}: the build agent reads them`
            : '';

  return (
    <Dialog
      title={`${key ? `${key} · ` : ''}${ticket.title}`}
      onClose={onClose}
      className="w-[min(1100px,96vw)]"
      header={
        <label className="label flex items-center gap-1.5 whitespace-nowrap">
          commenting as
          <select
            value={me}
            onChange={(e) => setPref('me', e.target.value)}
            className="bg-panel2 text-ink rounded-md px-1.5 py-1 font-mono text-xs"
          >
            <option value="">pick your name</option>
            {people.map((p) => (
              <option key={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
      }
    >
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-auto md:h-[min(72vh,760px)] md:grid-cols-[minmax(0,1fr)_320px] md:overflow-hidden">
        {draft !== null ? (
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="Plan text"
            maxLength={20000}
            autoFocus
            className="border-line min-h-[50vh] resize-none bg-transparent px-7 py-6 font-mono text-[13px] leading-relaxed outline-none md:border-r"
          />
        ) : (
          <article
            ref={docRef}
            aria-label="Plan"
            className="border-line py-6 pr-10 pl-7 md:overflow-auto md:border-r"
          >
            {plan ? (
              <PlanDocContext
                value={{
                  source: plan,
                  marked: new Set(open.map((c) => c.quote)),
                  selected,
                  select: (q) => setSelected((s) => (s === q ? null : q)),
                }}
              >
                <div className="md max-w-[72ch]">
                  <ReactMarkdown remarkPlugins={PLUGINS} components={PLAN_COMPONENTS}>
                    {plan}
                  </ReactMarkdown>
                </div>
              </PlanDocContext>
            ) : (
              <p className="label">
                {running
                  ? 'The plan agent is writing the plan…'
                  : 'No plan yet. The plan agent drafts one when the ticket reaches the plan station; you can also write it with Edit as text.'}
              </p>
            )}
          </article>
        )}
        <aside
          aria-label="Checks and comments"
          className="bg-panel2/50 flex flex-col gap-2.5 p-3.5 md:overflow-auto"
        >
          <Checks ticket={ticket} />
          {ticket.designUpdate && (
            <>
              <h3 className="label">
                design update ·{' '}
                {ticket.designApplied ? 'applied' : 'apply to the design after the PR merges'}
              </h3>
              <Fold
                open
                summary={
                  <>
                    <Verdict ok={!!ticket.designApplied}>
                      {ticket.designApplied ? 'APPLIED' : 'PENDING'}
                    </Verdict>
                    Changes to the design
                  </>
                }
              >
                <div className="md mt-1.5 max-h-72 overflow-auto !text-[12.5px]">
                  <ReactMarkdown remarkPlugins={PLUGINS}>{ticket.designUpdate}</ReactMarkdown>
                </div>
                {!ticket.designApplied && (
                  <button
                    type="button"
                    className="btn btn-sm mt-2"
                    onClick={() =>
                      updateTicket.mutate({
                        id: ticket.id,
                        patch: { designApplied: true, updatedAt: Date.now() },
                      })
                    }
                  >
                    Mark applied
                  </button>
                )}
              </Fold>
            </>
          )}
          <h3 className="label">
            {comments.length ? `comments · ${open.length} open` : 'comments'}
          </h3>
          <div className="grid gap-1.5">
            {selected && (
              <q className="border-claude text-muted line-clamp-2 border-l-2 pl-2 text-xs [quotes:none]">
                {selected}
              </q>
            )}
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && send()}
              placeholder={
                selected
                  ? 'Comment on this line…'
                  : 'Comment on the whole plan, or click a line to comment on it…'
              }
              aria-label="Comment"
              maxLength={2000}
              className="field bg-panel min-h-20 resize-y"
            />
            <div className="flex justify-end gap-1.5">
              {selected && (
                <button type="button" className="btn btn-sm" onClick={() => setSelected(null)}>
                  Clear line
                </button>
              )}
              <button type="button" className="btn btn-sm btn-pri" onClick={send}>
                Comment
              </button>
            </div>
          </div>
          {comments.length ? (
            <ul className="grid gap-2.5">
              {[...open, ...comments.filter((c) => c.resolved)].map((c) => (
                <CommentCard
                  key={c.id}
                  comment={c}
                  anchored={quotes.has(c.quote)}
                  onJump={() => jump(c.quote)}
                />
              ))}
            </ul>
          ) : (
            <p className="label">
              No comments yet. Approve as is, or leave notes for the build agent.
            </p>
          )}
        </aside>
      </div>
      <div className="border-line flex flex-wrap items-center gap-2 border-t px-4 py-3">
        {!running && (
          <button type="button" className="btn" onClick={toggleEdit}>
            {draft === null ? 'Edit as text' : 'Save text'}
          </button>
        )}
        <span role="status" className="text-claude font-mono text-[11px]">
          {state}
        </span>
        <span className="flex-1" />
        {ticket.col === 'plan' && (
          <button
            type="button"
            className="btn btn-pri"
            disabled={running || !plan || draft !== null}
            onClick={approve}
          >
            Approve → Build
          </button>
        )}
      </div>
    </Dialog>
  );
}
