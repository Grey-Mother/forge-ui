import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { Link } from 'react-router';
import { usePipeline, useTicketsQuietly } from '../api/queries';
import type { Pipeline } from '../api/types';
import { Dialog } from '../components/Dialog';
import { Markdown } from '../components/Markdown';
import { NewTicketDialog } from '../components/NewTicketDialog';
import { Icon, PageHeader } from '../components/ui';
import {
  changesOf,
  grouped,
  isOff,
  loopsOf,
  move,
  nameOf,
  roleAt,
  ticketOf,
  undo,
  type Change,
  type Loop,
  type Loops,
  type Member,
  type Role,
} from '../lib/agentsDraft';
import { cx, plural } from '../lib/format';
import { STATION_LABEL } from '../lib/pipeline';

const ROLE: Record<Role, string> = {
  work: 'does the work',
  check: 'checks the work, can send it back',
  advise: 'advises, never blocks',
};

const loopName = (key: Loop): string => `${STATION_LABEL[key]} loop`;
const onCount = (members: Member[]): number => members.filter((m) => m.on).length;

/** How many check-and-fix rounds a run of the loop gets, when a check that is on can send work back. */
export function roundsOf(members: Member[], maxRounds: number): string | undefined {
  if (!members.some((m) => m.role === 'check' && m.on)) return undefined;
  return maxRounds > 1 ? `up to ${maxRounds} rounds` : 'one round';
}

const DRAFT_KEY = 'forge-ui:agents-draft';

/** The draft of pipeline changes, kept in this browser until it is sent or discarded. */
function useDraft(pipeline: Pipeline) {
  const base: Loops = useMemo(() => loopsOf(pipeline), [pipeline]);
  const [draft, setDraft] = useState<Loops>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null');
      if (saved && typeof saved === 'object' && 'config' in saved && 'loops' in saved)
        if (saved.config === pipeline.config) return saved.loops as Loops;
    } catch {
      // Storage is blocked or holds something else: start from the pipeline.
    }
    return base;
  });
  const changes: Change[] = useMemo(() => changesOf(base, draft), [base, draft]);
  useEffect(() => {
    try {
      if (changes.length)
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ config: pipeline.config, loops: draft }));
      else localStorage.removeItem(DRAFT_KEY);
    } catch {
      // Storage is blocked: the draft lasts until reload.
    }
  }, [draft, changes.length, pipeline.config]);
  return { base, draft, setDraft, changes };
}

