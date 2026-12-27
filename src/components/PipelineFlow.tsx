import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { useNameOf, useRuns, type RunRead } from '../api/queries';
import type { Gate, GateKind, Station, Ticket } from '../api/types';
import { STATIONS } from '../api/types';
import { isWaitingForChecks } from '../lib/board';
import { ago, cx } from '../lib/format';
import {
  isAgentOn,
  loopReason,
  PASS_LABEL,
  passCount,
  passNodes,
  paymentOf,
  spentOn,
  type PassNode,
  type PassState,
  GATE_AFTER,
} from '../lib/passes';
import { GATE_LABEL, STATION_LABEL, STATUS_LABEL, WAITING_FOR_CHECKS } from '../lib/pipeline';
import { rem } from '../lib/scale';
import { CostSummary, StationCosts } from './Costs';
import { GATE_STATUS, GateDetail } from './GateDetail';
import { PASS_COLOR, runTime, StopDetail } from './RunDetail';
import { Icon } from './ui';

/** The space between two stations, where the lines and the gates are. */
const GAP = 36;
const STAGGER = 0.07;
const delay = (i: number): CSSProperties => ({ animationDelay: `${i * STAGGER}s` });
const col = (station: Station): number => STATIONS.indexOf(station) + 2;
/** Each pass takes two rows: its stations, and the way back that ended it. Row 1 is the header. */
const row = (pass: number): number => pass * 2 + 2;

type GateState = Gate['status'] | 'untold' | 'skipped' | 'ahead';

/** How the gate after a stop looks; undefined where there is none to show. */
function gateState(ticket: Ticket, from: PassNode, to?: PassNode): GateState | undefined {
  const kind: GateKind | undefined = GATE_AFTER[from.station];
  if (!kind) return undefined;
  const latest = from.gates.at(-1);
  if (latest) return latest.status;
  if (!to) return undefined;
  // NOTE: R0 needs no plan approval, though its plan runs.
  if (kind === 'plan_approval' && ticket.risk?.level === 'R0') return 'skipped';
  if (to.state === 'pending') {
    if (ticket.gate?.kind === kind) return 'open';
    // NOTE: a person is needed for a run that went wrong, and no gate opens after that one.
    if (ticket.status === 'waiting' && !ticket.gate) return undefined;
    const merging: boolean = ticket.status === 'in_progress' && from.state === 'succeeded';
    if (!merging) return 'ahead';
  }
  return ticket.gates || from.state === 'skipped' ? 'skipped' : 'untold';
}

const GATE_LOOK: Record<GateState, { color: string; says: string; mark?: ReactNode }> = {
  open: { ...GATE_STATUS.open, mark: '!' },
  approved: { ...GATE_STATUS.approved, mark: <Icon name="check" size={9} strokeWidth={2.6} /> },
  changes_requested: { ...GATE_STATUS.changes_requested, mark: '↺' },
  rejected: { ...GATE_STATUS.rejected, mark: <Icon name="close" size={8} strokeWidth={2.6} /> },
  // NOTE: a forge up to 1.3.0 tells only the open gate.
  untold: {
    color: 'var(--color-dim)',
    says: 'passed or not needed, forge does not say',
    mark: '?',
  },
  skipped: { color: 'var(--color-dim)', says: 'not needed', mark: '–' },
  ahead: { color: 'var(--color-dim)', says: 'still ahead' },
};

/** The diamond after a stop, where a person decides. A click shows who decided what, and when. */
function GateMark({
  node,
  state,
  on,
  onSelect,
}: {
  node: PassNode;
  state: GateState;
  on: boolean;
  onSelect: (gate: Gate) => void;
}) {
  const nameOf = useNameOf();
  const { color, says, mark } = GATE_LOOK[state];
  const gate = node.gates.at(-1);
  // NOTE: the two marks keep a right-to-left name from pulling the time after it out of order.
  const by: string = gate?.decided_by ? ` by \u2068${nameOf(gate.decided_by)}\u2069` : '';
  const when: string = gate ? `, ${ago(gate.decided ?? gate.created)}` : '';
  const title = `${GATE_LABEL[GATE_AFTER[node.station]!]}: ${says}${by}${when}`;
  const filled: boolean = state === 'open' || on;
  const Tag = gate ? 'button' : 'span';
  return (
    <span
      className="absolute top-1/2 left-full z-10 grid -translate-y-1/2"
      style={{ width: rem(GAP) }}
    >
      <Tag
        {...(gate
          ? { type: 'button' as const, 'aria-pressed': on, onClick: () => onSelect(gate) }
          : { role: 'img' })}
        title={title}
        aria-label={title}
        className={cx(
          'relative grid size-5 place-self-center',
          gate &&
            'cursor-pointer transition-transform before:absolute before:-inset-2 hover:scale-125',
        )}
      >
        {state === 'open' && (
          <span
            className="animate-breathe absolute -inset-1 rotate-45 rounded-[5px]"
            style={{ boxShadow: `0 0 0 2px color-mix(in srgb, ${color} 40%, transparent)` }}
          />
        )}
        <span
          className="bg-bg absolute inset-0.5 rotate-45 rounded-[4px]"
          style={{
            boxShadow: `inset 0 0 0 1.5px ${color}${on ? ', 0 0 0 2px var(--color-bg), 0 0 0 3.5px var(--color-ink)' : ''}`,
            background: filled ? color : undefined,
          }}
        />
        <span
          className="relative place-self-center text-micro leading-none font-bold"
          style={{ color: filled ? 'var(--color-bg)' : color }}
        >
          {mark}
        </span>
      </Tag>
    </span>
  );
}

