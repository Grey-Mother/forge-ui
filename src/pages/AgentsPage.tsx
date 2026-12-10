import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useState } from 'react';
import { useList, useRemove, useSave, useUpdate } from '../api/queries';
import type { LoopAgent, LoopId } from '../api/types';
import { Icon, PageHeader } from '../components/ui';
import { LOOPS, MAX_EXTRA_AGENTS, MAX_ROUNDS, type Loop } from '../lib/agents';
import { ago, cx, newId } from '../lib/format';
import { toast } from '../lib/toast';

const isLive = (a: LoopAgent) => a.on !== false && !!a.prompt?.trim();

// ---- the factory line ----

const LOOP_X: Record<LoopId, number> = { plan: 250, build: 560, review: 860, deploy: 1170 };
const R = 72;
const Y = 250;
const ENDS: [number, string][] = [
  [70, 'Backlog'],
  [1330, 'Done'],
];
const GATES: [number, 'approve' | 'merge', string][] = [
  [405, 'approve', 'approve plan'],
  [1015, 'merge', 'check · merge'],
];
// Agents sit around the ring in run order.
const angles = (n: number) =>
  n < 2
    ? [270]
    : Array.from({ length: n }, (_, i) =>
        n <= 4 ? 345 - (i * 150) / (n - 1) : 355 - (i * 180) / (n - 1),
      );
const polar = (cx: number, cy: number, r: number, deg: number) =>
  [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)] as const;

