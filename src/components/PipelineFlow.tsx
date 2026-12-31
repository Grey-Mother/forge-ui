import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { STATION_LABEL, STATUS_LABEL, WAITING_FOR_CHECKS } from '../lib/pipeline';
import { GATE_LABEL, GATE_NAME, isUiCheck } from '../lib/pipeline';
import { useNameOf, useRuns } from '../api/queries';
import type { Gate, GateKind, RunUsage, Ticket } from '../api/types';
import { STATIONS } from '../api/types';
import { isWaitingForChecks } from '../lib/board';
import { ago, cx, dateTime } from '../lib/format';
import {
  isAgentOn,
  isOnPlan,
  loopReason,
  passLabel,
  passCount,
  passNodes,
  paymentOf,
  spentOn,
  type PassNode,
  type PassState,
  type StationGate,
  GATE_AFTER,
} from '../lib/passes';
import { rem } from '../lib/scale';
import { CostSummary, StationCosts } from './Costs';
import { GATE_STATUS, GateDetail } from './GateDetail';
import { Detail, PASS_COLOR, runTime, StopDetail } from './RunDetail';
import { Icon } from './ui';

/** Where things are: stations in percent of the width, passes in pixels from the top. */
const COLUMN: number = 100 / STATIONS.length;
const ROW: number = 240;
const TOP: number = 24;
const xOf = ({ station }: PassNode): number => (STATIONS.indexOf(station) + 0.5) * COLUMN;
const yOf = ({ pass }: PassNode): number => TOP + pass * ROW;
/** The way back leaves a stop to the right, clear of its name, and turns in quarter circles. */
const OUT: number = 48;
/** The same from a gate, which has no name under it. */
const GATE_OUT: number = 12;
// NOTE: `ROW` must stay at least four of these, or the way back folds over itself.
const TURN: number = 45;
// NOTE: from a dot's centre to the end of its text: name, how it ended, time and cost, who paid.
const TEXT: number = 91;
// NOTE: a little air under the last stop, or the flow scrolls to show its fourth line.
const AIR: number = 5;

type GateState = Gate['status'] | 'untold' | 'skipped' | 'ahead';

/**
 * Whether a person decides this gate at the ticket's risk; no risk counts as R3.
 * ponytail: forge's pipeline file as it is today. Read `risks` of GET /v1/pipeline if it changes.
 */
const needsPerson = (kind: GateKind, { risk }: Ticket): boolean =>
  risk?.level !== 'R0' && (kind !== 'plan_approval' || risk?.level !== 'R1');

const hasGateOf = ({ gates = [] }: Ticket, kind: GateKind): boolean =>
  gates.some((gate) => gate.kind === kind);

const isPending = ({ state }: PassNode): boolean => state === 'pending';
const isPlanApproval = (kind: GateKind): boolean => kind === 'plan_approval';
const isNeedless = (kind: GateKind, ticket: Ticket): boolean =>
  isPlanApproval(kind) && !needsPerson(kind, ticket);

// NOTE: it opens only for a build with screenshots, which nobody can tell before.
const isUnopenedUiCheck = (kind: GateKind, ticket: Ticket): boolean =>
  isUiCheck(kind) && !hasGateOf(ticket, kind);

const isMerging = (kind: GateKind, { status }: Ticket, { state }: PassNode): boolean =>
  !isUiCheck(kind) && status === 'in_progress' && state === 'succeeded';

function passedState({ gates }: Ticket, { state }: PassNode): GateState {
  const passed: GateState = gates || state === 'skipped' ? 'skipped' : 'untold';

  return passed;
}

/** How a gate without a decision looks while the stop after it is still to come. */
function pendingState(ticket: Ticket, kind: GateKind, from: PassNode): GateState | undefined {
  const { gate, status }: Ticket = ticket;
  // NOTE: an older forge tells the open gate only here.
  if (gate?.kind === kind) return 'open';
  if (isNeedless(kind, ticket)) return 'skipped';
  // NOTE: a person is needed for a run that went wrong, and no gate opens after that one.
  if (status === 'waiting' && !gate) return undefined;
  if (!isMerging(kind, ticket, from)) return 'ahead';
  const passed: GateState = passedState(ticket, from);

  return passed;
}