/** The line into a station from the one before it: flowing while an agent works there. */
function Connector({ to, i }: { to: PassNode; i: number }) {
  const active: boolean = isAgentOn(to.state);
  const ahead: boolean = to.state === 'pending' || to.state === 'skipped';
  const color: string = active ? 'var(--color-claude)' : 'var(--color-dim)';
  return (
    <span
      className="absolute top-1/2 right-full h-0.5 -translate-y-1/2"
      style={{ width: rem(GAP) }}
    >
      <span
        className={cx('flow-fill absolute inset-0', active && 'flow-dash')}
        style={{
          ...delay(i),
          background:
            active || ahead
              ? `repeating-linear-gradient(90deg, ${color} 0 4px, transparent 4px 8px)`
              : color,
        }}
      />
    </span>
  );
}

/** The dashed way back from where a pass ended to where the next one starts. */
function LoopBack({ from, to, error }: { from: PassNode; to: PassNode; error?: string }) {
  const reason: string = loopReason(from, to, error);
  const span: number = col(from.station) - col(to.station) + 1;
  // NOTE: the middle of the first and of the last station it spans.
  const half = `calc((100% - ${rem((span - 1) * GAP)}) / ${span * 2})`;
  const line = 'border-human absolute border-dashed';
  return (
    <li
      className="flow-pop relative h-14"
      style={{
        gridRow: row(from.pass) + 1,
        gridColumn: `${col(to.station)} / ${col(from.station) + 1}`,
      }}
    >
      <span
        className={cx(line, 'top-0 h-1/2 border-r-2')}
        style={{ right: `calc(${half} - 1px)` }}
      />
      <span className={cx(line, 'top-1/2 border-t-2')} style={{ left: half, right: half }} />
      <span
        className={cx(line, 'top-1/2 bottom-1 border-l-2')}
        style={{ left: `calc(${half} - 1px)` }}
      />
      <svg
        viewBox="0 0 12 8"
        aria-hidden="true"
        className="text-human absolute bottom-0.5 h-2 w-3 -translate-x-1/2"
        style={{ left: half }}
      >
        <path d="m1 1 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" />
      </svg>
      {/* NOTE: right of the line down, where this row is always empty, so no line crosses it. */}
      <span
        title={reason}
        className="text-human absolute top-1.5 ml-2.5 max-w-80 truncate text-caption font-semibold"
        style={{ left: `calc(100% - ${half})` }}
      >
        ↺ {reason}
      </span>
    </li>
  );
}

/** The line under a stop's name: how long its run took and what it cost. */
function Facts({ node, ticket, read }: { node: PassNode; ticket: Ticket; read?: RunRead }) {
  if (node.state === 'pending') return <>Not started</>;
  if (node.state === 'skipped') return <>Skipped</>;
  if (!node.run) {
    if (node.station === 'intake') return <>Opened {ago(ticket.created)}</>;
    // NOTE: a budget gate holds its run, or the ticket was cancelled there.
    if (node.station !== 'deploy') return <>{PASS_LABEL[node.state]}</>;
    const pulls = ticket.pull_requests ?? [];
    return (
      <>
        {pulls.length
          ? `${pulls.filter((p) => p.merged).length}/${pulls.length} merged`
          : 'Shipped'}
      </>
    );
  }
  const time = runTime(read?.run, node.state);
  const spent: string | undefined = spentOn(node.run, read?.run?.usage);
  if (isAgentOn(node.state))
    return (
      <>
        {node.state === 'requested' ? 'Queued' : 'Working'}
        {time && <> · {time}</>}
      </>
    );
  if (!time && !spent) return <>{PASS_LABEL[node.state]}</>;
  return (
    <>
      {time}
      {time && spent && ' · '}
      {spent}
    </>
  );
}

