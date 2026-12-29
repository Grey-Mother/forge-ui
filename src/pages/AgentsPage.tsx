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
import { useCan, useModels, usePipeline, usePipelineSettled } from '../api/queries';
import { AgentSettings, ModelsBanner } from '../components/AgentSettings';
import type { ModelList, Pipeline, PipelineAgent } from '../api/types';
import { Dialog } from '../components/Dialog';
import { Markdown } from '../components/Markdown';
import { NewTicketDialog } from '../components/NewTicketDialog';
import { Icon, PageHeader } from '../components/ui';
import {
  changesOf,
  isOff,
  loopsOf,
  move,
  nameOf,
  ticketOf,
  undo,
  type Change,
  type Loop,
  type Loops,
  type Member,
  type Role,
} from '../lib/agentsDraft';
import { hideFocusRing } from '../lib/focus-ring';
import { agentIn } from '../lib/agentSettings';
import { cx, plural } from '../lib/format';
import { STATION_LABEL, channelName } from '../lib/pipeline';
import { UI_SCALE, rem, scaleQuery } from '../lib/scale';
import { toast } from '../lib/toast';

const ROLE: Record<Role, string> = {
  work: 'does the work',
  check: 'checks the work, can send it back',
  advise: 'advises, never blocks',
};

/** The same on the agent's card, as a tag. */
const ROLE_TAG: Record<Role, string> = {
  work: 'Worker',
  check: 'Checker',
  advise: 'Advisor',
};

const loopName = (key: Loop): string => `${STATION_LABEL[key]} loop`;
const onCount = (members: Member[]): number => members.filter((m) => m.on).length;

/** How many check-and-fix rounds a run of the loop gets, when a check that is on can send work back. */
export function roundsOf(members: Member[], maxRounds: number): string | undefined {
  if (!members.some((m) => m.role === 'check' && m.on)) return undefined;
  return maxRounds > 1 ? `up to ${maxRounds} rounds` : 'one round';
}

/** Who stands where on each ring: kept too, though it changes nothing in forge. */
const namesOf = (loops: Loops): string =>
  JSON.stringify(Object.values(loops).map((list) => list.map((m) => m.agent.name)));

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
      if (changes.length || namesOf(draft) !== namesOf(base))
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ config: pipeline.config, loops: draft }));
      else localStorage.removeItem(DRAFT_KEY);
    } catch {
      // Storage is blocked: the draft lasts until reload.
    }
  }, [base, draft, changes.length, pipeline.config]);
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
        // Never back to 0 after a lap: the agents' transition would play that as a spin backwards.
        rot.current += (dt * 360) / 70_000;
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
          <span className="bg-ok orbit-joy grid size-5 place-items-center rounded-full text-white">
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
      className="relative flex min-w-0 items-center gap-x-4 overflow-x-auto pb-2 lg:flex-col lg:items-stretch lg:h-[560px] lg:justify-between lg:overflow-visible lg:py-1"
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
              className="orbit-row group min-h-11.5 shrink-0 text-left"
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
              <span className="flex flex-col gap-px">
                <span
                  className={cx(
                    'text-[15px] leading-5 font-semibold tracking-[-0.01em] whitespace-nowrap',
                    !on && 'text-ink/75 group-hover:text-ink',
                  )}
                >
                  {loopName(station.key)}
                </span>
                <span className="text-muted font-mono text-micro">
                  {plural(onCount(draft[station.key] ?? []), 'agent')}
                  {edited.has(station.key) && <span className="text-claude"> · edited</span>}
                </span>
                {station.key === 'deploy' && (
                  <span className="text-muted text-micro whitespace-nowrap">
                    {station.slack
                      ? `Posts to ${channelName(station.slack.channel)}`
                      : 'No Slack channel set'}
                  </span>
                )}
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
                  <span className="text-(--orbit-gate) text-caption font-medium whitespace-nowrap">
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
}