function FactoryLine({
  selected,
  onSelect,
  extras,
  busy,
}: {
  selected: LoopId;
  onSelect: (id: LoopId) => void;
  extras: (id: LoopId) => LoopAgent[];
  busy: Partial<Record<LoopId, boolean>>;
}) {
  return (
    <div className="panel overflow-x-auto bg-[radial-gradient(circle_at_1px_1px,var(--color-line)_1px,transparent_0)] bg-[size:22px_22px]">
      <svg
        viewBox="20 34 1380 276"
        className="block h-auto w-full min-w-[900px]"
        aria-label="Factory line: Backlog, Plan loop, approve plan, Build loop, Review loop, check and merge, Deploy loop, Done"
      >
        <path
          d={`M${ENDS[0]![0]} ${Y}H${ENDS[1]![0]}`}
          stroke="var(--color-dim)"
          strokeWidth="1.2"
          fill="none"
        />
        {ENDS.map(([x, label]) => (
          <g key={label}>
            <rect
              x={x - 44}
              y={Y - 16}
              width="88"
              height="32"
              rx="16"
              fill="var(--color-panel)"
              stroke="var(--color-dim)"
            />
            <text
              x={x}
              y={Y + 4.5}
              textAnchor="middle"
              className="fill-ink text-[12.5px] font-medium"
            >
              {label}
            </text>
          </g>
        ))}
        {GATES.map(([x, kind, label]) => (
          <g
            key={label}
            stroke="var(--color-human)"
            fill="none"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx={x} cy={Y} r="13" fill="var(--color-panel)" strokeWidth="1" />
            {kind === 'approve' ? (
              <path d={`M${x - 5} ${Y + 0.3}l3.4 3.4 6.6-7`} />
            ) : (
              <>
                <path d={`M${x - 3.2} ${Y - 3.2}v6.4M${x - 3.2} ${Y - 2.6}c0 3.4 3 4.6 5.4 4.6`} />
                <circle cx={x - 3.2} cy={Y - 5} r="1.9" />
                <circle cx={x - 3.2} cy={Y + 5} r="1.9" />
                <circle cx={x + 4.2} cy={Y + 2} r="1.9" />
              </>
            )}
            <text
              x={x}
              y={Y + 34}
              textAnchor="middle"
              stroke="none"
              className="fill-human text-[11.5px] font-medium"
            >
              {label}
            </text>
          </g>
        ))}
        {LOOPS.map((loop) => {
          const cx0 = LOOP_X[loop.id];
          const cy = Y - R;
          const on = loop.id === selected;
          const list = [null, ...extras(loop.id)].slice(0, 7);
          const live = 1 + extras(loop.id).filter(isLive).length;
          const ring = `M${cx0} ${Y}A${R} ${R} 0 0 0 ${cx0} ${cy - R}A${R} ${R} 0 0 0 ${cx0} ${Y}`;
          const rounds =
            loop.id === 'plan' || loop.id === 'build' ? ` · ≤${MAX_ROUNDS} rounds` : '';
          return (
            <g
              key={loop.id}
              role="button"
              tabIndex={0}
              aria-pressed={on}
              aria-label={`${loop.name} loop, ${live} agent${live > 1 ? 's' : ''}`}
              onClick={() => onSelect(loop.id)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                onSelect(loop.id);
              }}
              className={cx(
                'group cursor-pointer outline-none transition-opacity',
                !on && 'opacity-50 hover:opacity-85 focus-visible:opacity-85',
              )}
            >
              {on && (
                <circle
                  cx={cx0}
                  cy={cy}
                  r={R + 18}
                  fill="color-mix(in srgb, var(--color-claude) 8%, transparent)"
                  stroke="color-mix(in srgb, var(--color-claude) 40%, transparent)"
                  strokeDasharray="3 6"
                />
              )}
              <path
                d={ring}
                fill="var(--color-panel)"
                fillOpacity="0.9"
                stroke={on ? 'var(--color-ink)' : 'var(--color-dim)'}
                strokeWidth={on ? 1.5 : 1}
                className="group-focus-visible:stroke-ink group-focus-visible:[stroke-width:2.5]"
              />
              {busy[loop.id] && (
                <circle r="4" fill="var(--color-claude)">
                  <animateMotion dur="2.8s" repeatCount="indefinite" path={ring} />
                </circle>
              )}
              <text x={cx0} y={cy - 2} textAnchor="middle" className="fill-ink text-sm font-medium">
                {loop.name} loop
              </text>
              <text
                x={cx0}
                y={cy + 15}
                textAnchor="middle"
                className="fill-soft font-mono text-[10.5px]"
              >
                {live > 1 ? `${live} agents${rounds}` : '1 agent'}
              </text>
              {list.map((agent, i) => {
                const deg = angles(list.length)[i]!;
                const [x, y] = polar(cx0, cy, R, deg);
                const [lx, ly] = polar(cx0, cy, R + 11, deg);
                const cos = Math.cos((deg * Math.PI) / 180);
                const sin = Math.sin((deg * Math.PI) / 180);
                const off = !!agent && !isLive(agent);
                const name = agent ? agent.name || 'New agent' : `${loop.name} agent`;
                return (
                  <g key={agent?.id ?? 'main'}>
                    <circle
                      cx={x}
                      cy={y}
                      r="5"
                      fill={agent ? 'var(--color-panel)' : 'var(--color-claude)'}
                      stroke={off ? 'var(--color-soft)' : 'var(--color-claude)'}
                      strokeWidth="1.5"
                      strokeDasharray={off ? '2 2' : undefined}
                    >
                      <title>{name}</title>
                    </circle>
                    {on && (
                      <text
                        x={lx}
                        y={ly + (sin < -0.5 ? -3 : sin > 0.5 ? 10 : 4)}
                        textAnchor={cos > 0.3 ? 'start' : cos < -0.3 ? 'end' : 'middle'}
                        className={cx('font-mono text-[11px]', off ? 'fill-soft' : 'fill-ink')}
                      >
                        {i + 1}. {name.length > 16 ? `${name.slice(0, 15)}…` : name}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ---- one loop's agents ----

const CARD = 'panel flex flex-col gap-2.5 p-3.5';
const PROMPT = 'field min-h-72 flex-1 resize-y font-mono text-[13px] leading-relaxed';
const Order = ({ n }: { n: number }) => (
  <span className="bg-claude grid size-5 shrink-0 place-items-center rounded-full font-mono text-[10.5px] font-medium text-white">
    {n}
  </span>
);

function MainAgent({ loop }: { loop: Loop }) {
  const saved = useList('agents').find((a) => a.id === loop.id);
  const save = useSave('agents');
  const [draft, setDraft] = useState<string | null>(null);
  const custom = saved?.prompt?.trim();
  const write = (prompt: string) => {
    // Saving the default text is the same as having no team prompt.
    const next = prompt.trim() === loop.defaultPrompt.trim() ? '' : prompt.trim().slice(0, 8000);
    save.mutate({ id: loop.id, prompt: next, updatedAt: Date.now() });
    setDraft(null);
    toast(next ? `${loop.name} agent prompt saved for the team.` : 'Back to the default prompt.');
  };
  return (
    <section aria-label={`${loop.name} agent`} className={CARD}>
      <header className="flex min-h-8 items-center gap-2">
        <Order n={1} />
        <h3 className="text-[15px] font-medium">{loop.name} agent</h3>
      </header>
      <span className="text-claude -mt-1 font-mono text-[11px]">runs first · {loop.mainRole}</span>
      <textarea
        value={draft ?? (custom || loop.defaultPrompt)}
        onChange={(e) => setDraft(e.target.value)}
        aria-label={`${loop.name} agent prompt`}
        maxLength={8000}
        spellCheck={false}
        className={PROMPT}
      />
      <div className="mt-auto flex flex-wrap items-center gap-2">
        <span className="label mr-auto">
          {draft !== null
            ? 'Unsaved changes'
            : custom
              ? `Team prompt · saved ${ago(saved?.updatedAt)}`
              : 'Default prompt'}
        </span>
        <button
          type="button"
          className="btn btn-sm"
          disabled={draft === null && !custom}
          onClick={() => write('')}
        >
          Reset to default
        </button>
        <button
          type="button"
          className="btn btn-sm btn-pri"
          disabled={draft === null}
          onClick={() => write(draft ?? '')}
        >
          Save
        </button>
      </div>
    </section>
  );
}

function ExtraAgent({ agent, n, role }: { agent: LoopAgent; n: number; role: string }) {
  const update = useUpdate('loopAgents');
  const remove = useRemove('loopAgents');
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: agent.id });
  const [name, setName] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [armed, setArmed] = useState(false);
  const dirty = name !== null || prompt !== null;
  const save = () => {
    const next = {
      name: (name ?? agent.name).trim().replace(/\s+/g, ' ').slice(0, 40) || 'Agent',
      prompt: (prompt ?? agent.prompt).trim().slice(0, 8000),
      updatedAt: Date.now(),
    };
    update.mutate({ id: agent.id, patch: next });
    setName(null);
    setPrompt(null);
    toast(`${next.name} saved for the team.`);
  };
  return (
    <section
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      aria-label={agent.name || 'New agent'}
      className={cx(
        CARD,
        agent.on === false && 'opacity-60',
        isDragging && 'shadow-lift relative z-10',
      )}
    >
      <header className="flex min-h-8 items-center gap-2">
        <Order n={n} />
        <input
          value={name ?? agent.name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Agent name"
          aria-label="Agent name"
          maxLength={40}
          autoComplete="off"
          className="border-line focus:border-muted min-w-0 flex-1 border-b border-dashed bg-transparent py-0.5 text-base font-medium outline-none"
        />
        <label className="label flex cursor-pointer items-center gap-1 whitespace-nowrap">
          <input
            type="checkbox"
            checked={agent.on !== false}
            onChange={(e) =>
              update.mutate({
                id: agent.id,
                patch: { on: e.target.checked, updatedAt: Date.now() },
              })
            }
          />{' '}
          on
        </label>
        <button
          ref={setActivatorNodeRef}
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Change the run order of ${agent.name || 'this agent'}`}
          title="Drag to reorder"
          className="text-soft hover:text-ink hover:bg-panel2 -mr-1.5 grid h-8 w-7 cursor-grab touch-none place-items-center rounded-lg"
        >
          <Icon name="grip" size={16} />
        </button>
      </header>
      <span className="text-claude -mt-1 font-mono text-[11px]">{role}</span>
      <textarea
        value={prompt ?? agent.prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder="What should this agent look for, and what counts as a problem?"
        aria-label="Agent prompt"
        maxLength={8000}
        spellCheck={false}
        className={PROMPT}
      />
      <div className="mt-auto flex flex-wrap items-center gap-2">
        <span className="label mr-auto">
          {dirty
            ? 'Unsaved changes'
            : !agent.prompt?.trim()
              ? 'Not used until it has a prompt'
              : agent.on === false
                ? 'Off'
                : `Saved ${ago(agent.updatedAt ?? agent.createdAt)}`}
        </span>
        <button
          type="button"
          data-armed={armed}
          className="btn btn-sm btn-danger"
          onClick={() => (armed ? remove.mutate(agent.id) : setArmed(true))}
        >
          {armed ? 'Click to remove' : 'Remove'}
        </button>
        <button type="button" className="btn btn-sm btn-pri" disabled={!dirty} onClick={save}>
          Save
        </button>
      </div>
    </section>
  );
}

function LoopPanel({ loop, extras }: { loop: Loop; extras: LoopAgent[] }) {
  const save = useSave('loopAgents');
  const update = useUpdate('loopAgents');
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const next = arrayMove(
      extras,
      extras.findIndex((a) => a.id === active.id),
      extras.findIndex((a) => a.id === over.id),
    );
    next.forEach(
      (a, i) => a.order !== i + 1 && update.mutate({ id: a.id, patch: { order: i + 1 } }),
    );
  };
  const add = () =>
    save.mutate({
      id: newId('a'),
      loop: loop.id,
      name: '',
      prompt: '',
      on: true,
      order: Math.max(0, ...extras.map((a) => a.order)) + 1,
      createdAt: Date.now(),
    });
  return (
    <section aria-label={`${loop.name} loop`} className="grid gap-3">
      <header>
        <h2 className="text-[17px] font-medium tracking-tight">{loop.name} loop</h2>
        <p className="text-muted mt-1 max-w-[80ch] text-[13.5px]">{loop.where}</p>
      </header>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={extras.map((a) => a.id)} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] items-stretch gap-3.5">
            <MainAgent loop={loop} />
            {extras.map((a, i) => (
              <ExtraAgent key={a.id} agent={a} n={i + 2} role={loop.extraRole} />
            ))}
            {extras.length < MAX_EXTRA_AGENTS && (
              <button
                type="button"
                onClick={add}
                className="border-dim text-muted hover:text-ink hover:border-muted hover:bg-panel2 min-h-36 rounded-xl border border-dashed text-sm font-medium transition-colors"
              >
                + Add agent to the {loop.name.toLowerCase()} loop
              </button>
            )}
          </div>
        </SortableContext>
      </DndContext>
    </section>
  );
}

export function Component() {
  const loopAgents = useList('loopAgents');
  const tickets = useList('tickets');
  const [selected, setSelected] = useState<LoopId>('plan');
  const extras = (id: LoopId) =>
    loopAgents
      .filter((a) => a.loop === id)
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  const loop = LOOPS.find((l) => l.id === selected)!;
  return (
    <>
      <PageHeader
        title="The factory"
        accent="line."
        lede="Each loop has a main agent that does the work; agents you add to a loop check it, in the order of their numbers. Click a loop to edit its agents. Changes apply to the whole team from the next ticket."
      />
      <div className="grid gap-4 px-6 pb-10">
        <FactoryLine
          selected={selected}
          onSelect={setSelected}
          extras={extras}
          busy={{
            plan: tickets.some((t) => t.planState === 'running'),
            build: tickets.some((t) => t.col === 'doing' && t.claude),
          }}
        />
        <LoopPanel key={loop.id} loop={loop} extras={extras(loop.id)} />
      </div>
    </>
  );
}