/** Turns the ring slowly, or brings `parkAt` (degrees, 0 at the bottom, clockwise) to the right. */
function useSpin(
  ring: RefObject<HTMLDivElement | null>,
  parkAt: number | undefined,
  hold: boolean,
) {
  const rot = useRef(0);
  useEffect(() => {
    const el = ring.current;
    if (!el || hold) return;
    const still: boolean = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      if (parkAt === undefined) {
        if (still) return;
        rot.current = (rot.current + (dt * 360) / 70_000) % 360;
      } else {
        // The shortest way round to 270°, the right side, which faces the agent's panel.
        const delta = ((((270 - parkAt - rot.current) % 360) + 540) % 360) - 180;
        const settled = still || Math.abs(delta) < 0.05;
        rot.current += settled ? delta : delta * (1 - Math.exp(-dt / 140));
        if (settled) {
          el.style.setProperty('--rot', `${rot.current}deg`);
          return;
        }
      }
      el.style.setProperty('--rot', `${rot.current}deg`);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [ring, parkAt, hold]);
  return rot;
}

/** Puts a child at `deg` on the ring, upright whatever the ring's turn. */
const onRing = (deg: number): CSSProperties => ({
  transform: `rotate(calc(var(--rot) + ${deg}deg)) translateY(calc(var(--ring) / 2)) rotate(calc(-1 * (var(--rot) + ${deg}deg)))`,
});

function Rail({
  pipeline,
  draft,
  edited,
  sel,
  onPick,
}: {
  pipeline: Pipeline;
  draft: Loops;
  edited: Set<Loop>;
  sel: Loop;
  onPick: (key: Loop) => void;
}) {
  const end = (label: string, done?: boolean) => (
    <div className="orbit-row shrink-0">
      <span className="orbit-node">
        {done ? (
          <span className="bg-ok grid size-5 place-items-center rounded-full text-white">
            <Icon name="check" size={11} />
          </span>
        ) : (
          <span className="border-soft bg-bg size-3.5 rounded-full border-[1.5px] border-dashed" />
        )}
      </span>
      <span className={cx('text-body', done ? 'text-ok font-semibold' : 'text-muted')}>
        {label}
      </span>
    </div>
  );
  return (
    <nav
      aria-label="Loops"
      className="relative flex min-w-0 items-center gap-x-4 overflow-x-auto pb-2 lg:flex-col lg:items-stretch lg:justify-between lg:overflow-visible lg:py-1"
    >
      <span aria-hidden className="orbit-spine" />
      <span aria-hidden className="orbit-dot" />
      {end('Backlog')}
      {pipeline.stations.map((station) => {
        const on = station.key === sel;
        return (
          <Fragment key={station.key}>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onPick(station.key)}
              className="orbit-row group min-h-11 shrink-0 text-left"
            >
              <span className="orbit-node">
                <span
                  className={cx(
                    'rounded-full transition-all duration-240',
                    on
                      ? 'bg-claude orbit-halo size-3.5'
                      : 'bg-bg ring-dim group-hover:ring-muted size-3 ring-[1.5px]',
                  )}
                />
              </span>
              <span className="flex flex-col">
                <span
                  className={cx(
                    'text-subtitle whitespace-nowrap',
                    on ? 'font-semibold' : 'text-muted group-hover:text-ink',
                  )}
                >
                  {loopName(station.key)}
                </span>
                <span className="text-muted font-mono text-micro">
                  {plural(onCount(draft[station.key] ?? []), 'agent')}
                  {edited.has(station.key) && <span className="text-claude"> · edited</span>}
                </span>
              </span>
            </button>
            {pipeline.gates
              .filter((gate) => gate.after === station.key)
              .map((gate) => (
                <div key={gate.name} className="orbit-row shrink-0">
                  <span className="orbit-node">
                    <span className="text-human ring-human grid size-5 place-items-center rounded-full bg-[color-mix(in_srgb,var(--color-human)_10%,var(--color-bg))] ring-[1.5px]">
                      <Icon name={gate.name === 'code_review' ? 'merged' : 'check'} size={11} />
                    </span>
                  </span>
                  <span className="text-human text-caption font-medium whitespace-nowrap">
                    {gate.title}
                  </span>
                </div>
              ))}
          </Fragment>
        );
      })}
      {end('Done', true)}
    </nav>
  );
}

interface Drag {
  name: string;
  /** The pointer, from the ring's centre, in pixels. */
  x: number;
  y: number;
  /** Where the agent would land. */
  to: number;
  /** The kind it takes there: a check among the checks, an advisor among the advisors. */
  role: Role;
}