/** Dragging an agent round the ring: anywhere after the worker, which stays first. */
function useDrag(
  ring: RefObject<HTMLDivElement | null>,
  members: Member[],
  step: number,
  onMove: (name: string, to: number) => void,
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
    const near = Math.round(deg / step) % (members.length + 1);
    setDrag({ name: s.name, x, y, to: Math.min(members.length - 1, Math.max(1, near)) });
  };
  const up = () => {
    start.current = undefined;
    if (!drag) return;
    dragged.current = true;
    onMove(drag.name, drag.to);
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

/** How big the orbit is: 380px, or as much of it as fits its place, its labels included. */
function useFit(stage: RefObject<HTMLDivElement | null>): number {
  const [k, setK] = useState(1);
  useEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const fit = () => {
      const wide: boolean = window.matchMedia?.(scaleQuery('(min-width: 64rem)')).matches ?? false;
      // The ring is 380 wide at 1; with its labels it needs 540 by 530.
      const byWidth: number = el.clientWidth / (540 * UI_SCALE);
      const byHeight: number = wide ? el.clientHeight / (530 * UI_SCALE) : Infinity;
      setK(Math.max(0.6, Math.min(1, byWidth, byHeight)));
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
  onMove: (name: string, to: number) => void;
  /** The base agent someone tried to move: it shakes its head. */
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
        <div className="orbit-center">
          <span className="orbit-title">{loopName(loop)}</span>
          <span className="text-muted font-mono text-micro">
            {[plural(onCount(members), 'agent'), rounds].filter(Boolean).join(' · ')}
          </span>
        </div>
        {/* The middle stays as it is while agents move; who can't see the shake hears why. */}
        <span role="status" className="sr-only">
          {stuck && `${title(stuck)} always runs first. Move the others round it.`}
        </span>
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
                  <span className={cx('orbit-start', held && 'opacity-0')}>Starts here</span>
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
              <span className={cx('orbit-blob', adding && 'big glow')}>
                <Icon name="plus" size={14} />
              </span>
            </button>
            <span className={cx('orbit-label text-(--orbit-lead)', adding && 'font-bold')}>
              Add agent
            </span>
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

const FIELD_LABEL = 'text-muted mb-1 block text-caption font-medium';

/** Checker or Advisor. In a form it answers as `role`; given `role`, it shows that one. */
function RolePair({ role, onSwitch }: { role?: Role; onSwitch?: () => void }) {
  return (
    <fieldset className="group text-caption">
      <legend className={role ? 'sr-only' : FIELD_LABEL}>Role</legend>
      <div className="flex items-center gap-2.5">
        <span className="bg-panel2 flex rounded-[10px] p-[3px] font-medium">
          {(['check', 'advise'] as const).map((r) => (
            <label
              key={r}
              className="text-muted hover:text-ink has-checked:bg-panel has-checked:text-ink has-checked:shadow-card flex h-6.5 cursor-pointer items-center rounded-[7px] px-2.5"
            >
              <input
                type="radio"
                name="role"
                value={r}
                {...(role
                  ? { checked: r === role, onChange: onSwitch }
                  : { defaultChecked: r === 'check' })}
                className="sr-only"
              />
              {ROLE_TAG[r]}
            </label>
          ))}
        </span>
        <span className="text-soft group-has-[[value=advise]:checked]:hidden">
          Can send work back
        </span>
        <span className="text-soft hidden group-has-[[value=advise]:checked]:inline">
          Never blocks
        </span>
      </div>
    </fieldset>
  );
}

function PromptSheet({
  member,
  edited,
  onPrompt,
  onRole,
  onClose,
}: {
  member: Member;
  edited: boolean;
  onPrompt: (prompt: string) => void;
  onRole: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'preview' | 'edit'>('preview');
  const prompt: string = member.agent.system_prompt;
  const seg = (key: 'preview' | 'edit', label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === key}
      onClick={() => setTab(key)}
      className={cx(
        'h-7 rounded-[7px] px-3 text-caption font-medium',
        tab === key ? 'bg-panel shadow-card' : 'text-muted hover:text-ink',
      )}
    >
      {label}
    </button>
  );
  return (
    <Dialog
      title={member.agent.title}
      onClose={onClose}
      className={cx('orbit-sheet', member.role === 'work' && 'lead')}
      header={
        <div role="tablist" aria-label="Prompt" className="bg-panel2 flex rounded-[10px] p-[3px]">
          {seg('preview', 'Preview')}
          {seg('edit', 'Edit')}
        </div>
      }
    >
      {tab === 'preview' ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-5.5 pt-5.5 pb-7">
          <Markdown>{prompt}</Markdown>
        </div>
      ) : (
        <>
          {member.role !== 'work' && (
            <div className="border-line border-b px-5.5 py-3">
              <RolePair role={member.role} onSwitch={onRole} />
            </div>
          )}
          <textarea
            aria-label={`${member.agent.title}'s system prompt`}
            value={prompt}
            onChange={(e) => onPrompt(e.target.value)}
            spellCheck={false}
            autoFocus
            className="bg-panel2/40 min-h-0 w-full flex-1 resize-none px-5.5 pt-5.5 pb-7 font-mono text-body leading-[1.75] outline-none"
          />
        </>
      )}
      <div className="border-line text-soft flex items-center gap-2.5 border-t py-3 pr-4 pl-5.5 text-caption">
        {words(prompt)}
        {edited && <span className="text-claude">Edited · in your draft, not live yet</span>}
        <button type="button" onClick={onClose} className="btn btn-pri ml-auto">
          Done
        </button>
      </div>
    </Dialog>
  );
}

/** A key and what it does; a click does it too, for a hand with no keyboard. */
function KeyHint({
  keys,
  label,
  name,
  danger,
  onClick,
}: {
  keys: string;
  label: string;
  name?: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={name}
      onClick={onClick}
      className={cx(
        'inline-flex items-center gap-1.5 whitespace-nowrap',
        danger ? 'hover:text-bad' : 'hover:text-ink',
      )}
    >
      <kbd className="bg-panel2 text-muted rounded-[5px] px-1.5 py-0.5 font-sans text-micro font-medium">
        {keys}
      </kbd>
      {label}
    </button>
  );
}

/** Whether the agent runs in its loop. The worker always does: its switch is on and stays so. */
function OnSwitch({ member, onChange }: { member: Member; onChange: (member: Member) => void }) {
  const { agent, role, on } = member;
  const always: boolean = role === 'work';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={always || on}
      aria-label={`Run ${agent.title}`}
      disabled={always}
      title={always ? 'The worker always runs' : undefined}
      onClick={() => onChange({ ...member, on: !on })}
      className="inline-flex shrink-0 items-center disabled:cursor-not-allowed disabled:opacity-45"
    >
      <span aria-hidden className="orbit-switch" />
    </button>
  );
}

function AgentCard({
  member,
  live,
  models,
  promptEdited,
  onChange,
  onRemove,
  onClose,
}: {
  member: Member;
  /** The agent as forge has it now, whose model may be newer than the draft's. */
  live?: PipelineAgent;
  /** Left out while they load; `null` from a forge that is older than the choice. */
  models?: ModelList | null;
  promptEdited: boolean;
  onChange: (member: Member) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { agent, role, on } = member;
  const lead: boolean = role === 'work';
  const { model } = live ?? agent;
  const settings: React.ReactNode = live && models && (
    <AgentSettings agent={live} models={models} />
  );
  const toggleSkill = (name: string) =>
    onChange({
      ...member,
      off: member.off?.includes(name)
        ? member.off.filter((s) => s !== name)
        : [...(member.off ?? []), name],
    });
  return (
    <div className="orbit-card animate-pop flex min-h-0 flex-col">
      <div className="bg-panel relative flex min-h-0 flex-col gap-3.5 overflow-y-auto rounded-[14.5px] p-4.5">
        <div className="flex items-start justify-between gap-2.5">
          <span className="flex min-w-0 items-center gap-2.5">
            <span
              className={cx('orbit-blob shrink-0', lead && 'lead')}
              style={{ width: rem(22), height: rem(22), opacity: on ? 1 : 0.35 }}
            />
            <h2 className="text-[18px] leading-tight font-semibold tracking-tight">
              {agent.title}
            </h2>
          </span>
          <OnSwitch member={member} onChange={onChange} />
        </div>
        <p className="text-muted -mt-1.5 text-body text-pretty">{agent.description}</p>
        <div className="-mt-1 flex flex-wrap items-center gap-1.5 font-mono text-micro">
          <span
            title={`It ${ROLE[role]}`}
            className="bg-claude/10 rounded-full px-2.5 py-1 font-sans font-medium text-(--orbit-gate)"
          >
            {ROLE_TAG[role]}
          </span>
          {!settings && model && (
            <span className="bg-panel2 text-muted rounded-full px-2.5 py-1">{model}</span>
          )}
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
                  'border-line hover:border-muted rounded-full border px-2.5 py-[3px]',
                  off ? 'text-soft line-through' : 'text-muted',
                )}
              >
                {s.name}
              </button>
            );
          })}
        </div>
        {settings}
        <div className="bg-panel2/70 flex min-h-30 flex-col rounded-[10px]">
          <div className="flex shrink-0 items-center justify-between gap-2 py-2 pr-2 pl-3.5">
            <span className="text-muted text-caption font-medium">System prompt</span>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="bg-panel shadow-card h-6.5 rounded-full px-3 text-caption font-medium"
            >
              {promptEdited ? 'Edited · Open ↗' : 'Open ↗'}
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto px-3.5 pb-3 [scrollbar-gutter:stable] max-lg:max-h-[50dvh]">
            <Markdown className="text-body!">{agent.system_prompt}</Markdown>
          </div>
        </div>
        <div className="border-line text-soft flex items-center gap-1.5 border-t pt-2.5 text-caption">
          <KeyHint keys="Esc" label="to close" onClick={onClose} />
          {!lead && (
            <>
              <span aria-hidden>·</span>
              <KeyHint
                keys="⌫"
                label="to remove"
                name={`Remove ${agent.title}`}
                danger
                onClick={onRemove}
              />
            </>
          )}
        </div>
      </div>
      {open && (
        <PromptSheet
          member={member}
          edited={promptEdited}
          onRole={() => onChange({ ...member, role: role === 'check' ? 'advise' : 'check' })}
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
  const [line, setLine] = useState('A new agent is joining the orbit…');
  const onInput = (e: FormEvent<HTMLFormElement>) => {
    setProblem('');
    const form = new FormData(e.currentTarget);
    const title: string = String(form.get('title') ?? '').trim();
    if (!title) setLine('A new agent is joining the orbit…');
    else if (!String(form.get('prompt') ?? '').trim()) setLine(`Tell ${title} what to look for…`);
    else setLine(`${title} is ready to join the ${loop} loop`);
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (key: string): string => String(form.get(key) ?? '').trim();
    const title: string = text('title');
    const name: string = nameOf(title);
    const role: Role = text('role') === 'advise' ? 'advise' : 'check';
    if (!title || !text('description') || !text('prompt')) {
      e.currentTarget.querySelector<HTMLElement>('.field:invalid')?.focus();
      return setProblem('Give it a name, what it does and a prompt.');
    }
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
    // Escape and ⌘ Enter work from inside the fields; the buttons below do the same.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <form
      onSubmit={submit}
      onInput={onInput}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          e.currentTarget.requestSubmit();
        }
      }}
      noValidate
      className="orbit-card orbit-card-new animate-pop"
    >
      <div className="bg-panel relative flex flex-col gap-3 rounded-[14.5px] px-4 pt-4 pb-3">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden
            className="orbit-blob shrink-0"
            style={{ width: rem(22), height: rem(22) }}
          />
          <span className="orbit-shimmer min-w-0 text-body font-medium">{line}</span>
        </div>
        <label>
          <span className={FIELD_LABEL}>Name</span>
          <input
            name="title"
            placeholder="Security checker"
            required
            autoFocus
            autoComplete="off"
            className="field w-full"
          />
        </label>
        <label>
          <span className={FIELD_LABEL}>What it does</span>
          <input
            name="description"
            placeholder="Looks for security holes in the change"
            required
            autoComplete="off"
            className="field w-full"
          />
        </label>
        <label>
          <span className={FIELD_LABEL}>Prompt</span>
          <textarea
            name="prompt"
            placeholder="What should it check, and what counts as a problem?"
            required
            className="field block h-[120px] w-full resize-none leading-[1.6]"
          />
        </label>
        <RolePair />
        <p role="alert" className="text-bad text-caption empty:hidden">
          {problem}
        </p>
        <div className="border-line text-soft flex items-center gap-1.5 border-t pt-2.5 text-caption">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <kbd className="bg-panel2 text-muted rounded-[5px] px-1.5 py-0.5 font-sans text-micro font-medium">
              ⌘ Enter
            </kbd>
            to add
          </span>
          <span aria-hidden>·</span>
          <KeyHint keys="Esc" label="to close" onClick={onCancel} />
          <button
            type="submit"
            aria-label="Add to the draft"
            className="ml-auto grid size-8 shrink-0 place-items-center rounded-full bg-(--orbit-lead) text-white"
          >
            <svg
              aria-hidden
              viewBox="0 0 16 16"
              className="size-3.5 fill-none stroke-current stroke-[1.9] [stroke-linecap:round] [stroke-linejoin:round]"
            >
              <path d="M8 12.5V3.5M3.5 8 8 3.5 12.5 8" />
            </svg>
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
  /** Left out for someone who cannot create tickets. */
  onSend?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section
      aria-label="Draft"
      className="orbit-tray animate-pop sticky bottom-4 z-20 mx-auto max-sm:bottom-18 mt-2 w-[min(460px,calc(100%-2rem))] overflow-hidden rounded-[14px] lg:fixed lg:right-0 lg:bottom-7 lg:left-14 lg:max-xl:right-[334px]"
    >
      {open && (
        <ul className="border-line max-h-60 overflow-y-auto border-b p-1.5">
          {changes.map((c) => (
            <li
              key={c.key}
              className="group hover:bg-ink/4 flex items-center gap-2.5 rounded-lg py-1 pr-1 pl-2 text-body"
            >
              <span className="min-w-0 flex-1 truncate">{c.text}</span>
              <span className="text-soft shrink-0 text-caption">{STATION_LABEL[c.loop]}</span>
              <button
                type="button"
                onClick={() => onUndo(c)}
                aria-label={`Undo: ${c.text}`}
                className="text-muted hover:text-ink hover:bg-ink/6 h-6 shrink-0 rounded-md px-2 text-caption font-medium"
              >
                Undo
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-2.5 py-[9px] pr-2.5 pl-3.5 max-sm:gap-1">
        {/* The count opens the list of changes, each with its Undo. */}
        <button
          type="button"
          aria-expanded={open}
          title={open ? 'Hide the changes' : 'Show the changes'}
          onClick={() => setOpen(!open)}
          className="mr-auto flex h-8 items-center gap-2.5 text-body font-medium whitespace-nowrap"
        >
          <span aria-hidden className="bg-claude size-[7px] rounded-full" />
          {plural(changes.length, 'unsaved change')}
        </button>
        <button
          type="button"
          className="text-muted hover:text-ink h-8 rounded-[9px] px-2.5 text-body font-medium"
          onClick={onDiscard}
        >
          Discard
        </button>
        {onSend && (
          <button
            type="button"
            className="bg-ink text-bg inline-flex h-8 items-center gap-[7px] rounded-[9px] px-3.5 text-body font-medium whitespace-nowrap"
            onClick={onSend}
          >
            Send for review
            <svg
              aria-hidden
              viewBox="0 0 16 16"
              className="size-3 fill-none stroke-current stroke-[1.8] max-sm:hidden [stroke-linecap:round] [stroke-linejoin:round]"
            >
              <path d="M3.5 8h9M8.5 4l4 4-4 4" />
            </svg>
          </button>
        )}
      </div>
    </section>
  );
}

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** The page's columns. The sides are equal, card or no card, so the ring stays in the middle. */
const COLUMNS =
  'grid gap-6 px-6 pb-8 lg:h-[calc(100dvh-9rem)] lg:min-h-[600px] lg:grid-cols-[200px_minmax(0,1fr)_310px] lg:grid-rows-[minmax(0,1fr)] lg:gap-5.5 xl:[--orbit-side:clamp(310px,50%_-_292px,480px)] xl:grid-cols-[var(--orbit-side)_minmax(0,1fr)_var(--orbit-side)]';

const bar = (width: number, height: number) => (
  <span className="orbit-sk rounded-md" style={{ width: rem(width), height: rem(height) }} />
);

/** The page before its pipeline is in: its rail and a four-place ring, shimmering. */
function Skeleton({ leaving }: { leaving: boolean }) {
  const stage = useRef<HTMLDivElement>(null);
  const k: number = useFit(stage);
  const row = (node: number, name: number, count?: number) => (
    <div className={cx('orbit-row shrink-0', !!count && 'min-h-11.5')}>
      <span className="orbit-node">
        <span className="orbit-sk rounded-full" style={{ width: rem(node), height: rem(node) }} />
      </span>
      <span className="flex flex-col gap-1.5">
        {bar(name, 12)}
        {count && bar(count, 9)}
      </span>
    </div>
  );
  return (
    <div
      aria-hidden
      className={cx(
        'bg-bg pointer-events-none z-30 min-w-0 [grid-area:1/1]',
        leaving && 'orbit-leaving',
      )}
    >
      <div className="px-6 pt-6 pb-4">
        <span className="flex h-8.5 items-center">{bar(96, 24)}</span>
      </div>
      <div className={COLUMNS}>
        <div className="relative flex min-w-0 items-center gap-x-4 overflow-hidden pb-2 lg:h-[560px] lg:flex-col lg:items-stretch lg:justify-between lg:py-1">
          <span className="orbit-spine" />
          {row(14, 58)}
          {row(14, 74, 60)}
          {row(20, 96)}
          {row(12, 78, 52)}
          {row(12, 88, 52)}
          {row(20, 100)}
          {row(12, 86, 52)}
          {row(20, 38)}
        </div>
        <div
          ref={stage}
          className="orbit-stage orbit-stage-empty"
          style={{ '--k': k } as CSSProperties}
        >
          <div className="orbit-ring">
            <svg viewBox={`${-R} ${-R} ${2 * R} ${2 * R}`} className="orbit-map">
              <circle r={R} className="orbit-track opacity-40" />
            </svg>
            <div className="orbit-center gap-2.5">
              {bar(96, 20)}
              {bar(150, 10)}
            </div>
            {[
              ['50%', '100%', 70],
              ['0%', '50%', 96],
              ['50%', '0%', 84],
              ['100%', '50%', 64],
            ].map(([left, top, name]) => (
              <span key={`${left} ${top}`} className="orbit-sk-agent" style={{ left, top }}>
                <span className="orbit-sk size-8 rounded-full" />
                {bar(Number(name), 12)}
              </span>
            ))}
          </div>
        </div>
        <div />
      </div>
    </div>
  );
}

const NEW_PIPELINE: string =
  "Forge's pipeline changed, so this page started over. A draft made on the old one is gone.";

/** How long the skeleton shows at least, so it reads as loading and not as a flash. */
const HOLD_MS = 700;
const LEAVE_MS = 350;
/** Only a refresh shows it that long: later visits in the app have the pipeline already. */
let booted = false;

export const Component = () => {
  const settled: boolean = usePipelineSettled();
  const [held, setHeld] = useState(!booted);
  const [gone, setGone] = useState(booted && settled);
  const open: boolean = settled && !held;
  useEffect(() => {
    const t = setTimeout(() => {
      booted = true;
      setHeld(false);
    }, HOLD_MS);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setGone(true), LEAVE_MS);
    return () => clearTimeout(t);
  }, [open]);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      {open && (
        <div className="min-w-0 [grid-area:1/1]">
          <AgentsPage />
        </div>
      )}
      {!gone && <Skeleton leaving={open} />}
    </div>
  );
};

/** Says that the page starts over, once the pipeline it was drafting on is replaced. */
function useNewPipelineToast(config: string): void {
  const shown: RefObject<string> = useRef(config);
  useEffect(() => {
    if (shown.current === config) return;
    shown.current = config;
    toast(NEW_PIPELINE, { stays: true });
  }, [config]);
}

function AgentsPage(): React.ReactNode {
  const pipeline: Pipeline = usePipeline();
  useNewPipelineToast(pipeline.config);

  return <PipelinePage key={pipeline.config} pipeline={pipeline} />;
}

function PipelinePage({ pipeline }: { pipeline: Pipeline }): React.ReactNode {
  const canWrite: boolean = useCan('tickets:write');
  const models: ModelList | null | undefined = useModels();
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
  const moveTo = (name: string, to: number) => setMembers((list) => move(list, name, to));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]') || isTyping(e.target)) return;
      if (e.key === 'Escape') {
        setPicked(undefined);
        setAdding(false);
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && member && member.role !== 'work')
        remove(member.agent.name);
      // Arrows pick the next agent round the ring, or the one before; the focus goes along.
      const by: number | undefined = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[
        e.key
      ];
      const plain: boolean = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
      const inCard: boolean = e.target instanceof Element && !!e.target.closest('.orbit-card');
      if (by && plain && member && !inCard) {
        e.preventDefault();
        const to: number = (index + by + members.length) % members.length;
        setPicked(members[to]?.agent.name);
        // The picked agent shows by itself: no ring round it.
        hideFocusRing();
        document.querySelectorAll<HTMLElement>('.orbit-ring button')[to]?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  // A click outside the picked agent's card closes it. Not one on an agent, which picks or drops it,
  // nor on the draft, a dialog or comment mode; nor the end of selecting the card's text.
  useEffect(() => {
    if (!picked) return;
    const onClick = (e: MouseEvent) => {
      const kept = '.orbit-card, .orbit-hit, .orbit-tray, dialog, [data-comment-ui]';
      if (!(e.target instanceof Element) || e.target.closest(kept)) return;
      if (document.querySelector('[data-commenting]') || !getSelection()?.isCollapsed) return;
      setPicked(undefined);
    };
    // Capture: "Pick an agent" and Undo take themselves off the page as they are clicked.
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [picked]);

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
      <PageHeader title="Agents" />
      {models && <ModelsBanner models={models} />}
      {station && loop ? (
        <div className={COLUMNS}>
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
          <aside
            aria-label="Agent"
            className="relative flex min-w-0 flex-col lg:justify-center-safe"
          >
            {adding ? (
              <AddCard
                key={loop}
                loop={loop}
                taken={taken}
                onCancel={() => setAdding(false)}
                onAdd={(m) => {
                  setMembers((list) => [...list, m]);
                  setAdding(false);
                  setPicked(m.agent.name);
                }}
              />
            ) : member ? (
              <AgentCard
                key={`${loop}:${member.agent.name}`}
                member={member}
                live={agentIn(pipeline, member.agent.name)}
                models={models}
                promptEdited={changes.some(
                  (c) =>
                    c.loop === loop &&
                    c.name === member.agent.name &&
                    (c.kind === 'prompt' || c.kind === 'add'),
                )}
                onChange={(m) =>
                  setMembers((list) => list.map((x) => (x.agent.name === m.agent.name ? m : x)))
                }
                onRemove={() => remove(member.agent.name)}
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
          onSend={canWrite ? () => setSending(true) : undefined}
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
}