/** How the gate after a stop looks; undefined where there is none to show. */
function gateState(ticket: Ticket, from: PassNode, to?: PassNode): GateState | undefined {
  const kind: StationGate | undefined = GATE_AFTER[from.station];
  const latest: Gate | undefined = from.gates.at(-1);
  if (!kind) return undefined;
  if (latest) return latest.status;
  if (!to || isUnopenedUiCheck(kind, ticket)) return undefined;
  const undecided: GateState | undefined = isPending(to)
    ? pendingState(ticket, kind, from)
    : passedOver(ticket, kind, from);

  return undecided;
}

function passedOver(ticket: Ticket, kind: GateKind, from: PassNode): GateState {
  const state: GateState = isNeedless(kind, ticket) ? 'skipped' : passedState(ticket, from);

  return state;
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

interface GateWords {
  /** What forge does once a person approves. */
  does: string;
  /** What forge does where nobody has to approve. */
  after: string;
  /** Why nobody was asked at a risk that needs a person. */
  unasked: string;
}

const GATE_WORDS: Record<StationGate, GateWords> = {
  plan_approval: {
    does: 'starts the build',
    after: 'Forge starts the build by itself once Plan succeeds',
    unasked:
      'Forge went on without asking anyone. That happens when the risk was lower then than it is now.',
  },
  ui_check: {
    does: 'starts the review, if the build saved new screenshots',
    after: 'Forge starts the review by itself once the checks pass',
    unasked:
      'Forge went on without asking anyone. That happens when a build saves no new screenshots after an approval, or when its checks do not pass.',
  },
  code_review: {
    does: 'merges the pull requests',
    after: 'Forge merges by itself once Review approves every pull request with passing checks',
    unasked:
      'Forge opened no code review here. That happens when someone merges the pull requests on GitHub.',
  },
};

/** Why a gate has no decision to show: forge passed it by itself, or it is still to come. */
function whyUndecided(ticket: Ticket, node: PassNode, state: GateState): string {
  const kind: StationGate = GATE_AFTER[node.station]!;
  const { does, after, unasked }: GateWords = GATE_WORDS[kind];
  const level = ticket.risk?.level;
  const needed: boolean = needsPerson(kind, ticket);
  const rated: string = level
    ? `This ticket’s risk is ${level}`
    : 'This ticket has no risk level yet, which counts as R3';
  if (state === 'open') return 'It is waiting for a person.';
  if (state === 'untold') return 'It was passed or not needed. This forge does not say which.';
  if (node.state === 'skipped')
    return `${node.label} was skipped, so there was nothing to approve.`;
  if (ticket.status === 'done' && node.state !== 'succeeded')
    return 'Someone merged the pull requests on GitHub, so nobody was asked here.';
  if (!needed) return `${rated}, so it needs no ${GATE_NAME[kind]}. ${after}.`;
  if (state === 'ahead') return `${rated}, so a person approves here before forge ${does}.`;
  return unasked;
}

/** A gate nobody decided, picked: what it is for, and why nobody was asked. */
function UndecidedGate({
  ticket,
  node,
  state,
}: {
  ticket: Ticket;
  node: PassNode;
  state: GateState;
}) {
  const { says, color } = GATE_LOOK[state];
  const ended = node.state === 'succeeded' ? node.run?.finished : undefined;
  return (
    <Detail
      label={GATE_LABEL[GATE_AFTER[node.station]!]}
      where={`pass ${node.pass + 1} · after ${node.label}`}
      chip={says}
      color={color}
    >
      <p className="text-body">{whyUndecided(ticket, node, state)}</p>
      {ended && state === 'skipped' && (
        <p className="text-muted text-caption">
          {node.label} ended <time dateTime={ended}>{dateTime(ended)}</time>, {ago(ended)}.
        </p>
      )}
    </Detail>
  );
}

/** What a gate's mark says to a pointer and to a screen reader. */
function useGateTitle(node: PassNode, says: string): string {
  const nameOf = useNameOf();
  const gate = node.gates.at(-1);
  // NOTE: the two marks keep a right-to-left name from pulling the time after it out of order.
  const by: string = gate?.decided_by ? ` by \u2068${nameOf(gate.decided_by)}\u2069` : '';
  const when: string = gate ? `, ${ago(gate.decided ?? gate.created)}` : '';

  return `${GATE_LABEL[GATE_AFTER[node.station]!]}: ${says}${by}${when}`;
}

const gateX = (node: PassNode): number => xOf(node) + COLUMN / 2;

/** The circle after a stop. A click shows who decided what and when, or why nobody had to. */
function GateMark({
  node,
  state,
  on,
  onSelect,
}: {
  node: PassNode;
  state: GateState;
  on: boolean;
  onSelect: () => void;
}) {
  const { color, says, mark } = GATE_LOOK[state];
  const title: string = useGateTitle(node, says);
  return (
    <li
      className="absolute -translate-1/2"
      style={{ left: `${gateX(node)}%`, top: rem(yOf(node)) }}
    >
      <button
        type="button"
        aria-pressed={on}
        onClick={onSelect}
        title={title}
        aria-label={title}
        className={cx(
          'flow-pop relative grid size-5 place-items-center rounded-full text-micro leading-none font-bold',
          'cursor-pointer before:absolute before:-inset-2',
          state === 'ahead' && 'border-dim border-[1.5px] border-dashed',
        )}
        style={{
          color,
          background: `color-mix(in srgb, ${color} 12%, var(--color-bg))`,
          boxShadow: `${state === 'ahead' ? '' : `0 0 0 1.5px ${color}, `}0 0 0 ${rem(4)} var(--color-bg)${on ? `, 0 0 0 ${rem(5.5)} ${color}` : ''}`,
        }}
      >
        {state === 'open' && (
          <span
            className="animate-breathe absolute -inset-1 rounded-full"
            style={{ boxShadow: `0 0 0 2px color-mix(in srgb, ${color} 40%, transparent)` }}
          />
        )}
        {mark}
      </button>
    </li>
  );
}

const isAsked = (node: PassNode): boolean => node.gates.at(-1)?.status === 'changes_requested';

/** Where the way back leaves from: the gate a person sent the ticket back at, or else the run. */
function leavesFrom(from: PassNode): { x: number; out: number } {
  const start = isAsked(from) ? { x: gateX(from), out: GATE_OUT } : { x: xOf(from), out: OUT };

  return start;
}

/** On the way back: why the ticket went back. Where a person asked for it, their gate has the mark. */
function LoopTag({ from, to, error }: { from: PassNode; to: PassNode; error?: string }) {
  const reason: string = loopReason(from, to, error);
  const { x, out } = leavesFrom(from);
  const asked: boolean = isAsked(from);
  const middle: number = yOf(from) + ROW / 2;
  const bend: number = yOf(from) + ROW / 4;
  return (
    <li>
      {!asked && (
        <span
          className="absolute -translate-1/2"
          style={{ left: `${(xOf(from) + xOf(to)) / 2}%`, top: rem(middle) }}
        >
          <span className="flow-pop bg-bg relative grid size-7.5 place-items-center rounded-full shadow-[0_0_0_1px_var(--color-line)]">
            <i className="bg-claude size-4 rounded-full" />
            <span className="bg-bg text-claude absolute -right-[3px] -bottom-[3px] grid size-3.5 place-items-center rounded-full text-micro leading-none shadow-[inset_0_0_0_1px_var(--color-line)]">
              ↺
            </span>
          </span>
        </span>
      )}
      {/* NOTE: right of the line, where this row is always empty, so no line crosses it. */}
      <span
        title={reason}
        className={cx(
          'text-muted absolute -translate-y-1/2 text-caption',
          // NOTE: after the review gate there is room for one word a line.
          !asked && 'truncate',
        )}
        style={{
          left: `calc(${x}% + ${rem(out + TURN + 10)})`,
          right: 0,
          top: rem(bend),
        }}
      >
        {/* NOTE: the line shows where it went back to. */}
        {reason.split(', back to')[0]}
      </span>
    </li>
  );
}

/** From a stop to the next one: straight on, or round and back to where the next pass starts. */
function wayTo(from: PassNode, to: PassNode, width: number): string {
  const [x1, x2] = [from, to].map((n) => (xOf(n) / 100) * width) as [number, number];
  const [y1, y2] = [yOf(from), yOf(to)];
  if (from.pass === to.pass) return `M${x1} ${y1}H${x2}`;
  const middle: number = (y1 + y2) / 2;
  const { x, out: clear } = leavesFrom(from);
  const start: number = (x / 100) * width;
  const right: number = start + clear;
  const left: number = x2 - OUT;
  const turn: string = `A${TURN} ${TURN} 0 0`;
  const out: string = `M${start} ${y1}H${right}${turn} 1 ${right + TURN} ${y1 + TURN}V${middle - TURN}${turn} 1 ${right} ${middle}`;
  const back: string = `H${left}${turn} 0 ${left - TURN} ${middle + TURN}V${y2 - TURN}${turn} 0 ${left} ${y2}H${x2}`;
  const way: string = `${out}${back}`;

  return way;
}

/** From a run to the gate a person sent it back at. */
function wayToGate(from: PassNode, width: number): string {
  const [x1, x2] = [xOf(from), gateX(from)].map((x) => (x / 100) * width) as [number, number];
  const way: string = `M${x1} ${yOf(from)}H${x2}`;

  return way;
}

/** The lines between the stops, behind them, and a faint one down each station. */
function Lines({ nodes, height }: { nodes: PassNode[]; height: number }) {
  // NOTE: the width in the units of `height`, measured, so that the turns are round at any width.
  const [width, setWidth] = useState(760);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!('ResizeObserver' in window)) return;
    const seen = new ResizeObserver(([entry]) => {
      const box = entry!.contentRect;
      if (box.height) setWidth((box.width * height) / box.height);
    });
    seen.observe(svg.current!);
    return () => seen.disconnect();
  }, [height]);
  return (
    <svg
      ref={svg}
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 size-full"
    >
      {STATIONS.map((s, i) => (
        <path
          key={s}
          d={`M${((i + 0.5) * width) / STATIONS.length} 0V${height}`}
          stroke="var(--color-line)"
          opacity="0.6"
        />
      ))}
      {nodes
        .filter((from, i) => isAsked(from) && nodes[i + 1] && nodes[i + 1]!.pass !== from.pass)
        .map((from) => (
          <path
            key={`gate-${from.key}`}
            d={wayToGate(from, width)}
            fill="none"
            stroke="var(--color-dim)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        ))}
      {nodes.slice(1).map((to, i) => {
        const from: PassNode = nodes[i]!;
        const back: boolean = from.pass !== to.pass;
        const active: boolean = isAgentOn(to.state);
        const ahead: boolean = to.state === 'pending' || to.state === 'skipped';
        return (
          <path
            key={to.key}
            d={wayTo(from, to, width)}
            fill="none"
            stroke={back || active ? 'var(--color-claude)' : 'var(--color-dim)'}
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeDasharray={back || active ? '4 4' : ahead ? '2 5' : undefined}
            opacity={back && !active ? 0.6 : 1}
            className={active ? 'run-live' : undefined}
          />
        );
      })}
    </svg>
  );
}

/** States their colour alone must not tell. */
const NAMED: PassState[] = ['failed', 'incomplete', 'cancelled', 'rejected'];

/** The line under a stop's name: how long its run took and what it cost. */
function Facts({ node, ticket, usage }: { node: PassNode; ticket: Ticket; usage?: RunUsage }) {
  if (node.state === 'pending') return <>Next</>;
  if (node.state === 'skipped') return <>Skipped</>;
  if (!node.run) {
    if (node.station === 'intake') return <>Opened {ago(ticket.created)}</>;
    // NOTE: a budget gate holds its run, or the ticket was cancelled there.
    if (node.station !== 'deploy') return <>{passLabel(node)}</>;
    const pulls = ticket.pull_requests ?? [];
    return (
      <>
        {pulls.length
          ? `${pulls.filter((p) => p.merged).length}/${pulls.length} merged`
          : 'Shipped'}
      </>
    );
  }
  if (node.station === 'deploy' && node.state === 'running') return <>Posting…</>;
  if (node.station === 'deploy' && node.state === 'succeeded') return <>Posted to Slack</>;
  const time = runTime(node.run, node.state);
  const spent: string | undefined = spentOn(node.run, usage);
  if (isAgentOn(node.state))
    return (
      <>
        {node.state === 'requested' ? 'Queued' : 'Working'}
        {time && <> · {time}</>}
      </>
    );
  if (!time && !spent) return NAMED.includes(node.state) ? null : <>{passLabel(node)}</>;
  return (
    <>
      {time}
      {time && spent && ' · '}
      {spent}
    </>
  );
}

/** One stop: a dot on the line, its name and what it took under it. */
function Stop({
  node,
  i,
  ticket,
  usage,
  on,
  onSelect,
}: {
  node: PassNode;
  i: number;
  ticket: Ticket;
  /** The run's tokens, once its full read is in: what a run on a plan shows in place of a cost. */
  usage?: RunUsage;
  on: boolean;
  onSelect: () => void;
}) {
  const color: string = PASS_COLOR[node.state];
  const quiet: boolean = node.state === 'pending' || node.state === 'skipped';
  const payer: string | undefined = node.run && paymentOf(node.run)?.payer;
  const live: boolean = isAgentOn(node.state);
  const named: boolean = NAMED.includes(node.state);
  const ring: string = `0 0 0 ${rem(3)} var(--color-bg)${on ? `, 0 0 0 ${rem(4.5)} ${color}` : ''}`;
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={node.state === 'pending'}
      title={passLabel(node)}
      onClick={onSelect}
      className="run-dot flex flex-col items-center gap-1.5 whitespace-nowrap transition-opacity duration-240"
    >
      <span
        className="flow-pop grid size-5.5 place-items-center"
        style={{ animationDelay: `${i * 0.07}s` }}
      >
        <i
          className={cx(
            live ? 'tk-blob size-5.5' : quiet ? 'size-4' : on ? 'size-3' : 'size-[9px]',
            !live && 'rounded-full',
            quiet && 'border-dim bg-bg border-[1.5px] border-dashed',
          )}
          style={live ? undefined : { background: quiet ? undefined : color, boxShadow: ring }}
        />
      </span>
      <span className="bg-bg flex flex-col items-center px-1 leading-[1.25]">
        <span
          className={cx('text-body', on ? 'font-semibold' : 'font-medium', quiet && 'text-muted')}
        >
          {node.label}
        </span>
        {!quiet && !named && <span className="sr-only">{passLabel(node)}</span>}
        {named && node.run && (
          <span className="text-caption capitalize" style={{ color }}>
            {passLabel(node)}
          </span>
        )}
        <span className="text-muted text-caption tabular-nums">
          <Facts node={node} ticket={ticket} usage={usage} />
        </span>
      </span>
      {payer && <span className="text-muted text-caption">{payer}</span>}
    </button>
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
      if (!ticket.gate) return `Stopped at ${STATION_LABEL[at.station]}`;
      return `Waiting for ${GATE_NAME[ticket.gate.kind]}, opened ${ago(ticket.gate.created)}`;
    case 'in_progress':
      // NOTE: also a build with no pull request to check: forge moves on after a short wait.
      if (isWaitingForChecks(ticket) || (ticket.station === 'build' && at.state === 'succeeded'))
        return WAITING_FOR_CHECKS;
      if (at.state === 'requested') return `${at.label}: waiting for an agent`;
      if (at.state !== 'running') return 'Forge is merging';
      return at.station === 'deploy' ? 'Posting to Slack' : `${at.label}: agent at work`;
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

/** Runs a way back explains with why they failed, which only the run in full tells. */
const hasReason = (node: PassNode): boolean =>
  node.state === 'failed' || node.state === 'incomplete';

/** ← and → go from run to run, Esc back to the latest; not while typing or with a dialog open. */
function useRunKeys(onStep: (by: -1 | 1) => void, onLatest: () => void) {
  const act = useEffectEvent((e: KeyboardEvent) => {
    const at = e.target as HTMLElement;
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    if (at.closest?.('input, textarea, select, [contenteditable="true"], details[open]')) return;
    if (document.querySelector('[role="dialog"], dialog[open]')) return;
    if (e.key === 'ArrowLeft') onStep(-1);
    else if (e.key === 'ArrowRight') onStep(1);
    else if (e.key === 'Escape') onLatest();
    else return;
    e.preventDefault();
  });
  useEffect(() => {
    const listen = (e: KeyboardEvent) => act(e);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);
}

const runsOf = (n: number): string => (n ? `${n} ${n === 1 ? 'run' : 'runs'}` : '\u00a0');

/**
 * The ticket's way down the line, a row per pass: each run with its time and cost, the gates
 * between stations, and the way back where a run failed or a person asked for changes. Beside it,
 * the picked run in full and what each station cost.
 */
export function PipelineFlow({
  ticket,
  picked,
  onPick,
  footer,
  children,
}: {
  ticket: Ticket;
  picked: Picked;
  onPick: (picked: Record<string, string>) => void;
  footer?: ReactNode;
  /** What stands under the flow, beside the run's details where all fits in one view. */
  children?: ReactNode;
}) {
  const nodes: PassNode[] = passNodes(ticket);
  const selected: PassNode = findPicked(nodes, picked);
  const gateAfter = (node: PassNode): GateState | undefined => {
    const next: PassNode | undefined = nodes[nodes.indexOf(node) + 1];
    return gateState(ticket, node, next?.pass === node.pass ? next : undefined);
  };
  // NOTE: the stop whose gate is picked: then the gate shows in place of a run. A gate nobody
  // decided has no id of its own, so it goes by its stop's, also once it opens.
  const gateAt = nodes.find(
    (n) =>
      n.gates.some((g) => g.id === picked.gate) ||
      (!!picked.gate && n.key === picked.gate && gateAfter(n)),
  );
  const reads = useRuns(
    ticket.id,
    nodes.flatMap((n) =>
      n.run && (n === selected || hasReason(n) || isOnPlan(n.run)) ? [n.run] : [],
    ),
  );
  const passes: number = passCount(nodes);
  const height: number = TOP + (passes - 1) * ROW + TEXT + AIR;
  const pickNode = (node: PassNode) =>
    onPick(node.run ? { run: node.run.id } : { station: node.station });
  useRunKeys(
    (by) => {
      const isReached = (n: PassNode): boolean => n.state !== 'pending';
      const at: number = nodes.indexOf(gateAt ?? selected);
      // NOTE: a gate comes after its own run, so back from it is that run.
      const next: PassNode | undefined =
        by > 0
          ? nodes.slice(at + 1).find(isReached)
          : nodes.slice(0, gateAt ? at + 1 : at).findLast(isReached);
      if (next) pickNode(next);
    },
    () => onPick({}),
  );
  // NOTE: the flow scrolls sideways on a narrow screen, and down where the page fits one view: bring the picked stop into view.
  const flow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = flow.current!;
    const stop = box.querySelector('[aria-pressed="true"]')!.getBoundingClientRect();
    const { left, width, top, height: tall } = box.getBoundingClientRect();
    box.scrollLeft += stop.left + stop.width / 2 - left - width / 2;
    box.scrollTop += stop.top + stop.height / 2 - top - tall / 2;
  }, [selected.key, gateAt?.key]);
  return (
    <section
      aria-label="Pipeline"
      className="flow grid gap-4 fit:flex fit:min-h-0 fit:flex-1 fit:flex-col"
    >
      <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
        <div className="min-w-0 flex-1 basis-80">
          <p className="text-subtitle font-semibold">{headline(ticket, nodes)}</p>
          {footer}
        </div>
        <CostSummary ticket={ticket} sentBack={nodes.filter((n) => n.state === 'changes').length} />
      </header>
      <div className="grid items-start gap-x-10 gap-y-4 min-[1100px]:grid-cols-[minmax(0,1fr)_400px] fit:min-h-0 fit:flex-1 fit:grid-rows-[minmax(0,1fr)]">
        <div className="contents fit:flex fit:h-full fit:min-h-0 fit:flex-col fit:gap-4">
          <div ref={flow} className="overflow-x-auto pb-2 fit:min-h-40 fit:overflow-y-auto">
            <div className="min-w-[600px] pl-13">
              <ul
                aria-hidden="true"
                className="bg-bg sticky top-0 z-10 -ml-13 grid grid-cols-5 pb-3 pl-13 text-center"
              >
                {STATIONS.map((s) => (
                  <li key={s}>
                    <span
                      className={cx(
                        'block text-body font-semibold',
                        s === selected.station && 'text-claude',
                      )}
                    >
                      {STATION_LABEL[s]}
                    </span>
                    <span className="text-muted text-caption">
                      {runsOf(ticket.runs.filter((r) => r.station === s).length)}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="relative" style={{ height: rem(height) }}>
                <Lines nodes={nodes} height={height} />
                <ol aria-label="Runs" className="runs">
                  {nodes.map((node, i) => {
                    const before: PassNode | undefined = nodes[i - 1];
                    const after: PassNode | undefined = nodes[i + 1];
                    const onward = after?.pass === node.pass ? after : undefined;
                    const gate = gateAfter(node);
                    const startsPass: boolean = before?.pass !== node.pass;
                    return [
                      startsPass && (
                        <li
                          key={`pass-${node.pass}`}
                          className="text-muted absolute -left-13 -translate-y-1/2 text-caption whitespace-nowrap"
                          style={{ top: rem(yOf(node)) }}
                        >
                          Pass {node.pass + 1}
                        </li>
                      ),
                      <li
                        key={node.key}
                        className="absolute -translate-x-1/2"
                        style={{ left: `${xOf(node)}%`, top: rem(yOf(node) - 11) }}
                      >
                        <Stop
                          node={node}
                          i={i}
                          ticket={ticket}
                          usage={node.run && reads.get(node.run.id)?.run?.usage}
                          on={node === selected && !gateAt}
                          onSelect={() => pickNode(node)}
                        />
                      </li>,
                      gate && (
                        <GateMark
                          key={`gate-${node.key}`}
                          node={node}
                          state={gate}
                          on={node === gateAt}
                          onSelect={() => onPick({ gate: node.gates.at(-1)?.id ?? node.key })}
                        />
                      ),
                      after && !onward && (
                        <LoopTag
                          key={`loop-${node.key}`}
                          from={node}
                          to={after}
                          error={node.run && reads.get(node.run.id)?.run?.error}
                        />
                      ),
                    ];
                  })}
                </ol>
              </div>
            </div>
          </div>
          {children && (
            <div className="order-last col-span-full min-w-0 fit:max-h-[45%] fit:shrink-0">
              {children}
            </div>
          )}
        </div>
        <div className="border-line min-w-0 rounded-[14px] border fit:max-h-full fit:overflow-y-auto">
          {gateAt && !gateAt.gates.length ? (
            <UndecidedGate ticket={ticket} node={gateAt} state={gateAfter(gateAt)!} />
          ) : gateAt ? (
            <GateDetail ticket={ticket} node={gateAt} />
          ) : (
            <StopDetail
              key={selected.key}
              ticket={ticket}
              node={selected}
              read={selected.run && reads.get(selected.run.id)}
              isLatest={nodes.findLast((n) => n.station === selected.station) === selected}
              // NOTE: so the page does not go on to the next run under an open log or result.
              onEnlarge={() => pickNode(selected)}
            />
          )}
          <StationCosts ticket={ticket} />
        </div>
      </div>
    </section>
  );
}