/** Dragging an agent round the ring: anywhere after the worker, which stays first. */
function useDrag(
  ring: RefObject<HTMLDivElement | null>,
  members: Member[],
  step: number,
  onMove: (name: string, to: number, role: Role) => void,
  onStuck: (name: string) => void,
) {
  const [drag, setDrag] = useState<Drag>();
  const start = useRef<{ name: string; x: number; y: number; work: boolean }>(undefined);
  const dragged = useRef(false);

  const down = (e: PointerEvent<HTMLButtonElement>, m: Member) => {
    if (e.button !== 0) return;
    start.current = { name: m.agent.name, x: e.clientX, y: e.clientY, work: m.role === 'work' };
    dragged.current = false;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const over = (e: PointerEvent<HTMLButtonElement>) => {
    const s = start.current;
    if (!s || !ring.current) return;
    if (!drag && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 6) return;
    if (s.work) {
      dragged.current = true;
      onStuck(s.name);
      return;
    }
    const r = ring.current.getBoundingClientRect();
    const x = e.clientX - (r.left + r.width / 2);
    const y = e.clientY - (r.top + r.height / 2);
    const rot = parseFloat(ring.current.style.getPropertyValue('--rot') || '0');
    const deg = ((((Math.atan2(-x, y) * 180) / Math.PI - rot) % 360) + 360) % 360;
    const role: Role = members.find((m) => m.agent.name === s.name)?.role ?? 'check';
    const near = Math.round(deg / step) % (members.length + 1);
    const to = Math.min(members.length - 1, Math.max(1, near));
    setDrag({ name: s.name, x, y, to, role: roleAt(members, s.name, to, role) });
  };
  const up = () => {
    start.current = undefined;
    if (!drag) return;
    dragged.current = true;
    onMove(drag.name, drag.to, drag.role);
    setDrag(undefined);
  };
  const cancel = () => {
    start.current = undefined;
    setDrag(undefined);
  };
  /** A click that ends a drag picks nothing. */
  const wasDrag = (): boolean => {
    const was = dragged.current;
    dragged.current = false;
    return was;
  };
  return { drag, down, over, up, cancel, wasDrag };
}

/** The ring's radius in the map's units: the map is as wide as the ring. */
const R = 200;
/** How long the ring takes to draw itself in, from the worker round. */
const DRAW_MS = 1600;

/** The dashed ring, drawn in from the worker when a loop is picked, a spark at its tip. */
function OrbitPath() {
  const mask: string = useId();
  return (
    <svg aria-hidden viewBox={`${-R} ${-R} ${2 * R} ${2 * R}`} className="orbit-map">
      <mask id={mask}>
        <circle r={R} transform="rotate(90)" pathLength={100} className="orbit-draw" />
      </mask>
      <circle r={R} className="orbit-track" mask={`url(#${mask})`} />
      <g className="orbit-tip">
        <circle cy={R} r={3.2} />
      </g>
    </svg>
  );
}

function Arrow({ deg, delay }: { deg: number; delay: CSSProperties }) {
  return (
    <span aria-hidden className="orbit-at" style={onRing(deg)}>
      <span
        className="orbit-arrow orbit-arrive"
        style={{ ...delay, transform: `rotate(calc(var(--rot) + ${deg + 180}deg))` }}
      >
        <svg viewBox="0 0 12 12">
          <path d="M4.2 2.2 8 6l-3.8 3.8" />
        </svg>
      </span>
    </span>
  );
}

/** The tickets now in the loop, circling it outside the ring; each opens its ticket. */
function Comets({ loop }: { loop: Loop }) {
  const tickets = useTicketsQuietly()
    .filter((t) => t.station === loop && (t.status === 'in_progress' || t.status === 'waiting'))
    .slice(0, 6);
  return (
    <div className="orbit-comets">
      {tickets.map((t, i) => {
        const deg: number = (360 * i) / tickets.length + 180;
        return (
          <span
            key={t.id}
            className="orbit-at"
            style={{
              transform: `rotate(${deg}deg) translateY(calc(var(--ring) / 2 + 36px * var(--k))) rotate(${-deg}deg)`,
            }}
          >
            <Link to={`/tickets/${t.id}`} title={`${t.key}: ${t.title}`} className="orbit-comet">
              <span className={cx('orbit-comet-dot', t.status === 'waiting' && 'waiting')}>
                {(t.type ?? 'ticket').charAt(0).toUpperCase()}
              </span>
              {t.key}
            </Link>
          </span>
        );
      })}
    </div>
  );
}

/** How big the orbit is: as big as its place on the screen lets it be, its labels included. */
function useFit(stage: RefObject<HTMLDivElement | null>): number {
  const [k, setK] = useState(1);
  useEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const fit = () => {
      const wide: boolean = window.matchMedia?.('(min-width: 64rem)').matches ?? false;
      // The ring is 380 wide at 1; its labels and the tickets round it need 540 by 530.
      const byWidth: number = el.clientWidth / 540;
      const byHeight: number = wide ? el.clientHeight / 530 : Infinity;
      setK(Math.max(0.6, Math.min(1.7, byWidth, byHeight)));
    };
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    fit();
    return () => observer.disconnect();
  }, [stage]);
  return k;
}