function Mark({ state }: { state: PassNode['state'] }) {
  if (state === 'succeeded') return <Icon name="check" size={11} strokeWidth={2.2} />;
  if (state === 'failed' || state === 'cancelled' || state === 'rejected')
    return <Icon name="close" size={10} strokeWidth={2.2} />;
  if (state === 'changes') return <span>↺</span>;
  if (state === 'waiting') return <span className="font-bold">!</span>;
  if (state === 'incomplete') return <span className="font-bold">~</span>;
  return null;
}

function Stop({
  node,
  i,
  ticket,
  read,
  on,
  onSelect,
}: {
  node: PassNode;
  i: number;
  ticket: Ticket;
  read?: RunRead;
  on: boolean;
  onSelect: () => void;
}) {
  const color: string = PASS_COLOR[node.state];
  const quiet: boolean = node.state === 'pending' || node.state === 'skipped';
  const payer: string | undefined = node.run && paymentOf(node.run)?.payer;
  const loud: boolean = !quiet && node.state !== 'succeeded';
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={node.state === 'pending'}
      title={PASS_LABEL[node.state]}
      onClick={onSelect}
      className={cx(
        'flow-pop grid w-full gap-1 rounded-xl px-3.5 py-2.5 text-left transition-[background-color,box-shadow] duration-160',
        quiet ? 'border-dim border border-dashed' : 'bg-panel2',
        !on && !quiet && 'hover:[box-shadow:inset_0_0_0_1.5px_var(--color-dim)]',
      )}
      style={{
        ...delay(i),
        boxShadow: on
          ? `inset 0 0 0 2px ${loud ? color : 'var(--color-ink)'}`
          : loud
            ? `inset 0 0 0 1.5px color-mix(in srgb, ${color} 50%, transparent)`
            : undefined,
      }}
    >
      <span className="flex items-center gap-2">
        <i
          className={cx(
            'size-2 shrink-0 rounded-full',
            (isAgentOn(node.state) || node.state === 'waiting') && 'animate-breathe',
          )}
          style={{ background: color }}
        />
        <span className={cx('truncate text-subtitle font-semibold', quiet && 'text-muted')}>
          {node.label}
        </span>
        {!quiet && <span className="sr-only">{PASS_LABEL[node.state]}</span>}
      </span>
      <span className="text-muted flex items-center gap-1.5 text-caption tabular-nums">
        <Mark state={node.state} />
        <span>
          <Facts node={node} ticket={ticket} read={read} />
        </span>
      </span>
      {payer && <span className="text-muted text-caption">{payer}</span>}
    </button>
  );
}

const LEGEND: PassState[] = ['succeeded', 'failed', 'changes', 'waiting', 'running'];

