import {
  useEffect,
  useLayoutEffect,
  useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type FormEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { useSearchParams } from 'react-router';
import {
  useArtifact,
  useArtifacts,
  useCan,
  useCreateArtifact,
  useDeleteArtifact,
  useLinkArtifact,
  useNameOf,
  useTicketsQuietly,
  useUpdateArtifact,
} from '../api/queries';
import type {
  Artifact,
  ArtifactSummary,
  ArtifactTicket,
  ArtifactType,
  CreateArtifact,
  ListedArtifact,
  TextArtifactType,
  TicketSummary,
} from '../api/types';
import { ARTIFACT_TYPES, TEXT_ARTIFACT_TYPES } from '../api/types';
import { ArtifactContent, ContentSkeleton } from '../components/ArtifactLink';
import { Dialog } from '../components/Dialog';
import { isInvalid, type Invalid } from '../components/Field';
import { Avatar, ColumnIcon, Icon } from '../components/ui';
import {
  ARTIFACT_LABEL,
  MAX_CONTENT,
  authorOf,
  dayOf,
  guessType,
  isAgent,
  isArtifactType,
  isLink,
  isTextType,
  linkIn,
  suggestName,
  tableIn,
  toCreateArtifact,
} from '../lib/artifacts';
import { COLUMNS, columnOf } from '../lib/board';
import { editArtifact, useDrafts, type ArtifactEdit } from '../lib/drafts';
import { ago, cx, dateTime, plural } from '../lib/format';
import { useShortcut } from '../lib/shortcut';
import { toast } from '../lib/toast';
import { rem } from '../lib/scale';

/** How many rows the list starts with, and how many more "Show older" brings. */
const PAGE = 25;
/** How long a delete can be undone: forge's own is for good, so it is sent only after this. */
const UNDO_MS = 7000;
/** How long the side's card takes to go. */
const LEAVE_MS = 450;

const TYPE_LOOK: Record<ArtifactType, { many: string; color: string; icon: string }> = {
  plan: {
    many: 'Plans',
    color: 'var(--color-plan)',
    icon: 'M2 4.4l1.3 1.3L5.6 3M8.2 4.4H14M2 11.4l1.3 1.3L5.6 10M8.2 11.4H14',
  },
  design: {
    many: 'Designs',
    color: 'var(--artifact-design)',
    icon: 'M3.75 1.75h5.25L12.25 5v9.25h-8.5zM8.75 1.75V5.25h3.5M6 8.5h4M6 11h2.75',
  },
  data: {
    many: 'Data',
    color: 'var(--color-ok)',
    icon: 'M2.5 13.5h11M4.5 11V8M8 11V3M11.5 11V5.8',
  },
  link: {
    many: 'Links',
    color: 'var(--artifact-link)',
    icon: 'M6.67 8.67a3.33 3.33 0 0 0 5.03.36l2-2a3.33 3.33 0 0 0-4.71-4.71l-1.15 1.14M9.33 7.33a3.33 3.33 0 0 0-5.03-.36l-2 2a3.33 3.33 0 0 0 4.71 4.71l1.14-1.14',
  },
  image: {
    many: 'Images',
    color: 'var(--color-claude)',
    icon: 'M2.5 3h11v10h-11zM2.5 11l3-3 2.5 2.5 2-2 3.5 3M10.2 6h.1',
  },
};

/** An outline drawn from one path. */
function Glyph({ d, size = 14 }: { d: string; size?: number }) {
  return (
    <svg
      width={rem(size)}
      height={rem(size)}
      viewBox="0 0 16 16"
      aria-hidden
      className="block shrink-0"
    >
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="bg-panel2 text-muted rounded-[5px] px-1.5 py-0.5 font-sans text-micro font-medium">
      {children}
    </kbd>
  );
}
const dot = <span className="text-dim">·</span>;
const ICON_BTN =
  'text-muted hover:bg-panel2 hover:text-ink grid size-7.5 shrink-0 place-items-center rounded-md transition-colors';

// ---- the list ----

function Row({
  artifact,
  on,
  dim,
  fresh,
  showAuthor,
  delay,
  onPick,
}: {
  artifact: ArtifactSummary;
  on: boolean;
  dim: boolean;
  fresh: boolean;
  showAuthor: boolean;
  delay: number;
  onPick: () => void;
}) {
  const { color, icon } = TYPE_LOOK[artifact.type];
  const author: string = authorOf(artifact, useNameOf());
  return (
    <div className="art-rise" style={{ animationDelay: `${delay}ms` }}>
      <button
        type="button"
        aria-pressed={on}
        onClick={onPick}
        className={cx(
          'flex h-9.5 w-full min-w-0 items-center gap-3 rounded-lg pr-3 pl-2 text-left transition-[background-color,opacity] duration-150',
          on ? 'bg-panel2' : 'hover:bg-panel2/60',
          fresh && !on && 'art-fresh',
          dim && 'opacity-30',
        )}
      >
        <span
          title={ARTIFACT_LABEL[artifact.type]}
          className="grid size-7 shrink-0 place-items-center"
          style={{ color }}
        >
          <Glyph d={icon} size={17} />
          <span className="sr-only">{ARTIFACT_LABEL[artifact.type]}</span>
        </span>
        <span className="min-w-0 flex-1 truncate text-subtitle font-medium">{artifact.name}</span>
        {showAuthor && (
          <span
            title={isAgent(artifact) ? undefined : artifact.user_id}
            className="art-author text-muted flex w-33 shrink-0 items-center gap-2 text-body max-md:hidden"
          >
            {isAgent(artifact) ? (
              <span aria-hidden className="art-agent" />
            ) : (
              <Avatar name={artifact.user_id} label={author} size={18} />
            )}
            <span className="truncate">{author}</span>
          </span>
        )}
        <time
          dateTime={artifact.created}
          title={dateTime(artifact.created)}
          className="text-muted w-18.5 shrink-0 text-right text-caption whitespace-nowrap tabular-nums first-letter:uppercase"
        >
          {ago(artifact.created)}
        </time>
      </button>
    </div>
  );
}

const bar = (width: number, height: number, round = 'rounded-md') => (
  <span className={cx('orbit-sk', round)} style={{ width: rem(width), height: rem(height) }} />
);

/** A darker shimmer, for one that stands on a grey box: its own grey would not show there. */
const SK_ON_GREY = '[--color-panel2:color-mix(in_srgb,var(--color-ink)_9%,var(--color-bg))]';

/** The list before forge answers. */
function Skeleton() {
  return (
    <div role="status" aria-label="Loading artifacts" className="flex flex-col gap-3.5">
      {[
        [38, 318, 142],
        [58, 304, 472, 336],
        [56, 164, 158, 118],
      ].map(([day = 0, ...names]) => (
        <div key={day} className="art-group">
          <span className="pt-3.5">{bar(day, 11)}</span>
          <div className="flex flex-col gap-0.5">
            {names.map((width) => (
              <div key={width} className="flex h-9.5 items-center gap-3 pr-3 pl-2">
                <span className="grid w-7 place-items-center">{bar(17, 17)}</span>
                <span className="min-w-0 flex-1">{bar(width, 12)}</span>
                <span className="flex w-33 items-center gap-2 max-md:hidden">
                  {bar(18, 18, 'rounded-full')}
                  {bar(64, 11)}
                </span>
                <span className="flex w-18.5 justify-end">{bar(42, 10)}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---- an artifact's tickets ----

const TICKET_ROW_PX = 32;

function TicketLine({ ticket }: { ticket: ArtifactTicket }) {
  const column = columnOf(ticket);
  return (
    <>
      <ColumnIcon id={column} color={COLUMNS.find((c) => c.id === column)!.color} />
      <span className="text-muted shrink-0 font-mono text-micro font-medium">{ticket.key}</span>
      <span className="min-w-0 flex-1 truncate text-body">{ticket.title}</span>
    </>
  );
}

/** Finds tickets to attach the artifact to, or to take it off. */
function TicketPicker({
  tickets,
  attached,
  onToggle,
  onDone,
}: {
  tickets: TicketSummary[];
  attached: string[];
  onToggle: (ticket: TicketSummary) => void;
  onDone: () => void;
}) {
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const needle: string = q.trim().toLowerCase();
  const found: TicketSummary[] = tickets
    .filter((t) => `${t.key} ${t.title}`.toLowerCase().includes(needle))
    .sort((a, b) => b.created.localeCompare(a.created))
    .slice(0, 5);
  const active: number = Math.min(at, Math.max(0, found.length - 1));
  return (
    <>
      <div className="flex h-7 items-center gap-2">
        <input
          ref={focusOnce}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            const by: number | undefined = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            const ticket: TicketSummary | undefined = found[active];
            if (by) setAt(Math.max(0, Math.min(found.length - 1, active + by)));
            else if (e.key === 'Enter' && ticket) onToggle(ticket);
            else if (e.key === 'Escape') onDone();
            else return;
            e.preventDefault();
            // The field may be gone by the time the page's own keys hear of it: Escape would close the card.
            e.stopPropagation();
          }}
          placeholder="Find a ticket"
          aria-label="Find a ticket"
          autoComplete="off"
          className="placeholder:text-soft min-w-0 flex-1 bg-transparent text-body font-medium outline-none"
        />
        <button
          type="button"
          onClick={onDone}
          className="text-muted hover:bg-panel2 hover:text-ink -mr-1 h-6.5 rounded-md px-2 text-caption font-medium transition-colors"
        >
          Done
        </button>
      </div>
      <div className="-mx-2 h-40">
        {found.map((ticket, i) => {
          const on: boolean = attached.includes(ticket.id);
          return (
            <button
              key={ticket.id}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(ticket)}
              onPointerEnter={() => setAt(i)}
              className={cx(
                'flex h-8 w-full items-center gap-2 rounded-md pr-2.5 pl-2 text-left',
                i === active && 'bg-panel2',
              )}
            >
              <TicketLine ticket={ticket} />
              <Icon name="check" className={cx('text-claude shrink-0', !on && 'invisible')} />
            </button>
          );
        })}
        {!found.length && <p className="text-muted p-2 text-body">No ticket matches</p>}
      </div>
    </>
  );
}

/** The tickets before forge answers: their count and one ticket, each where it will stand. */
function TicketsSkeleton() {
  return (
    <div role="status" aria-label="Loading tickets">
      <div className="flex h-7 items-center justify-between pr-1">
        {bar(48, 12)}
        {bar(14, 14)}
      </div>
      <div className="ml-6 flex h-8 items-center gap-2 pl-1.5">
        {bar(14, 14, 'rounded-full')}
        {bar(40, 10)}
        {bar(210, 12)}
      </div>
    </div>
  );
}

/** The tickets that have the artifact, on a branch, and the way to change them. */
function Tickets({
  artifact,
  canChange,
  onHover,
  onShow,
}: {
  artifact: ListedArtifact;
  canChange: boolean;
  onHover: (ticketId?: string) => void;
  onShow: (ticket: ArtifactTicket) => void;
}) {
  const tickets: TicketSummary[] = useTicketsQuietly();
  const link = useLinkArtifact();
  const [picking, setPicking] = useState(false);
  const [hot, setHot] = useState<string>();
  const hover = (id?: string) => {
    setHot(id);
    onHover(id);
  };
  const on: ArtifactTicket[] = artifact.tickets;
  const attached: string[] = on.map(({ id }) => id);
  const change = (ticket: ArtifactTicket, attach: boolean) =>
    link.mutate({ artifactId: artifact.id, ticket, on: attach });

  if (picking)
    return (
      <TicketPicker
        tickets={tickets}
        attached={attached}
        onToggle={(ticket) => change(ticket, !attached.includes(ticket.id))}
        onDone={() => setPicking(false)}
      />
    );
  const twig = (i: number): string => {
    const y: number = i * TICKET_ROW_PX + TICKET_ROW_PX / 2;
    return `M 7 -4 L 7 ${y - 10} Q 7 ${y} 17 ${y} L 24 ${y}`;
  };
  return (
    <>
      <div className="flex h-7 items-center justify-between">
        <span className={cx('text-body font-medium', !on.length && 'text-muted')}>
          {on.length ? plural(on.length, 'ticket') : 'No tickets yet'}
        </span>
        {canChange && (
          <button
            type="button"
            onClick={() => {
              hover();
              setPicking(true);
            }}
            aria-label="Attach to a ticket"
            title="Attach to a ticket"
            className={cx(ICON_BTN, 'art-plus -mr-1')}
          >
            <Icon name="plus" size={12} />
          </button>
        )}
      </div>
      <div className="relative max-h-37 overflow-y-auto">
        <svg
          width={rem(26)}
          height={rem(on.length * TICKET_ROW_PX)}
          viewBox={`0 0 26 ${on.length * TICKET_ROW_PX}`}
          aria-hidden
          className="pointer-events-none absolute top-0 left-0 overflow-visible"
        >
          {on.map(({ id }, i) => (
            <path
              key={id}
              d={twig(i)}
              pathLength="1"
              className="art-twig"
              style={{ animationDelay: `${i * 70}ms` }}
            />
          ))}
          {on.map(({ id }, i) => (
            <path key={id} d={twig(i)} pathLength="1" className="art-trace" data-hot={hot === id} />
          ))}
        </svg>
        {on.map((ticket) => (
          <div
            key={ticket.id}
            onPointerEnter={() => hover(ticket.id)}
            onPointerLeave={() => hover()}
            className="group hover:bg-panel2/60 ml-6 flex h-8 items-center rounded-md transition-colors"
          >
            <button
              type="button"
              onClick={() => {
                hover();
                onShow(ticket);
              }}
              title={`Show everything on ${ticket.key}`}
              className="flex h-8 min-w-0 flex-1 items-center gap-2 pr-1 pl-1.5 text-left"
            >
              <TicketLine ticket={ticket} />
            </button>
            {canChange && (
              <button
                type="button"
                onClick={() => {
                  hover();
                  change(ticket, false);
                }}
                aria-label={`Detach from ${ticket.key}`}
                title="Detach"
                className="text-soft hover:text-bad hover:bg-bad/10 mr-1 grid size-6 shrink-0 place-items-center rounded-[5px] transition group-focus-within:opacity-100 group-hover:opacity-100 pointer-fine:opacity-0"
              >
                <Icon name="close" size={10} />
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

// ---- a new artifact ----

interface Draft {
  /** Undefined until it is typed: the text suggests one. */
  name?: string;
  text: string;
  /** Undefined until it is picked: the text tells. */
  type?: TextArtifactType;
  /** The dropped file's name, without its extension. */
  file?: string;
}
const NO_DRAFT: Draft = { text: '' };

interface Checked {
  type?: TextArtifactType;
  name: string;
  body: CreateArtifact | Invalid;
}

/** The draft as forge would get it: its type and name filled in from its text. */
function check(draft: Draft): Checked {
  const type: TextArtifactType | undefined = draft.type ?? guessType(draft.text);
  const name: string = draft.name ?? (suggestName(draft.text) || (draft.file ?? ''));
  // A design may be in words, so it is a link only when it surely is one.
  const link: boolean = type === 'link' || (type === 'design' && isLink(draft.text));
  const content: string = (link && linkIn(draft.text)) || draft.text;
  return { type, name, body: toCreateArtifact({ type: type ?? '', name, content }) };
}

/** What the composer says of the draft: what it looks like, and what is missing. */
function lineOf({ text }: Draft, { type, body }: Checked): string {
  if (!type || !text.trim()) return 'What should the factory work from?';
  const problems = isInvalid(body) ? body.problems : {};
  if (problems.content)
    return type === 'link' && !linkIn(text) ? 'That isn’t a web address yet' : problems.content;
  const rows: number = type === 'data' ? (tableIn(text)?.length ?? 0) - 1 : 0;
  const reads: string = {
    plan: 'Reads like a plan',
    design: isLink(text) ? 'A link to a design' : 'A design, in words',
    data: rows > 0 ? `A table, ${plural(rows, 'row')}` : 'Data',
    link: 'That’s a link',
  }[type];
  return problems.name ? `${reads}. ${problems.name}` : reads;
}

/** Out here, as a ref written inline runs on every render, and would take the focus from the name. */
const focusOnce = (el: HTMLElement | null) => el?.focus({ preventScroll: true });

function Composer({
  draft,
  setDraft,
  saving,
  onSave,
  onClose,
}: {
  draft: Draft;
  setDraft: (draft: Draft) => void;
  saving: boolean;
  onSave: (body: CreateArtifact) => void;
  onClose: () => void;
}) {
  const checked: Checked = check(draft);
  const { body } = checked;
  const ready: boolean = !isInvalid(body) && !saving;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (isInvalid(body) || saving) return;
    onSave(body);
  };
  return (
    // Escape and ⌘ Enter work from inside the fields; the buttons do the same.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          e.currentTarget.requestSubmit();
        }
      }}
      noValidate
      aria-label="New artifact"
      className="orbit-card orbit-card-new"
    >
      <div className="bg-panel relative flex flex-col gap-3 rounded-[14.5px] px-4.5 pt-4.5 pb-3.5">
        <div className="flex items-center gap-2">
          <input
            value={checked.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder="Name"
            aria-label="Name"
            maxLength={300}
            autoComplete="off"
            className="placeholder:text-soft min-w-0 flex-1 bg-transparent text-[18px]/6 font-semibold tracking-[-0.015em] outline-none"
          />
          <CloseButton onClose={onClose} />
        </div>
        <span aria-live="polite" className="orbit-shimmer art-line self-start text-caption">
          {lineOf(draft, checked)}
        </span>
        <textarea
          ref={focusOnce}
          value={draft.text}
          onChange={({ target: { value } }) =>
            setDraft({ ...draft, text: value, type: value.trim() ? draft.type : undefined })
          }
          placeholder="Paste a link, write Markdown, or drop a text file"
          aria-label="Content"
          spellCheck={false}
          className="placeholder:text-soft block h-65 w-full resize-none bg-transparent text-subtitle leading-relaxed outline-none"
        />
        <div className="border-line flex items-center gap-0.5 border-t pt-3">
          {TEXT_ARTIFACT_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={checked.type === type}
              onClick={() => setDraft({ ...draft, type })}
              className={cx(
                'inline-flex h-7 items-center gap-1.5 rounded-md pr-2 pl-1.5 text-caption font-medium transition-colors',
                checked.type === type
                  ? 'bg-claude/12 text-(--orbit-lead) dark:text-claude'
                  : 'text-muted hover:text-ink',
              )}
            >
              <Glyph d={TYPE_LOOK[type].icon} />
              {ARTIFACT_LABEL[type]}
            </button>
          ))}
          <button
            type="submit"
            disabled={!ready}
            aria-label="Add artifact"
            title="Add artifact"
            className="ml-auto grid size-8 place-items-center rounded-lg bg-(--orbit-lead) text-white transition hover:-translate-y-px disabled:translate-y-0 disabled:opacity-35"
          >
            <Glyph d="M8 13V3.5M3.5 8 8 3.5 12.5 8" />
          </button>
        </div>
        <div className="text-muted flex items-center gap-1.5 text-caption">
          <Kbd>⌘ Enter</Kbd>to add{dot}
          <Kbd>Esc</Kbd>to close
        </div>
      </div>
    </form>
  );
}

// ---- the side ----

/** Only where the card covers the list; elsewhere a click beside it closes it. */
function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label="Close"
      className={cx(ICON_BTN, 'lg:hidden')}
    >
      <Icon name="close" />
    </button>
  );
}

function Reader({
  artifact,
  onClose,
  onEdit,
  onDelete,
  children,
}: {
  artifact: ArtifactSummary;
  onClose: () => void;
  /** Left out for someone who cannot change artifacts, and for an image. */
  onEdit?: (artifact: Artifact) => void;
  /** Left out for someone who cannot delete artifacts. */
  onDelete?: () => void;
  children: ReactNode;
}) {
  const { data, isPending } = useArtifact(artifact.id);
  const author: string = authorOf(artifact, useNameOf());
  const loading: boolean = isPending;
  // A link is a card of its own, all there: no box round it, and nothing more to open.
  const linked: boolean = data ? isLink(data.content) : artifact.type === 'link';
  const [open, setOpen] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [artifact.id]);
  return (
    <section
      aria-label={artifact.name}
      aria-busy={loading}
      className="bg-panel flex max-h-full flex-col rounded-xl shadow-[var(--shadow-card),var(--shadow-lift)]"
    >
      <div className="flex items-start gap-2.5 pt-4.5 pr-3.5 pb-3.5 pl-5">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <h2
            className={cx(
              'text-[18px]/[1.3] font-semibold tracking-[-0.015em] [overflow-wrap:anywhere]',
              loading && 'orbit-sk self-start rounded-md text-transparent',
            )}
          >
            {artifact.name}
          </h2>
          <p
            title={isAgent(artifact) ? undefined : artifact.user_id}
            className={cx(
              'text-caption',
              loading ? 'orbit-sk self-start rounded-md text-transparent' : 'text-muted',
            )}
          >
            {author} · {ago(artifact.created)}
          </p>
        </div>
        <CloseButton onClose={onClose} />
      </div>
      {linked ? (
        <div className="mx-5 mb-3.5">
          {loading ? (
            <span className="orbit-sk h-16.5 rounded-lg" />
          ) : (
            <ArtifactContent id={artifact.id} />
          )}
        </div>
      ) : (
        <div className="bg-panel2/70 relative mx-5 mb-3.5 flex min-h-0 flex-col rounded-[10px]">
          <div
            ref={scroller}
            className={cx(
              'h-80 min-h-0 overflow-y-auto px-3.5 pt-3 pb-10 [scrollbar-gutter:stable]',
              loading && SK_ON_GREY,
            )}
          >
            {loading ? <ContentSkeleton /> : <ArtifactContent id={artifact.id} />}
          </div>
          {loading ? (
            <span
              className={cx(
                'orbit-sk absolute right-4 bottom-2.5 h-6.5 w-17 rounded-full',
                SK_ON_GREY,
              )}
            />
          ) : (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="bg-panel shadow-card absolute right-4 bottom-2.5 h-6.5 rounded-full px-3 text-caption font-medium"
            >
              Open ↗
            </button>
          )}
        </div>
      )}
      {open && (
        <Dialog
          title={artifact.name}
          onClose={() => setOpen(false)}
          className="orbit-sheet art-sheet"
        >
          <div className="min-h-0 flex-1 overflow-y-auto px-5.5 pt-5.5 pb-7">
            <ArtifactContent id={artifact.id} />
          </div>
        </Dialog>
      )}
      <div className="border-line mx-5 shrink-0 border-t pt-2.5 pb-3">
        {loading ? <TicketsSkeleton /> : children}
      </div>
      <div className="border-line text-muted mx-5 flex shrink-0 items-center gap-1.5 border-t pt-3 pb-3.5 text-caption whitespace-nowrap">
        {loading ? (
          <span className="flex h-4.5 items-center gap-1.5">
            <span className="flex items-center gap-1.5 max-lg:hidden">
              {bar(20, 18)}
              {bar(20, 18)}
              {bar(46, 10)}
              {bar(30, 18)}
              {bar(46, 10)}
            </span>
            {bar(24, 18)}
            {bar(50, 10)}
          </span>
        ) : (
          <>
            <span className="flex items-center gap-1.5 max-lg:hidden">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>to move{dot}
              <Kbd>Esc</Kbd>to close{(onEdit || onDelete) && dot}
            </span>
            {onEdit && data && (
              <button
                type="button"
                data-edit
                onClick={() => onEdit(data)}
                className="hover:text-ink flex items-center gap-1.5 transition-colors"
              >
                <Kbd>E</Kbd>to edit
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={onDelete}
                className="hover:text-bad flex items-center gap-1.5 transition-colors"
              >
                <Kbd>⌫</Kbd>to delete
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

// ---- an edit ----

const editOf = ({ name, content, modified }: Artifact): ArtifactEdit => ({
  name,
  text: content,
  modified,
});

/** Changes an artifact's name and content; its type stays, as forge does not change it. */
function Editor({
  artifact,
  edit,
  setEdit,
  onDone,
  onClose,
}: {
  artifact: ArtifactSummary;
  edit: ArtifactEdit;
  setEdit: (edit: ArtifactEdit) => void;
  onDone: () => void;
  onClose: () => void;
}) {
  const update = useUpdateArtifact();
  const { data } = useArtifact(artifact.id);
  const changed: boolean = edit.name !== data?.name || edit.text !== data.content;
  /** Someone else's version, which a save would replace. While saving, it is this very edit. */
  const newer: Artifact | undefined =
    data && data.modified !== edit.modified && !update.isPending ? data : undefined;
  const body = toCreateArtifact({ type: artifact.type, name: edit.name, content: edit.text });
  const problem: string | undefined = isInvalid(body)
    ? (body.problems.name ?? body.problems.content)
    : undefined;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (isInvalid(body) || update.isPending || newer) return;
    if (!changed) return onDone();
    const { name, content } = body;
    update.mutate({ id: artifact.id, body: { name, content }, edit });
  };
  return (
    // Escape and ⌘ Enter work from inside the fields; the buttons do the same.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          // NOTE: the field is gone by the time the page's own keys hear of it: they would close the card.
          e.stopPropagation();
          if (changed) onClose();
          else onDone();
        }
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          e.currentTarget.requestSubmit();
        }
      }}
      noValidate
      aria-label={`Edit ${artifact.name}`}
      className="bg-panel flex max-h-full flex-col gap-3 rounded-xl px-5 pt-4.5 pb-3.5 shadow-[var(--shadow-card),var(--shadow-lift)]"
    >
      <div className="flex items-center gap-2">
        <input
          value={edit.name}
          // NOTE: the editor closes once it is saved, so nothing is added meanwhile.
          readOnly={update.isPending}
          onChange={(e) => setEdit({ ...edit, name: e.target.value })}
          placeholder="Name"
          aria-label="Name"
          maxLength={300}
          autoComplete="off"
          className="placeholder:text-soft min-w-0 flex-1 bg-transparent text-[18px]/6 font-semibold tracking-[-0.015em] outline-none"
        />
        <CloseButton onClose={onClose} />
      </div>
      <textarea
        ref={focusOnce}
        value={edit.text}
        readOnly={update.isPending}
        onChange={(e) => setEdit({ ...edit, text: e.target.value })}
        aria-label="Content"
        spellCheck={false}
        className="bg-panel2/70 block h-80 min-h-0 w-full resize-none rounded-[10px] px-3.5 py-3 font-mono text-caption leading-relaxed outline-none"
      />
      {newer && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-caption">
          <p className="mr-auto">This changed since you started. Saving yours replaces it.</p>
          <button type="button" className="btn btn-sm" onClick={() => setEdit(editOf(newer))}>
            Take the new one
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setEdit({ ...edit, modified: newer.modified })}
          >
            Keep mine
          </button>
        </div>
      )}
      <div className="border-line flex items-center gap-2 border-t pt-3">
        <p role="alert" className="text-bad mr-auto text-caption">
          {problem}
        </p>
        <button type="button" className="btn btn-sm" onClick={onDone} disabled={update.isPending}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn btn-sm btn-pri"
          disabled={isInvalid(body) || update.isPending || !!newer}
        >
          {update.isPending ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}

// ---- the page ----

interface Removal {
  /** The newest one that can still be undone. */
  last?: ArtifactSummary;
  isGone: (id: string) => boolean;
  remove: (artifact: ArtifactSummary) => void;
  undo: () => void;
}

/** Deletes that can be undone: the row goes at once, forge hears of it once its own time is up. */
function useRemoval(): Removal {
  const { mutateAsync } = useDeleteArtifact();
  const [waiting, setWaiting] = useState<readonly ArtifactSummary[]>([]);
  const [gone, setGone] = useState<readonly string[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const last: ArtifactSummary | undefined = waiting.at(-1);
  const back = (id: string) => setGone((ids) => ids.filter((x) => x !== id));
  const stopWaiting = (id: string) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setWaiting((all) => all.filter((a) => a.id !== id));
  };

  const send = async (id: string): Promise<void> => {
    stopWaiting(id);
    // NOTE: awaited, as the callbacks of `mutate` run for the latest delete only.
    try {
      await mutateAsync(id);
    } catch {
      // NOTE: the mutation's own toast says why.
      back(id);
    }
  };
  // Leaving the page is no undo. Closing the tab is: the artifact then stays.
  const sendAll = useEffectEvent(() => [...timers.current.keys()].forEach((id) => void send(id)));
  useEffect(() => () => sendAll(), []);

  return {
    last,
    isGone: (id) => gone.includes(id),
    remove: (artifact) => {
      const { id } = artifact;
      setGone((ids) => [...ids, id]);
      setWaiting((all) => [...all, artifact]);
      timers.current.set(
        id,
        setTimeout(() => void send(id), UNDO_MS),
      );
    },
    undo: () => {
      if (!last) return;
      stopWaiting(last.id);
      back(last.id);
    },
  };
}

type Side = { show: 'new' } | { show: 'artifact'; id: string };

const isBlank = ({ text }: Draft): boolean => !text.trim();
/** The file's text; nothing for a folder, or a file the browser may not read. */
async function textIn(file: File): Promise<string | undefined> {
  try {
    const text: string = await file.text();

    return text;
  } catch {
    return undefined;
  }
}

const hasFiles = (e: DragEvent): boolean => e.dataTransfer.types.includes('Files');

export function Component() {
  const [params, setParams] = useSearchParams();
  const typeParam: string | null = params.get('type');
  const type: ArtifactType | undefined = isArtifactType(typeParam) ? typeParam : undefined;
  const canWrite: boolean = useCan('artifacts:write');
  const canDelete: boolean = useCan('artifacts:delete');
  const nameOf = useNameOf();
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const linkedId: string | null = params.get('id');
  const [side, setSide] = useState<Side | undefined>(
    linkedId ? { show: 'artifact', id: linkedId } : undefined,
  );
  const [leaving, setLeaving] = useState(false);
  const [draft, setDraft] = useState<Draft>(NO_DRAFT);
  const [fresh, setFresh] = useState<string>();
  const [hotTicket, setHotTicket] = useState<string>();
  const { artifacts: edits } = useDrafts();
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const leave = useRef<ReturnType<typeof setTimeout>>(undefined);
  const removal: Removal = useRemoval();
  // Here, not in the composer: a save goes on when that is closed.
  const create = useCreateArtifact();

  const { data, error, isPending, isFetching } = useArtifacts();
  const all: ListedArtifact[] = (data ?? []).filter((a) => !removal.isGone(a.id));
  const needle: string = q.trim().toLowerCase();
  const keysOf = ({ tickets }: ListedArtifact): string => tickets.map(({ key }) => key).join(' ');

  const matching: ListedArtifact[] = all.filter(
    (a) =>
      (!type || a.type === type) &&
      (!needle ||
        `${a.name} ${authorOf(a, nameOf)} ${a.user_id} ${keysOf(a)}`
          .toLowerCase()
          .includes(needle)),
  );
  const shown: ListedArtifact[] = matching.slice(0, limit);
  const days = new Map<string, ListedArtifact[]>();
  for (const a of shown) days.set(dayOf(a.created), [...(days.get(dayOf(a.created)) ?? []), a]);
  const read: ListedArtifact | undefined =
    side?.show === 'artifact' ? all.find((a) => a.id === side.id) : undefined;
  const edit: ArtifactEdit | undefined = read && edits[read.id];
  const open: boolean = !leaving && (side?.show === 'new' || !!read);
  const picked: string | undefined = open ? read?.id : undefined;

  /** The URL names the artifact a link came for, only until another one or none is open. */
  const forgetLink = () => {
    if (!linkedId) return;
    setParams(
      (now) => {
        const next: URLSearchParams = new URLSearchParams(now);
        next.delete('id');
        return next;
      },
      { replace: true },
    );
  };
  const show = (next: Side) => {
    forgetLink();
    clearTimeout(leave.current);
    setLeaving(false);
    setSide(next);
  };
  const close = () => {
    if (!open) return;
    forgetLink();
    setHotTicket(undefined);
    setLeaving(true);
    leave.current = setTimeout(() => {
      setSide(undefined);
      setLeaving(false);
    }, LEAVE_MS);
  };
  // The type lives in the URL, so a view can be linked to.
  const pickType = (next?: ArtifactType) => {
    setParams(next ? { type: next } : {}, { replace: true });
    setLimit(PAGE);
  };
  const find = (text: string) => {
    setQ(text);
    setLimit(PAGE);
  };
  const remove = () => {
    if (!read || !open || !canDelete || edit) return;
    // Forge refuses it too (409), but only once the time to undo is up.
    const count: number = read.tickets.length;
    if (count) return toast(`Detach it from its ${plural(count, 'ticket')} first, then delete it.`);
    const i: number = shown.findIndex((a) => a.id === read.id);
    const next: ArtifactSummary | undefined = shown[i + 1] ?? shown[i - 1];
    removal.remove(read);
    if (next) show({ show: 'artifact', id: next.id });
    else close();
  };
  const startEdit = (artifact: Artifact) => editArtifact(artifact.id, editOf(artifact));
  const move = (by: number) => {
    if (side?.show === 'new' || !matching.length) return;
    const i: number = matching.findIndex((a) => a.id === picked);
    const to: number = i < 0 ? 0 : Math.max(0, Math.min(matching.length - 1, i + by));
    if (to >= limit) setLimit(limit + PAGE);
    show({ show: 'artifact', id: matching[to]!.id });
  };

  useShortcut('n', () => canWrite && show({ show: 'new' }));
  // NOTE: the card's own button knows whether the content is in, and whether they may change it.
  useShortcut('e', () => document.querySelector<HTMLElement>('[data-edit]')?.click());
  useShortcut('/', () => search.current?.focus());
  useShortcut('escape', close);
  useShortcut('arrowdown', () => move(1));
  useShortcut('arrowup', () => move(-1));
  // A held key must not go on through the list.
  useShortcut('backspace', (e) => !e.repeat && remove());
  useShortcut('delete', (e) => !e.repeat && remove());

  // NOTE: not while forge is asked again: an artifact made since is not in the list from before.
  const isLost: boolean =
    !!linkedId && !!data && !isFetching && !error && !data.some((a) => a.id === linkedId);
  const onLost = useEffectEvent(() => {
    toast('That artifact was not found. It may have been deleted.');
    forgetLink();
  });
  useEffect(() => {
    if (isLost) onLost();
  }, [isLost]);

  useEffect(() => {
    if (picked)
      list.current?.querySelector(`[aria-pressed='true']`)?.scrollIntoView?.({ block: 'nearest' });
  }, [picked]);

  /** What is on the page by the time a file is read or a save comes back. */
  // NOTE: set as the page changes, not after it is painted: a second file must see the first one's text.
  const now = useRef({ draft, composing: false });
  useLayoutEffect(() => {
    now.current = { draft, composing: side?.show === 'new' && !leaving };
  });
  const save = (body: CreateArtifact) =>
    create.mutate(body, {
      onSuccess: ({ id }) => {
        setFresh(id);
        if (now.current.draft !== draft) {
          if (!isBlank(now.current.draft)) toast('Added. What you wrote since is not saved yet.');
          return;
        }
        setDraft(NO_DRAFT);
        if (!now.current.composing) return;
        pickType();
        find('');
        show({ show: 'artifact', id });
      },
    });
  const take = async (file: File) => {
    if (file.size > MAX_CONTENT) return toast('Forge takes up to 1 MB of content.');
    const text: string | undefined = await textIn(file);
    if (text === undefined) return toast('That could not be read. Drop one text file, no folder.');
    if (text.includes('\0'))
      return toast(
        'Only text can be added here. For an image or another file, paste a link to it.',
      );
    show({ show: 'new' });
    if (!isBlank(now.current.draft))
      return toast('Your draft already has text, so the file was left out.');
    setDraft({ ...now.current.draft, text, file: file.name.replace(/\.[^.]+$/, '') });
  };
  /** A click on nothing closes the card. */
  const pressed = ({ target, nativeEvent }: PointerEvent) => {
    if (!(target instanceof Element) || target.closest('.art-side,button,input,label,a')) return;
    const onScrollbar: boolean =
      target === list.current && nativeEvent.offsetX >= list.current.clientWidth;
    if (!onScrollbar) close();
  };

  const noun: string = type ? TYPE_LOOK[type].many.toLowerCase() : 'artifacts';
  const vars: Record<`--${string}`, string> = {
    '--side': open ? rem(420) : '0px',
    '--gap': open ? rem(32) : '0px',
    '--card': rem(420),
  };
  return (
    <div
      onPointerDown={pressed}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        if (canWrite && side?.show !== 'new') show({ show: 'new' });
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        const file: File | undefined = e.dataTransfer.files[0];
        if (file && canWrite) void take(file);
      }}
      // Clipped: the side's card is at its full width before the list has made room for it.
      className="flex h-[calc(100dvh-1.5rem)] flex-col gap-5.5 overflow-x-clip px-6 pt-6 max-sm:h-[calc(100dvh-5rem)] max-sm:px-3"
    >
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h1 className="text-display font-bold">Artifacts</h1>
        <div className="flex flex-wrap items-center gap-3">
          <label className="bg-panel2 text-muted flex h-8.5 w-47.5 items-center gap-2 rounded-[7px] pr-2 pl-2.5">
            <Icon name="search" size={13} />
            <input
              ref={search}
              value={q}
              onChange={(e) => find(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Escape') return;
                e.stopPropagation();
                find('');
                e.currentTarget.blur();
              }}
              placeholder="Search"
              aria-label="Search artifacts"
              className="text-ink placeholder:text-soft min-w-0 flex-1 bg-transparent text-body outline-none"
            />
            <kbd className="bg-bg rounded-[5px] px-1.5 py-0.5 font-sans text-micro font-medium">
              /
            </kbd>
          </label>
          <div role="group" aria-label="Type" className="bg-panel2 flex rounded-[7px] p-[3px]">
            {([undefined, ...ARTIFACT_TYPES] as const).map((t) => (
              <button
                key={t ?? 'all'}
                type="button"
                aria-pressed={type === t}
                onClick={() => pickType(t)}
                className={cx(
                  'h-7 rounded-[5px] px-2.75 text-caption font-medium transition-[background-color,color,box-shadow] duration-200 max-sm:px-2',
                  type === t ? 'bg-bg text-ink shadow-card' : 'text-muted hover:text-ink',
                )}
              >
                {t ? TYPE_LOOK[t].many : 'All'}
              </button>
            ))}
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={() => show({ show: 'new' })}
              className="art-plus bg-ink text-bg inline-flex h-8.5 items-center gap-2 rounded-md pr-2 pl-2.75 text-body font-medium whitespace-nowrap transition-opacity hover:opacity-85"
            >
              <Icon name="plus" size={12} />
              New artifact
              <kbd className="bg-bg/15 text-bg/80 rounded-[5px] px-1.5 py-0.5 font-sans text-micro font-medium">
                N
              </kbd>
            </button>
          )}
        </div>
      </header>

      <div className="art-body" style={vars as CSSProperties}>
        <div
          ref={list}
          aria-label="Artifacts"
          role="region"
          className="relative flex min-h-0 min-w-0 flex-col gap-3.5 overflow-y-auto pb-15"
        >
          {isPending && <Skeleton />}
          {error && <p className="text-bad text-body">{error.message}</p>}
          {[...days].map(([day, artifacts]) => (
            <section key={day} aria-label={day} className="art-group">
              <h2 className="text-muted pt-2.5 text-caption">{day}</h2>
              <div className="flex min-w-0 flex-col gap-0.5">
                {artifacts.map((a) => (
                  <Row
                    key={a.id}
                    artifact={a}
                    on={a.id === picked}
                    dim={!!hotTicket && !a.tickets.some(({ id }) => id === hotTicket)}
                    fresh={a.id === fresh}
                    showAuthor={side?.show !== 'new' && !read}
                    delay={Math.min(400, shown.indexOf(a) * 35)}
                    onPick={() => show({ show: 'artifact', id: a.id })}
                  />
                ))}
              </div>
            </section>
          ))}
          {matching.length > limit && (
            <div className="art-group">
              <button
                type="button"
                onClick={() => setLimit(limit + PAGE)}
                className="text-muted hover:bg-panel2/60 flex h-9.5 items-center gap-3 rounded-lg pr-3 pl-2 text-body font-medium transition-colors sm:col-start-2"
              >
                <span className="grid size-7 place-items-center">
                  <Glyph d="M8 3v10M4 9l4 4 4-4" />
                </span>
                Show older
              </button>
            </div>
          )}
          {data && !matching.length && (
            <p className="text-muted pt-3 text-subtitle sm:pl-25">
              {needle ? `No ${noun} match “${q.trim()}”` : `No ${noun} yet`}
            </p>
          )}
        </div>

        {(side?.show === 'new' || read) && (
          <div className="relative min-w-0">
            <div className={cx('art-side', leaving && 'art-leaving')} inert={leaving}>
              {read && edit ? (
                <Editor
                  key={read.id}
                  artifact={read}
                  edit={edit}
                  setEdit={(next) => editArtifact(read.id, next)}
                  onDone={() => editArtifact(read.id)}
                  onClose={close}
                />
              ) : read ? (
                <Reader
                  artifact={read}
                  onClose={close}
                  onEdit={canWrite && isTextType(read.type) ? startEdit : undefined}
                  onDelete={canDelete ? remove : undefined}
                >
                  <Tickets
                    key={read.id}
                    artifact={read}
                    canChange={canWrite}
                    onHover={setHotTicket}
                    onShow={({ key }) => {
                      pickType();
                      find(key);
                    }}
                  />
                </Reader>
              ) : (
                <Composer
                  draft={draft}
                  setDraft={setDraft}
                  onClose={close}
                  saving={create.isPending}
                  onSave={save}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {removal.last && (
        <div
          role="status"
          className="bg-panel animate-pop fixed bottom-6.5 left-1/2 z-40 flex h-11.5 max-w-[min(520px,92vw)] -translate-x-1/2 items-center gap-3.5 rounded-[10px] pr-1.75 pl-4 text-body shadow-[var(--shadow-card),var(--shadow-lift-lg)] max-sm:bottom-19"
        >
          <span className="truncate">Deleted “{removal.last.name}”</span>
          <button
            type="button"
            onClick={() => {
              const id: string | undefined = removal.last?.id;
              removal.undo();
              if (id) show({ show: 'artifact', id });
            }}
            className="bg-ink text-bg h-8 shrink-0 rounded-md px-3 font-medium transition-opacity hover:opacity-85"
          >
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