function Ring({
  loop,
  maxRounds,
  members,
  picked,
  adding,
  onPick,
  onMove,
  stuck,
  onStuck,
  onAdd,
}: {
  loop: Loop;
  maxRounds: number;
  members: Member[];
  picked?: string;
  adding: boolean;
  onPick: (name: string) => void;
  onMove: (name: string, to: number, role: Role) => void;
  /** The base agent someone tried to move: it shakes its head and the ring says why. */
  stuck?: string;
  onStuck: (name: string) => void;
  onAdd: () => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const k: number = useFit(stage);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDrawn(true), DRAW_MS);
    return () => clearTimeout(t);
  }, []);
  const n = members.length;
  const step = 360 / (n + 1);
  const { drag, down, over, up, cancel, wasDrag } = useDrag(ring, members, step, onMove, onStuck);
  const pickedAt = members.findIndex((m) => m.agent.name === picked);
  useSpin(ring, adding ? n * step : pickedAt < 0 ? undefined : pickedAt * step, !!drag);
  const order: string[] = drag
    ? move(members, drag.name, drag.to).map((m) => m.agent.name)
    : members.map((m) => m.agent.name);
  const rounds = roundsOf(members, maxRounds);
  const title = (name?: string) => members.find((m) => m.agent.name === name)?.agent.title;
  const dragged: Member | undefined = members.find((m) => m.agent.name === drag?.name);
  /** Each agent pops in as the ring, drawing itself in, reaches it; one added later, at once. */
  const arrive = (slot: number): CSSProperties => ({
    animationDelay: drawn ? '0ms' : `${(slot / (n + 1)) * DRAW_MS}ms`,
  });
  return (
    <div ref={stage} className="orbit-stage" style={{ '--k': k } as CSSProperties}>
      {(picked || adding) && !drag && (
        <span key={picked ?? '+'} aria-hidden className="orbit-leash" />
      )}
      <div ref={ring} className="orbit-ring">
        <OrbitPath />
        <Comets loop={loop} />
        <div className="orbit-center" aria-live="polite">
          {stuck ? (
            <>
              <span className="text-claude font-mono text-micro tracking-wide uppercase">
                {title(stuck)} is the base agent
              </span>
              <span className="text-body leading-snug font-medium text-balance">
                It always runs first. Move the others round it.
              </span>
            </>
          ) : drag && dragged ? (
            <>
              <span className="text-claude font-mono text-micro tracking-wide uppercase">
                Moving {dragged.agent.title}
              </span>
              <span className="text-body leading-snug font-medium text-balance">
                {`Between ${title(order[drag.to - 1])} and ${title(order[drag.to + 1]) ?? 'the end'}`}
              </span>
              {drag.role !== dragged.role && (
                <span className="text-claude text-caption text-balance">
                  {drag.role === 'check'
                    ? 'Becomes a check: it can send the work back'
                    : 'Becomes an advisor: it runs once, never blocks'}
                </span>
              )}
            </>
          ) : (
            <>
              <span className="orbit-title">{loopName(loop)}</span>
              <span className="text-muted font-mono text-micro">
                {[plural(onCount(members), 'agent'), rounds].filter(Boolean).join(' · ')}
              </span>
            </>
          )}
        </div>
        {order.slice(0, -1).map((name, i) => (
          <Arrow key={`arrow-${name}`} deg={(i + 0.5) * step} delay={arrive(i + 0.5)} />
        ))}
        {drag && dragged && (
          <span className="orbit-at" style={onRing(drag.to * step)}>
            <span className="orbit-agent orbit-ghost">
              <span className="orbit-hit">
                <span className="orbit-blob" />
              </span>
              <span className="orbit-label">{dragged.agent.title}</span>
            </span>
          </span>
        )}
        {members.map((m, i) => {
          const on = picked === m.agent.name;
          const held = drag?.name === m.agent.name ? drag : undefined;
          return (
            <span
              key={m.agent.name}
              className={cx('orbit-at', held && 'held')}
              style={
                held
                  ? { transform: `translate(${held.x}px, ${held.y}px)` }
                  : onRing(order.indexOf(m.agent.name) * step)
              }
            >
              <span className="orbit-agent orbit-arrive" style={arrive(i)}>
                {m.role === 'work' && (
                  <span className={cx('orbit-start', held && 'opacity-0')}>
                    ▶ {loop === 'plan' ? 'Tickets start here' : 'Starts here'}
                  </span>
                )}
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={`${i + 1}. ${m.agent.title}, ${ROLE[m.role]}${m.on ? '' : ', off'}`}
                  onClick={() => !wasDrag() && onPick(m.agent.name)}
                  onPointerDown={(e) => down(e, m)}
                  onPointerMove={over}
                  onPointerUp={up}
                  onPointerCancel={cancel}
                  className={cx(
                    'orbit-hit touch-none',
                    stuck === m.agent.name && 'orbit-shake',
                    m.role !== 'work' && (held ? 'cursor-grabbing' : 'cursor-grab'),
                  )}
                >
                  <span
                    className={cx(
                      'orbit-blob',
                      m.role === 'work' && 'lead',
                      (on || held) && 'big',
                      !m.on && 'off',
                    )}
                  />
                </button>
                <span
                  className={cx(
                    'orbit-label',
                    on && 'font-bold',
                    !m.on && 'text-soft line-through decoration-1',
                    held && 'opacity-0',
                  )}
                >
                  {m.agent.title}
                </span>
              </span>
            </span>
          );
        })}
        <span className="orbit-at" style={onRing(n * step)}>
          <span className="orbit-agent orbit-arrive" style={arrive(n)}>
            <button
              type="button"
              aria-pressed={adding}
              aria-label={`Add an agent to the ${loop} loop`}
              onClick={onAdd}
              className="orbit-hit orbit-add"
            >
              <span className={cx('orbit-blob', adding && 'big')}>
                <Icon name="plus" size={14} />
              </span>
            </button>
            <span className="orbit-label text-claude">Add agent</span>
          </span>
        </span>
      </div>
    </div>
  );
}