function Legend() {
  return (
    <ul
      aria-label="Legend"
      className="text-muted ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-caption"
    >
      {LEGEND.map((state) => (
        <li key={state} className="flex items-center gap-1.5">
          <i className="size-2 rounded-full" style={{ background: PASS_COLOR[state] }} />
          {PASS_LABEL[state]}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <i className="border-human w-4 border-t-2 border-dashed" />
        loop back
      </li>
    </ul>
  );
}

/** What the ticket is doing right now, in a sentence. */
function headline(ticket: Ticket, nodes: PassNode[]): string {
  const at: PassNode = nodes.findLast((n) => n.state !== 'pending')!;
  switch (ticket.status) {
    case 'done':
      return 'Shipped.';
    case 'ready':
      return 'In the backlog. Start it to send it down the line.';
    case 'waiting':
      if (!ticket.gate) return `${STATION_LABEL[at.station]} needs a person`;
      return `Waiting for ${GATE_LABEL[ticket.gate.kind].toLowerCase()}, opened ${ago(ticket.gate.created)}`;
    case 'in_progress':
      // NOTE: also a build with no pull request to check: forge moves on after a short wait.
      if (isWaitingForChecks(ticket) || (ticket.station === 'build' && at.state === 'succeeded'))
        return WAITING_FOR_CHECKS;
      if (at.state === 'requested') return `${at.label}: waiting for an agent`;
      return at.state === 'running' ? `${at.label}: agent at work` : 'Forge is merging';
    default:
      return at.state === 'rejected'
        ? `Rejected at ${at.label}`
        : `${STATUS_LABEL[ticket.status]} at ${at.label}`;
  }
}

/** What is picked: a gate, a run, or a station, which means its latest stop. */
export type Picked = { gate?: string | null; run?: string | null; station?: string | null };

const findPicked = (nodes: PassNode[], { run, station }: Picked): PassNode => {
  const reached = nodes.filter((n) => n.state !== 'pending');
  return (
    reached.find((n) => n.run && n.run.id === run) ??
    reached.findLast((n) => n.station === station) ??
    reached.at(-1)!
  );
};

/**
 * The ticket's way down the line, a row per pass: each run with its time and cost, the gates
 * between stations, and the way back where a run failed or a person asked for changes. Under it,
 * the picked run in full and what each station cost.
 */
export function PipelineFlow({
  ticket,
  picked,
  onPick,
  footer,
}: {
  ticket: Ticket;
  picked: Picked;
  onPick: (picked: Record<string, string>) => void;
  footer?: ReactNode;
}) {
  const reads = useRuns(ticket.id, ticket.runs);
  const nodes: PassNode[] = passNodes(ticket, (id) => reads.get(id)?.run?.created);
  const selected: PassNode = findPicked(nodes, picked);
  // NOTE: the stop whose gate is picked: then its decisions show in place of a run.
  const gateAt = nodes.find((n) => n.gates.some((g) => g.id === picked.gate));
  const passes: number = passCount(nodes);
  // NOTE: on a narrow screen the flow scrolls sideways: bring the picked stop into view.
  const flow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = flow.current!;
    const stop = box.querySelector('[aria-pressed="true"]')!.closest('li')!;
    box.scrollLeft = stop.offsetLeft - (box.clientWidth - stop.offsetWidth) / 2;
  }, [selected.key, gateAt?.key]);
  const readOf = (node: PassNode) => (node.run ? reads.get(node.run.id) : undefined);
  return (
    <>
      <CostSummary ticket={ticket} passes={passes} />
      <section aria-label="Pipeline" className="panel flow overflow-hidden">
        <header className="border-line flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b px-5 py-3">
          <h2 className="label">pipeline</h2>
          <p className="text-body font-semibold">{headline(ticket, nodes)}</p>
          <Legend />
        </header>
        <div ref={flow} className="relative overflow-x-auto px-5 pt-4 pb-5">
          <ol
            aria-label="Runs"
            className="grid min-w-[840px] items-center"
            style={{ columnGap: GAP, gridTemplateColumns: '44px repeat(5, minmax(0, 1fr))' }}
          >
            {STATIONS.map((s) => (
              <li
                key={s}
                aria-hidden="true"
                className="label pb-2.5 text-center"
                style={{ gridRow: 1, gridColumn: col(s) }}
              >
                {STATION_LABEL[s]}
              </li>
            ))}
            {nodes.map((node, i) => {
              const before: PassNode | undefined = nodes[i - 1];
              const after: PassNode | undefined = nodes[i + 1];
              const gate = gateState(ticket, node, after?.pass === node.pass ? after : undefined);
              const startsPass: boolean = before?.pass !== node.pass;
              return [
                startsPass && (
                  <li
                    key={`pass-${node.pass}`}
                    className="label whitespace-nowrap"
                    style={{ gridRow: row(node.pass), gridColumn: 1 }}
                  >
                    Pass {node.pass + 1}
                  </li>
                ),
                before && startsPass && (
                  <LoopBack
                    key={`loop-${node.pass}`}
                    from={before}
                    to={node}
                    error={readOf(before)?.run?.error}
                  />
                ),
                <li
                  key={node.key}
                  className="relative"
                  style={{ gridRow: row(node.pass), gridColumn: col(node.station) }}
                >
                  {!startsPass && <Connector to={node} i={i} />}
                  <Stop
                    node={node}
                    i={i}
                    ticket={ticket}
                    read={readOf(node)}
                    on={node === selected && !gateAt}
                    onSelect={() =>
                      onPick(node.run ? { run: node.run.id } : { station: node.station })
                    }
                  />
                  {gate && (
                    <GateMark
                      node={node}
                      state={gate}
                      on={node === gateAt}
                      onSelect={({ id }) => onPick({ gate: id })}
                    />
                  )}
                </li>,
              ];
            })}
          </ol>
        </div>
        {footer}
        <div className="border-line grid border-t lg:grid-cols-[minmax(0,1fr)_280px]">
          {gateAt ? (
            <GateDetail ticket={ticket} node={gateAt} />
          ) : (
            <StopDetail
              key={selected.key}
              ticket={ticket}
              node={selected}
              read={readOf(selected)}
              isLatest={nodes.findLast((n) => n.station === selected.station) === selected}
            />
          )}
          <StationCosts ticket={ticket} />
        </div>
      </section>
    </>
  );
}