const words = (text: string): string => {
  const t = text.trim();
  const n = t ? t.split(/\s+/).length : 0;
  const lines = t ? t.split('\n').length : 0;
  return `${n} words · ${lines} lines`;
};

function PromptSheet({
  member,
  edited,
  onPrompt,
  onClose,
}: {
  member: Member;
  edited: boolean;
  onPrompt: (prompt: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'preview' | 'edit'>('preview');
  const prompt: string = member.agent.system_prompt;
  const tabClass = (on: boolean) =>
    cx(
      'h-7 rounded-full px-3 text-caption font-medium',
      on ? 'bg-panel shadow-card' : 'text-muted hover:text-ink',
    );
  return (
    <Dialog
      title={member.agent.title}
      onClose={onClose}
      className="w-[min(720px,calc(100vw-2rem))]"
    >
      <div className="border-line flex items-center gap-2 border-b px-5 py-2.5">
        <div role="tablist" aria-label="Prompt" className="bg-panel2 flex rounded-full p-0.5">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'preview'}
            onClick={() => setTab('preview')}
            className={tabClass(tab === 'preview')}
          >
            Preview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'edit'}
            onClick={() => setTab('edit')}
            className={tabClass(tab === 'edit')}
          >
            Edit
          </button>
        </div>
        <span
          className={cx(
            'ml-auto flex items-center gap-1.5 text-caption',
            edited ? 'text-claude' : 'text-soft',
          )}
        >
          <span className={cx('size-1.5 rounded-full', edited ? 'bg-claude' : 'bg-dim')} />
          {edited ? 'Edited · in your draft, not live yet' : 'Changes go to your draft'}
        </span>
      </div>
      {tab === 'preview' ? (
        <div className="max-h-[65vh] overflow-y-auto px-5 py-5">
          <Markdown>{prompt}</Markdown>
        </div>
      ) : (
        <textarea
          aria-label={`${member.agent.title}'s system prompt`}
          value={prompt}
          onChange={(e) => onPrompt(e.target.value)}
          spellCheck={false}
          autoFocus
          className="bg-panel h-[65vh] w-full resize-none px-5 py-4 font-mono text-caption leading-relaxed outline-none"
        />
      )}
      <div className="border-line text-soft flex items-center border-t px-5 py-3 text-caption">
        {words(prompt)}
        <span className="ml-auto">It goes live once the ticket you send is merged.</span>
      </div>
    </Dialog>
  );
}

/** Whether the agent runs in its loop. The worker always does. */
function OnSwitch({ member, onChange }: { member: Member; onChange: (member: Member) => void }) {
  const { agent, role, on } = member;
  if (role === 'work')
    return (
      <span className="text-muted shrink-0 text-caption" title="The worker always runs">
        Always on
      </span>
    );
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={`Run ${agent.title}`}
      onClick={() => onChange({ ...member, on: !on })}
      className="text-muted hover:text-ink inline-flex shrink-0 items-center"
    >
      <span aria-hidden className="orbit-switch" />
    </button>
  );
}

function AgentCard({
  member,
  loop,
  promptEdited,
  onChange,
  onClose,
}: {
  member: Member;
  loop: Loop;
  promptEdited: boolean;
  onChange: (member: Member) => void;
  onClose: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { agent, role, on } = member;
  const lead: boolean = role === 'work';
  const toggleSkill = (name: string) =>
    onChange({
      ...member,
      off: member.off?.includes(name)
        ? member.off.filter((s) => s !== name)
        : [...(member.off ?? []), name],
    });
  return (
    <div className="orbit-card animate-pop">
      <div className="bg-panel relative flex flex-col gap-3.5 rounded-[14.5px] p-4.5">
        <div className="flex items-start justify-between gap-2.5">
          <span className="flex min-w-0 items-center gap-2.5">
            <span
              className={cx('orbit-blob shrink-0', lead && 'lead')}
              style={{ width: 22, height: 22, opacity: on ? 1 : 0.35 }}
            />
            <h2 className="text-[18px] leading-tight font-semibold tracking-tight">
              {agent.title}
            </h2>
          </span>
          <OnSwitch member={member} onChange={onChange} />
        </div>
        <p className="-mt-1.5 text-body">
          {agent.description}
          <span className="text-muted block">
            In the {loop} loop it {ROLE[role]}.
          </span>
        </p>
        {(agent.model || agent.skills.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-micro">
            {agent.model && <span className="bg-panel2 rounded px-1.5 py-0.5">{agent.model}</span>}
            {agent.skills.map((s) => {
              const off: boolean = isOff(member, s.name);
              return (
                <button
                  key={s.name}
                  type="button"
                  aria-pressed={!off}
                  title={`${s.description ? `${s.description}. ` : ''}Click to turn it ${off ? 'on' : 'off'}`}
                  onClick={() => toggleSkill(s.name)}
                  className={cx(
                    'border-line hover:border-muted rounded border px-1.5 py-0.5',
                    off ? 'text-soft line-through' : 'text-muted',
                  )}
                >
                  {s.name}
                </button>
              );
            })}
          </div>
        )}
        <div className="bg-panel2 relative rounded-[10px]">
          <div className="h-[min(300px,32vh)] min-h-[180px] overflow-y-auto px-3.5 pt-3 pb-10 [scrollbar-gutter:stable]">
            <Markdown className="text-body!">{agent.system_prompt}</Markdown>
          </div>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="bg-panel shadow-card absolute right-4 bottom-2.5 h-6.5 rounded-full px-3 text-caption font-medium hover:-translate-y-px"
          >
            {promptEdited ? 'Edited · Open ↗' : 'Open ↗'}
          </button>
        </div>
        <div className="border-line text-soft flex items-center gap-1.5 border-t pt-2.5 text-caption">
          <kbd className="bg-panel2 text-muted rounded px-1.5 py-0.5 font-sans text-micro">Esc</kbd>
          to close
          {!lead && (
            <>
              <span aria-hidden>·</span>
              <kbd
                aria-label="Delete"
                className="bg-panel2 text-muted rounded px-1.5 py-0.5 font-sans text-micro"
              >
                ⌫
              </kbd>
              to remove
              <span aria-hidden>·</span>
              <kbd className="bg-panel2 text-muted rounded px-1.5 py-0.5 font-sans text-micro">
                ← →
              </kbd>
              to move
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="hover:text-ink ml-auto"
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      </div>
      {open && (
        <PromptSheet
          member={member}
          edited={promptEdited}
          onPrompt={(system_prompt) => onChange({ ...member, agent: { ...agent, system_prompt } })}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function AddCard({
  loop,
  taken,
  onAdd,
  onCancel,
}: {
  loop: Loop;
  taken: Set<string>;
  onAdd: (member: Member) => void;
  onCancel: () => void;
}) {
  const [problem, setProblem] = useState('');
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (key: string): string => String(form.get(key) ?? '').trim();
    const title: string = text('title');
    const name: string = nameOf(title);
    const role: Role = text('role') === 'advise' ? 'advise' : 'check';
    if (!title || !text('description') || !text('prompt'))
      return setProblem('Give it a title, what it does and a prompt.');
    if (taken.has(name)) return setProblem(`The pipeline already has an agent named ${name}.`);
    onAdd({
      role,
      on: true,
      agent: {
        name,
        title,
        description: text('description'),
        system_prompt: text('prompt'),
        skills: [],
      },
    });
  };
  return (
    <form
      onSubmit={submit}
      onInput={() => setProblem('')}
      noValidate
      className="orbit-card animate-pop"
    >
      <div className="bg-panel relative flex flex-col gap-3 rounded-[14.5px] p-4.5">
        <h2 className="text-[18px] leading-tight font-semibold tracking-tight">
          A new agent for the {loop} loop
        </h2>
        <input
          name="title"
          aria-label="Title"
          placeholder="Title, like Security checker"
          required
          autoFocus
          autoComplete="off"
          className="field w-full"
        />
        <input
          name="description"
          aria-label="What it does"
          placeholder="What it does, in one line"
          required
          autoComplete="off"
          className="field w-full"
        />
        <select name="role" aria-label="Role" defaultValue="check" className="field w-full">
          <option value="check">A check: it can send the work back</option>
          <option value="advise">An advisor: it advises, never blocks</option>
        </select>
        <textarea
          name="prompt"
          aria-label="Prompt"
          placeholder="Its system prompt: what to look for, and how to answer"
          rows={6}
          required
          className="field w-full resize-y font-mono text-caption"
        />
        <p role="alert" className="text-bad text-caption empty:hidden">
          {problem}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn btn-pri">
            Add to the draft
          </button>
        </div>
      </div>
    </form>
  );
}

function DraftTray({
  changes,
  onUndo,
  onDiscard,
  onSend,
}: {
  changes: Change[];
  onUndo: (change: Change) => void;
  onDiscard: () => void;
  onSend: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  return (
    <section
      aria-label="Draft"
      className="bg-panel border-line shadow-card animate-pop sticky bottom-4 z-20 mx-auto mt-2 w-[min(620px,calc(100%-2rem))] rounded-2xl border"
    >
      {open && (
        <ul className="border-line max-h-60 overflow-y-auto border-b px-2 py-1.5">
          {changes.map((c) => (
            <li
              key={c.key}
              className="group hover:bg-panel2 flex items-center gap-2 rounded-lg px-2 py-1.5 text-body"
            >
              <span className="text-soft w-14 shrink-0 font-mono text-micro">{c.loop}</span>
              <span className="min-w-0 flex-1 truncate">{c.text}</span>
              <button
                type="button"
                onClick={() => onUndo(c)}
                aria-label={`Undo: ${c.text}`}
                className="text-muted hover:text-ink text-caption opacity-60 group-hover:opacity-100 focus-visible:opacity-100"
              >
                Undo
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
        <span className="bg-claude orbit-halo size-2 rounded-full" />
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="text-left"
        >
          <span className="text-body font-semibold">
            {plural(changes.length, 'unsaved change')}
          </span>
          <span className="text-muted ml-2 text-caption">
            {open ? 'Hide' : 'Show'} · not live until reviewed
          </span>
        </button>
        <span className="ml-auto flex gap-2">
          <button
            type="button"
            className={cx('btn', sure && 'text-bad')}
            onClick={() => (sure ? onDiscard() : setSure(true))}
            onBlur={() => setSure(false)}
          >
            {sure ? 'Click again to discard' : 'Discard'}
          </button>
          <button type="button" className="btn btn-pri" onClick={onSend}>
            Send for review
          </button>
        </span>
      </div>
    </section>
  );
}

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export const Component = () => {
  const pipeline = usePipeline();
  const { base, draft, setDraft, changes } = useDraft(pipeline);
  const [sel, setSel] = useState<Loop>(pipeline.stations[0]?.key ?? 'plan');
  const [picked, setPicked] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [sending, setSending] = useState(false);
  const station = pipeline.stations.find((s) => s.key === sel) ?? pipeline.stations[0];
  const loop: Loop | undefined = station?.key;
  const members: Member[] = (loop && draft[loop]) || [];
  const index: number = members.findIndex((m) => m.agent.name === picked);
  const member: Member | undefined = members[index];

  const setMembers = (fn: (list: Member[]) => Member[]) =>
    loop && setDraft((d) => ({ ...d, [loop]: fn(d[loop] ?? []) }));
  const remove = (name: string) => {
    setMembers((list) => list.filter((m) => m.agent.name !== name));
    setPicked(undefined);
  };

  const [stuck, setStuck] = useState<string>();
  useEffect(() => {
    if (!stuck) return;
    const t = setTimeout(() => setStuck(undefined), 2200);
    return () => clearTimeout(t);
  }, [stuck]);
  /** Moves an agent to `to`: among the checks it becomes a check, among the advisors an advisor. */
  const moveTo = (name: string, to: number) =>
    setMembers((list) => {
      const role: Role = list.find((m) => m.agent.name === name)?.role ?? 'check';
      const now: Role = roleAt(list, name, to, role);
      return move(list, name, to).map((m) => (m.agent.name === name ? { ...m, role: now } : m));
    });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || isTyping(e.target)) return;
      if (e.key === 'Escape') {
        setPicked(undefined);
        setAdding(false);
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && member && member.role !== 'work')
        remove(member.agent.name);
      // Arrows move the picked agent one place, as a drag would; nothing goes before the worker.
      const by: number | undefined = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[
        e.key
      ];
      const onRing: boolean = e.target instanceof Element && !!e.target.closest('.orbit-stage');
      if (by && onRing && member && member.role !== 'work') {
        e.preventDefault();
        const to: number = index + by;
        if (to < 1) setStuck(members[0]?.agent.name);
        else if (to < members.length) moveTo(member.agent.name, to);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const pickLoop = (key: Loop) => {
    setSel(key);
    setPicked(undefined);
    setAdding(false);
  };
  const edited = new Set(changes.map((c) => c.loop));
  const taken = new Set(
    [base, draft].flatMap((l) => Object.values(l).flatMap((list) => list.map((m) => m.agent.name))),
  );
  const ticket = ticketOf(changes, draft, pipeline.config);

  return (
    <>
      <PageHeader
        title="Agents"
        accent="in orbit."
        lede="Every ticket runs through these loops. Drag, edit, add or switch off agents in a draft, then send it for review: it goes to the board as one ticket."
      />
      {station && loop ? (
        <div className="grid gap-6 px-6 pb-8 lg:h-[calc(100dvh-9rem)] lg:min-h-[560px] lg:grid-cols-[200px_minmax(0,1fr)_360px] xl:grid-cols-[220px_minmax(0,1fr)_420px] lg:gap-5">
          <Rail pipeline={pipeline} draft={draft} edited={edited} sel={loop} onPick={pickLoop} />
          <Ring
            key={loop}
            loop={loop}
            maxRounds={station.max_rounds}
            members={members}
            picked={picked}
            adding={adding}
            onPick={(name) => {
              setAdding(false);
              setPicked(picked === name ? undefined : name);
            }}
            onMove={moveTo}
            stuck={stuck}
            onStuck={setStuck}
            onAdd={() => {
              setPicked(undefined);
              setAdding(!adding);
            }}
          />
          <aside aria-label="Agent" className="relative flex min-w-0 flex-col lg:justify-center">
            {(member || adding) && (
              <span
                key={member?.agent.name ?? '+'}
                aria-hidden
                className="orbit-leash-end hidden lg:block"
              />
            )}
            {adding ? (
              <AddCard
                key={loop}
                loop={loop}
                taken={taken}
                onCancel={() => setAdding(false)}
                onAdd={(m) => {
                  setMembers((list) => grouped([...list, m]));
                  setAdding(false);
                  setPicked(m.agent.name);
                }}
              />
            ) : member ? (
              <AgentCard
                key={`${loop}:${member.agent.name}`}
                member={member}
                loop={loop}
                promptEdited={changes.some(
                  (c) =>
                    c.loop === loop &&
                    c.name === member.agent.name &&
                    (c.kind === 'prompt' || c.kind === 'add'),
                )}
                onChange={(m) =>
                  setMembers((list) => list.map((x) => (x.agent.name === m.agent.name ? m : x)))
                }
                onClose={() => setPicked(undefined)}
              />
            ) : (
              <button
                type="button"
                onClick={() => setPicked(members[0]?.agent.name)}
                className="text-soft hover:text-muted inline-flex items-center gap-2 self-center text-caption lg:self-end"
              >
                <span className="orbit-nudge">‹</span>Pick an agent to see it
              </button>
            )}
          </aside>
        </div>
      ) : (
        <p className="text-muted px-6">This forge&apos;s pipeline has no stations.</p>
      )}
      {changes.length > 0 && (
        <DraftTray
          changes={changes}
          onUndo={(c) => setDraft((d) => undo(base, d, c))}
          onDiscard={() => {
            setDraft(base);
            setPicked(undefined);
          }}
          onSend={() => setSending(true)}
        />
      )}
      {sending && (
        <NewTicketDialog
          title="Send the draft for review"
          defaults={{
            title: ticket.title,
            description: ticket.description,
            dod: ticket.dod,
            tags: 'pipeline',
            type: 'chore',
            risk: 'R3',
          }}
          onCreated={() => setDraft(base)}
          onClose={() => setSending(false)}
        />
      )}
    </>
  );
};
