import { ago, capital, cx, dateTime, money, plural, shortDay } from '../lib/format';
import { Fragment, useRef, useState, type ReactNode, type RefObject } from 'react';
import { MAX_COMMENT, approveWarning, type Unsent } from '../lib/planComments';
import { CHOICES, GateDialog, doneOf, taskChoice } from './GateDialog';
import { GATE_LABEL, RISK_MEANS, isUiCheck } from '../lib/pipeline';
import type { DecideGate, ProposedPart } from '../api/types';
import { ProposedTasks } from './TaskList';
import { isRepeat } from '../lib/shortcut';
import { Link } from 'react-router';
import {
  useCan,
  useDecideGate,
  useNameOf,
  useRuns,
  useSentDecision,
  useTicketAction,
  useUnsent,
  type TicketRead,
} from '../api/queries';
import type {
  ArtifactSummary,
  Gate,
  GateDecision,
  GateKind,
  OpenGate,
  PullRequest,
  RunSummary,
  Ticket,
  TicketSummary,
} from '../api/types';
import { openable } from '../lib/artifacts';
import * as Board from '../lib/board';
import { isAgentPlan, planVersionsOf, type PlanVersion } from '../lib/planVersions';
import { toast } from '../lib/toast';
import { ArtifactLink } from './ArtifactLink';
import { Markdown } from './Markdown';
import { OlderPlans, PlanStatus } from './PlanVersions';
import { CHECKS, FailedChecks } from './RunDetail';
import { Avatar, ColumnIcon, Icon } from './ui';
import { TryAgain } from './TryAgain';

/** The paper the open ticket and a new one are written on. */
export function Receipt({ children }: { children: ReactNode }) {
  return (
    <div className="tk-receipt flex max-h-full min-h-0 flex-auto flex-col">
      <div className="tk-paper flex min-h-0 flex-auto flex-col overflow-hidden">{children}</div>
    </div>
  );
}

export function ReceiptTop({
  onClose,
  action,
  children,
}: {
  onClose: () => void;
  /** Beside the close button. */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      {children}
      <span className="ml-auto flex items-center gap-1">
        {action}
        <button type="button" aria-label="Close" onClick={onClose} className="tk-icon">
          <Icon name="close" size={12} />
        </button>
      </span>
    </div>
  );
}

/** The plan a person reads and approves: the one attached last, which is the one forge builds. */
export const latestPlan = (ticket?: Ticket): ArtifactSummary | undefined =>
  ticket?.artifacts?.findLast(({ type }) => type === 'plan');

/**
 * Whether the plan read is the one the open gate is about. The gate alone does not say so: a plan
 * can be attached or edited under the same gate.
 */
export const isPlanCurrent = (listed: TicketSummary, { ticket, isFresh }: TicketRead): boolean =>
  isFresh && Board.isAtSameGate(listed, ticket);

export const PLAN_UNREAD: string = 'The newest plan has to be read before a decision.';

export function Cut({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="tk-cut">
      <h3 className="mb-1.5 font-semibold">{title}</h3>
      {children}
    </section>
  );
}

const hasUnsent = (count: number): boolean => count > 0;

interface Reading {
  /** The plan that opens in the reader. */
  plan?: ArtifactSummary;
  unsent: number;
  onPlan: () => void;
}

/** One thing the ticket made. The plan to decide on opens in the reader, the others in a dialog. */
function ArtifactRow({
  artifact,
  label = artifact.name,
  status,
  plan,
  unsent,
  onPlan,
}: Reading & Partial<Omit<PlanVersion, 'plan'>> & { artifact: ArtifactSummary }): ReactNode {
  if (artifact.id !== plan?.id)
    return (
      <div className="tk-row font-medium">
        <Icon name="artifact" size={17} strokeWidth="1.35" className="text-muted" />
        <ArtifactLink artifact={artifact} title={artifact.name}>
          {label}
        </ArtifactLink>
        <PlanStatus status={status} />
      </div>
    );

  return (
    <button type="button" title={artifact.name} className="tk-row" onClick={onPlan}>
      <Icon name="plan" size={17} strokeWidth="1.35" className="text-plan" />
      <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
      {hasUnsent(unsent) && (
        <span className="flex-none text-[12.5px] text-(--tk-ask)">{unsent} not sent</span>
      )}
      <PlanStatus status={status} />
    </button>
  );
}

function Artifacts({
  artifacts,
  versions,
  ticket,
  ...opening
}: Omit<Reading, 'unsent'> & {
  artifacts: ArtifactSummary[];
  versions: PlanVersion[];
  ticket: TicketSummary;
}): ReactNode {
  const { count }: Unsent = useUnsent(ticket);
  const reading: Reading = { ...opening, unsent: count };
  const [newest, ...older]: PlanVersion[] = versions;
  const others: ArtifactSummary[] = artifacts.filter((a) => !isAgentPlan(a));
  const rowOf = ({ plan, label, status }: PlanVersion): ReactNode => (
    <ArtifactRow key={plan.id} {...reading} artifact={plan} label={label} status={status} />
  );

  return (
    <Cut title="Artifacts">
      {newest && rowOf(newest)}
      {/* NOTE: not the bare id, which is the key of the newest row beside it. */}
      <OlderPlans key={`older than ${newest?.plan.id}`} count={older.length}>
        {older.map(rowOf)}
      </OlderPlans>
      {others.map((a) => (
        <ArtifactRow key={a.id} {...reading} artifact={a} />
      ))}
    </Cut>
  );
}

/** What people wrote when they decided its gates. */
function Comments({ gates }: { gates: Gate[] }) {
  const nameOf = useNameOf();
  return (
    <Cut title="Comments">
      <div className="flex flex-col gap-2.5">
        {gates.map((gate) => (
          <div key={gate.id} className="flex gap-[9px]">
            {gate.decided_by && (
              <Avatar name={gate.decided_by} label={nameOf(gate.decided_by)} size={18} />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-muted text-[12.5px]">
                {gate.decided_by && nameOf(gate.decided_by)} · {gate.status.replace('_', ' ')}
              </p>
              <Markdown className="text-body leading-[1.5]">{gate.comment ?? ''}</Markdown>
            </div>
          </div>
        ))}
      </div>
    </Cut>
  );
}

/** The row of a pull request: a link, unless its url from an agent is no http(s) one. */
function PullRow({ pr, children }: { pr: PullRequest; children: ReactNode }) {
  if (!openable(pr.url))
    return (
      <div title={pr.merge_error} className="tk-row">
        {children}
      </div>
    );

  return (
    <a
      href={pr.url}
      target="_blank"
      rel="noopener noreferrer"
      title={pr.merge_error ?? 'Open on GitHub'}
      className="tk-row"
    >
      {children}
      <Icon name="arrow" size={11} className="text-muted" />
    </a>
  );
}

interface PullState {
  icon: 'merged' | 'pr';
  color: string;
  says: string;
}

/** How forge's merge of a pull request went, or else its checks, or nothing yet. */
function pullStateOf({ merged, merge_error, checks }: PullRequest): PullState {
  if (merged) return { icon: 'merged', color: 'text-ok', says: 'Merged' };
  if (merge_error) return { icon: 'pr', color: 'text-bad', says: 'Couldn’t merge' };

  return { icon: 'pr', color: 'text-muted', says: checks ? CHECKS[checks.status].label : '' };
}

function PullStatus({ pr }: { pr: PullRequest }) {
  const { icon, color, says }: PullState = pullStateOf(pr);
  const isBad: boolean = !pr.merged && (!!pr.merge_error || pr.checks?.status === 'failed');

  return (
    <>
      <Icon name={icon} className={color} />
      <span className="min-w-0 truncate font-medium">
        {pr.repository.split('/').pop()}{' '}
        <span className="text-muted font-mono text-caption">#{pr.number}</span>
      </span>
      <span className={cx('ml-auto text-[12.5px]', isBad ? 'text-bad' : 'text-muted')}>{says}</span>
    </>
  );
}

function Pulls({ ticket }: { ticket: TicketSummary }) {
  return (
    <Cut title="Pull requests">
      {ticket.pull_requests?.map((pr) => (
        <Fragment key={pr.url}>
          <PullRow pr={pr}>
            <PullStatus pr={pr} />
          </PullRow>
          <FailedChecks pr={pr} />
        </Fragment>
      ))}
    </Cut>
  );
}

function Details({ ticket }: { ticket: TicketSummary }) {
  const nameOf = useNameOf();
  const { risk } = ticket;
  const facts: [string, string | undefined][] = [
    ['Type', capital(ticket.type)],
    ['Priority', ticket.priority && capital(ticket.priority)],
    ['Tags', ticket.tags.join(', ')],
    ['Risk', risk ? `${risk.level} · ${RISK_MEANS[risk.level]}` : 'Not set, same as R3'],
    ['Why', risk?.reason],
    ['Cost', ticket.cost_usd === undefined ? undefined : money(ticket.cost_usd)],
    ['Created', `${nameOf(ticket.user_id)}, ${shortDay(ticket.created)}`],
    ['Modified', ago(ticket.modified)],
  ];

  return (
    <details open className="tk-cut group py-1.5">
      <summary className="tk-row min-h-8 cursor-pointer list-none justify-between font-semibold [&::-webkit-details-marker]:hidden">
        Details
        <Icon
          name="chevron"
          size={10}
          className="transition-transform duration-160 group-open:rotate-90"
        />
      </summary>
      <dl className="flex flex-col gap-[5px] pt-1 pb-1.5">
        {facts.map(
          ([name, value]) =>
            value && (
              <div key={name} className="flex items-baseline gap-2">
                <dt className="text-muted flex-none">{name}</dt>
                <i
                  aria-hidden="true"
                  className="min-w-3.5 flex-1 border-b-[1.5px] border-dotted border-(--tk-faint)"
                />
                <dd className="min-w-0 text-right font-mono text-caption [overflow-wrap:anywhere]">
                  {value}
                </dd>
              </div>
            ),
        )}
      </dl>
    </details>
  );
}

const hasFailed = ({ status }: RunSummary): boolean =>
  status === 'failed' || status === 'incomplete';

/** Why a ticket stands still with no gate to decide: what its last run said. */
function Stopped({ ticket }: { ticket: Ticket }) {
  const last: RunSummary | undefined = ticket.runs.at(-1);
  const failed: RunSummary[] = last && hasFailed(last) ? [last] : [];
  const read = useRuns(ticket.id, failed).get(last?.id ?? '');
  const why: string =
    read?.run?.error ??
    (Board.isRefused(ticket)
      ? 'The review did not approve the code.'
      : 'Its last run did not get it to the next step.');
  return (
    <Cut title="Why it stopped">
      <p className="text-bad line-clamp-6 whitespace-pre-wrap [overflow-wrap:anywhere]">
        {failed.length && !read?.run && !read?.error ? 'Reading its last run…' : why}
      </p>
      <TryAgain ticket={ticket} />
    </Cut>
  );
}

const FOOTER =
  'flex flex-none flex-col gap-2.5 border-t border-dashed border-(--tk-faint) px-5 pt-3 pb-[22px]';

/** The board's copy of a ticket, with what only its own read has once that is there. */
type PanelTicket = TicketSummary & Pick<Partial<Ticket>, 'gates' | 'runs'>;

/** Without a decision, the ticket was only started. */
export type OnDecided = (rejected: boolean, decision?: GateDecision) => void;

interface Deciding {
  /** What was typed so far under "Request changes" at the open gate. */
  changes: string;
  onChanges: (text: string) => void;
  onPlan?: () => void;
  onDecided: OnDecided;
}

function mergeTip(ticket: PanelTicket): string {
  const mergeError: string | undefined = Board.lastMergeErrorOf(ticket);

  return mergeError
    ? `The merge failed: ${mergeError}. Fix it on GitHub, then approve again.`
    : 'A merge can’t be undone.';
}

/** What an approver chooses between, when the plan has tasks. */
export const tasksTip = ({ length }: ProposedPart[]): string =>
  `Split it into ${plural(length, 'task')}, or build it as one.`;

function wayOn(ticket: PanelTicket): string {
  const way: string = Board.hasTasks(ticket)
    ? tasksTip(ticket.proposed_parts)
    : 'The build starts right away.';

  return way;
}

function planTip(ticket: PanelTicket, hasPlan: boolean, unsent: Unsent): string {
  if (!hasPlan) return 'There is no plan to read. Approving starts the build without one.';
  if (unsent.isPending) return 'Reading the comments on the plan…';
  const tip: string = approveWarning(unsent) ?? wayOn(ticket);

  return tip;
}

const UI_CHECK_TIP: string = 'Look at the screenshots, then approve or ask for changes.';

type ApproveTip = (ticket: PanelTicket, hasPlan: boolean, unsent: Unsent) => string;

/** What happens on an approve, said beside its button. */
const APPROVE_TIP: Record<GateKind, ApproveTip> = {
  plan_approval: planTip,
  ui_check: () => UI_CHECK_TIP,
  code_review: mergeTip,
  budget: ({ cost_usd }) =>
    `It spent ${money(cost_usd)}, which is its limit. Approving lets it spend as much as its limit again.`,
};

const APPROVE: Record<GateKind, string> = {
  plan_approval: 'Approve',
  ui_check: 'Approve',
  code_review: 'Approve and merge',
  budget: 'Approve more budget',
};

/**
 * Sends a person's decision to forge. A toast always says what came of it, since the ticket may be
 * closed or lose its gate meanwhile; a refusal also shows beside the buttons.
 */
export function useDecision(ticket: TicketSummary, gate: OpenGate, onDecided: OnDecided) {
  const { pending, refusal } = useSentDecision(gate.id);
  const problem: string | undefined = refusal && Board.plainReason(refusal.message, ticket);
  const decide = useDecideGate({
    onSuccess: (now, { body }) => {
      const said: string = `${ticket.key}: ${doneOf(gate.kind, body)}.`;
      const hasRejected: boolean = isRejected(body.status);
      toast(now ? Board.moveOutcome(now, 'done') : said);
      // NOTE: a failed merge can be tried again, so its ticket stays open.
      if (!now || !Board.mergeErrorOf(now)) onDecided(hasRejected, body.status);
    },
    onError: ({ message }) => toast(`${ticket.key}: ${Board.plainReason(message, ticket)}`),
  });

  const send = (
    status: GateDecision,
    { comment, split }: Pick<DecideGate, 'comment' | 'split'> = {},
  ): void => {
    // NOTE: forge takes an approve even when the merge then fails, so ask where the ticket is.
    const isMerge: boolean = merges(gate) && status === 'approved';
    decide.mutate({
      ...(isMerge && { ticketId: ticket.id }),
      gateId: gate.id,
      body: { status, ...(split !== undefined && { split }), ...(comment && { comment }) },
    });
  };

  return { send, problem, pending };
}

const rejectTip = ({ pull_requests }: TicketSummary): string =>
  pull_requests?.length
    ? 'This cancels the ticket and closes its open pull requests.'
    : 'This cancels the ticket.';

/** A decision that asks twice, pressed once and not yet confirmed. */
type Armed = Extract<GateDecision, 'approved' | 'rejected'>;

const isApproved = (decision?: GateDecision): boolean => decision === 'approved';
const isRejected = (decision?: GateDecision): boolean => decision === 'rejected';
const isAsking = (decision?: GateDecision): boolean => decision === 'changes_requested';

/** What the footer decides as it is now: what was armed comes first. */
function statusOf(armed: Armed | undefined, asking: boolean): GateDecision {
  if (armed) return armed;
  const status: GateDecision = asking ? 'changes_requested' : 'approved';

  return status;
}

const SURE: Record<GateKind, string> = {
  plan_approval: 'Yes, approve',
  ui_check: 'Yes, approve',
  code_review: 'Yes, merge',
  budget: 'Yes, approve',
};

/** What the button on the right says: the way back from a rejection, but the approval itself. */
function rightLabel(kind: GateKind, { armed, split }: Pick<ArmedState, 'armed' | 'split'>): string {
  if (!armed) return 'Reject';
  const sure: string = split === undefined ? SURE[kind] : taskChoice(split).sure;
  const label: string = isApproved(armed) ? sure : 'Keep it';

  return label;
}

/** What the main button says for each decision; an approval names what it is for. */
const sendLabels = (kind: GateKind, splits: boolean): Record<GateDecision, string> => ({
  approved: splits ? taskChoice(true).label : APPROVE[kind],
  changes_requested: 'Send',
  rejected: 'Yes, reject',
});

const merges = ({ kind }: OpenGate): boolean => kind === 'code_review';
const canAskChanges = ({ kind }: OpenGate): boolean => !!CHOICES[kind].changes_requested;

// NOTE: until the comments are read, nobody can say what an approval leaves behind.
const isIncomplete = (asking: boolean, changes: string, { isPending }: Unsent): boolean =>
  asking ? !changes.trim() : isPending;

interface ArmedState {
  armed?: Armed;
  /** Which approval of a plan with tasks was pressed. */
  split?: boolean;
  setArmed: (next?: Armed, split?: boolean) => void;
  isApproving: boolean;
  asksTwice: boolean;
}

/** What the first of two presses armed. */
function useArmed(gate: OpenGate, unsent: Unsent): ArmedState {
  const [{ armed, split }, setPressed] = useState<Pick<ArmedState, 'armed' | 'split'>>({});
  const setArmed = (next?: Armed, nextSplit?: boolean): void =>
    setPressed({ armed: next, split: nextSplit });

  const isApproving: boolean = isApproved(armed);
  const asksTwice: boolean = merges(gate) || !!approveWarning(unsent);
  // NOTE: what was armed goes when there is nothing left to warn about.
  if (isApproving && !asksTwice) setArmed(undefined);

  return { armed, split, setArmed, isApproving, asksTwice };
}

function ChangesField({
  changes,
  pending,
  onChanges,
}: Pick<Deciding, 'changes' | 'onChanges'> & { pending: boolean }): ReactNode {
  return (
    <textarea
      autoFocus
      value={changes}
      // NOTE: the ticket closes once forge has the decision, so nothing is added meanwhile.
      readOnly={pending}
      maxLength={MAX_COMMENT}
      onChange={(e) => onChanges(e.target.value)}
      placeholder="What should change?"
      aria-label="What to change"
      className="tk-field max-h-40 min-h-[60px]"
    />
  );
}

type AtGate = Deciding & { ticket: TicketSummary; gate: OpenGate; isUnread: boolean };

interface DecisionState {
  pressed: ArmedState;
  unsent: Unsent;
  status: GateDecision;
  asking: boolean;
  pending: boolean;
  wrong?: string;
  arm: (next?: Armed, split?: boolean) => void;
  ask: () => void;
  decide: (split?: boolean) => void;
}

/** What was pressed and typed at the gate so far, and what each press does with it. */
function useDecisionState({ ticket, gate, changes, onDecided }: AtGate): DecisionState {
  const { send, problem, pending } = useDecision(ticket, gate, onDecided);
  const unsent: Unsent = useUnsent(ticket);
  const pressed: ArmedState = useArmed(gate, unsent);
  // NOTE: a refusal was about the choice before this one, unless this one was sent too.
  const [isRefusalOld, setRefusalOld] = useState<boolean>(false);
  const [asking, setAsking] = useState<boolean>(!!changes);
  const status: GateDecision = statusOf(pressed.armed, asking);
  const wrong: string | undefined = isRefusalOld ? undefined : problem;
  const arm = (next?: Armed, split?: boolean): void => {
    pressed.setArmed(next, split);
    setRefusalOld(true);
  };

  const ask = (): void => {
    setAsking(!asking);
    setRefusalOld(true);
  };

  const decide = (split?: boolean): void => {
    // NOTE: a merge that fails can be tried again, and then asks twice again.
    if (pressed.isApproving) pressed.setArmed(undefined);
    setRefusalOld(false);
    const comment: string | undefined = isAsking(status) ? changes.trim() : undefined;
    send(status, { comment, split });
  };

  return { pressed, unsent, status, asking, pending, wrong, arm, ask, decide };
}

function tipAt({ ticket, gate, onPlan, isUnread }: AtGate, state: DecisionState): string {
  if (isUnread) return PLAN_UNREAD;
  const tip: string = isRejected(state.pressed.armed)
    ? rejectTip(ticket)
    : APPROVE_TIP[gate.kind](ticket, !!onPlan, state.unsent);

  return tip;
}

interface FootButtonProps {
  ref?: RefObject<HTMLButtonElement | null>;
  isOff: boolean;
  className: string;
  onPress: () => void;
  children: ReactNode;
}

function FootButton({ ref, isOff, className, onPress, children }: FootButtonProps): ReactNode {
  return (
    <button
      ref={ref}
      type="button"
      disabled={isOff}
      className={cx('tk-btn', className)}
      onClick={(e) => !isRepeat(e) && onPress()}
    >
      {children}
    </button>
  );
}

type ButtonsProps = AtGate & { state: DecisionState };

// NOTE: a plan with tasks has too many buttons for one row, so they share two rows evenly.
const isEven = ({ ticket, state }: Pick<ButtonsProps, 'ticket' | 'state'>): boolean =>
  Board.hasTasks(ticket) && !state.asking;

/** What the main button does, and "Build as one" beside it. */
function useApprovals({ ticket, state }: ButtonsProps): {
  left: RefObject<HTMLButtonElement | null>;
  onLeft: () => void;
  onAsOne: () => void;
} {
  const { pressed, status, arm, decide }: DecisionState = state;
  const { isApproving, asksTwice }: ArmedState = pressed;
  const left: RefObject<HTMLButtonElement | null> = useRef<HTMLButtonElement>(null);
  const split: true | undefined = Board.hasTasks(ticket) || undefined;
  const approve = (isSplit?: boolean): void => {
    if (asksTwice) arm('approved', isSplit);
    else decide(isSplit);
  };

  const onAsOne = (): void => {
    approve(false);
    // NOTE: this button leaves the page once it asks, so the focus goes to the way back.
    if (asksTwice) left.current?.focus();
  };

  const onLeft = (): void => {
    if (isApproving) arm();
    else if (isApproved(status)) approve(split);
    else decide();
  };

  return { left, onLeft, onAsOne };
}

function LeftButtons(props: ButtonsProps): ReactNode {
  const { ticket, gate, changes, isUnread, state }: ButtonsProps = props;
  const { pressed, unsent, status, asking, pending }: DecisionState = state;
  const { armed, isApproving }: ArmedState = pressed;
  const { left, onLeft, onAsOne }: ReturnType<typeof useApprovals> = useApprovals(props);
  const splits: boolean = Board.hasTasks(ticket);
  const cannotSend: boolean = !armed && isIncomplete(asking, changes, unsent);
  const isOff: boolean = pending || isUnread || cannotSend;
  const look: string = isApproving ? 'tk-line' : 'tk-pri';

  return (
    <>
      <FootButton ref={left} isOff={isOff} className={look} onPress={onLeft}>
        {isApproving ? 'Not yet' : sendLabels(gate.kind, splits)[status]}
      </FootButton>
      {splits && !armed && !asking && (
        <FootButton isOff={isOff} className="tk-line" onPress={onAsOne}>
          {taskChoice(false).label}
        </FootButton>
      )}
    </>
  );
}

function ChangesButton({ ticket, gate, onPlan, state }: ButtonsProps): ReactNode {
  const { pressed, asking, ask }: DecisionState = state;
  if (pressed.armed || !canAskChanges(gate)) return null;
  // NOTE: a plan takes its comments in the reader, when there is a plan to open.
  const canAskHere: boolean = !Board.waitsForPlanApproval(ticket) || !onPlan;

  return (
    <button type="button" className="tk-btn tk-line" onClick={asking || canAskHere ? ask : onPlan}>
      {asking ? 'Back' : 'Request changes'}
    </button>
  );
}

function RightButton({ ticket, gate, isUnread, state }: ButtonsProps): ReactNode {
  const { pressed, pending, arm, decide }: DecisionState = state;
  const { armed, split, isApproving }: ArmedState = pressed;
  const quiet: string = cx('text-muted px-2.5', isEven({ ticket, state }) && 'tk-line');
  const look: string = isApproving ? 'tk-pri' : quiet;
  const next: ArmedState['armed'] = isRejected(armed) ? undefined : 'rejected';
  const onRight = (): void => {
    if (isApproving) decide(split);
    else arm(next);
  };

  return (
    <FootButton isOff={pending || isUnread} className={cx('ml-auto', look)} onPress={onRight}>
      {rightLabel(gate.kind, pressed)}
    </FootButton>
  );
}

function ReviewPlan({ onPlan }: Pick<Reading, 'onPlan'>): ReactNode {
  return (
    <button type="button" className="tk-btn tk-line justify-center" onClick={onPlan}>
      <Icon name="plan" size={14} className="text-plan" />
      Review plan
    </button>
  );
}

/**
 * The open gate's decision. A merge, a rejection and a plan approved with comments unsent ask twice,
 * and the second press is always on the other side of the footer. Changes to the code take a comment here.
 */
function Decision(props: AtGate): ReactNode {
  const { ticket, changes, onChanges, onPlan }: AtGate = props;
  const state: DecisionState = useDecisionState(props);
  const { pressed, asking, pending, wrong }: DecisionState = state;
  const { armed }: ArmedState = pressed;
  const even: string | false = isEven({ ticket, state }) && '*:grow *:basis-[45%]';

  return (
    <div className={cx(FOOTER, 'bg-(--tk-ask-bg)')}>
      <p
        role={wrong ? 'alert' : undefined}
        aria-live="polite"
        className={cx('text-[12.5px]', armed || wrong ? 'text-bad' : 'text-muted')}
      >
        {wrong ?? tipAt(props, state)}
      </p>
      {Board.waitsForPlanApproval(ticket) && onPlan && <ReviewPlan onPlan={onPlan} />}
      {asking && !armed && (
        <ChangesField changes={changes} pending={pending} onChanges={onChanges} />
      )}
      <div className={cx('flex flex-wrap items-center gap-1.5', even)}>
        <LeftButtons {...props} state={state} />
        <ChangesButton {...props} state={state} />
        <RightButton {...props} state={state} />
      </div>
    </div>
  );
}

function Start({ ticket, onStarted }: { ticket: TicketSummary; onStarted: () => void }) {
  const act = useTicketAction({ onSuccess: onStarted });
  const move: Board.Move | undefined = Board.moveOf(ticket);
  if (!move) return null;
  return (
    <div className={FOOTER}>
      <button
        type="button"
        className="tk-btn tk-pri self-start"
        disabled={act.isPending}
        onClick={(e) => !isRepeat(e) && act.mutate({ ticket, ...move })}
      >
        Start ticket
      </button>
    </div>
  );
}

/** Says why forge did not let it be read, with a way to ask again. */
export function ReadProblem({
  error,
  trying,
  retry,
}: Pick<TicketRead, 'error' | 'trying' | 'retry'>): ReactNode {
  if (!error) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2">
      {/* NOTE: without the button, whose words change every time it asks: that would say it again. */}
      <p role="alert" className="text-bad min-w-0 flex-1 [overflow-wrap:anywhere]">
        {error.message}
      </p>
      <button type="button" disabled={trying} className="tk-btn tk-line" onClick={retry}>
        {trying ? 'Trying…' : 'Try again'}
      </button>
    </div>
  );
}

// NOTE: the plan comes from another read than the gate, and may still be the one before it.
const isPlanUnread = (ticket: TicketSummary, read: TicketRead): boolean =>
  Board.waitsForPlanApproval(ticket) && !isPlanCurrent(ticket, read);

function UiCheckFooter({
  ticket,
  read,
  onCheck,
}: {
  ticket: PanelTicket;
  read: TicketRead;
  onCheck: () => void;
}): ReactNode {
  // NOTE: the screenshots come from another read than the gate, and may still be the ones before it.
  const isRead: boolean = Board.isAtSameGate(ticket, read.ticket);

  return (
    <div className={cx(FOOTER, 'bg-(--tk-ask-bg)')}>
      <p className="text-muted text-[12.5px]">{UI_CHECK_TIP}</p>
      <button
        type="button"
        disabled={!isRead}
        className="tk-btn tk-pri self-start"
        onClick={onCheck}
      >
        {GATE_LABEL.ui_check}
      </button>
    </div>
  );
}

interface FooterProps extends Deciding {
  ticket: PanelTicket;
  read: TicketRead;
  onCheck: () => void;
}

/** What this person can do at the ticket's open gate. */
function GateFooter({
  ticket,
  gate,
  read,
  onCheck,
  ...deciding
}: FooterProps & { gate: OpenGate }): ReactNode {
  const canDecide: boolean = useCan('gates:decide');
  const isUnread: boolean = isPlanUnread(ticket, read);
  if (!canDecide) return <p className={cx(FOOTER, 'text-muted')}>Waits for an approver.</p>;
  // NOTE: what was typed stays on screen, and only sending it waits.
  if (isUnread && !deciding.changes)
    return <p className={cx(FOOTER, 'text-muted')}>{PLAN_UNREAD}</p>;

  if (isUiCheck(gate.kind)) return <UiCheckFooter ticket={ticket} read={read} onCheck={onCheck} />;

  // NOTE: by gate, so what was armed for one never decides the next.
  return <Decision key={gate.id} ticket={ticket} gate={gate} isUnread={isUnread} {...deciding} />;
}

/** What this person can do about the ticket now. */
function Footer(props: FooterProps): ReactNode {
  const { ticket, onDecided }: FooterProps = props;
  const { gate }: PanelTicket = ticket;
  const canWrite: boolean = useCan('tickets:write');
  if (gate) return <GateFooter {...props} gate={gate} />;
  if (ticket.status === 'ready' && canWrite)
    return <Start ticket={ticket} onStarted={() => onDecided(false)} />;

  return null;
}

function Status({ ticket }: { ticket: TicketSummary }) {
  const isStopped: boolean = Board.isStopped(ticket);
  const isWorking: boolean = Board.isWorking(ticket);
  return (
    <p
      className={cx(
        'flex items-center gap-[7px] font-medium',
        isStopped ? 'text-bad' : Board.isWaiting(ticket) ? 'text-(--tk-ask)' : 'text-muted',
      )}
    >
      {isWorking && <span className="tk-blob mx-px size-3.5" />}
      {ticket.gate && <Icon name="person" size={16} />}
      <span className={cx(isWorking && 'orbit-shimmer tk-shim')}>{Board.standingOf(ticket)}</span>
    </p>
  );
}

function PlannedTasks({ ticket }: { ticket: TicketSummary }): ReactNode {
  if (!Board.hasTasks(ticket)) return null;

  return (
    <Cut title="Tasks">
      <ProposedTasks tasks={ticket.proposed_parts} />
    </Cut>
  );
}

const DOT = 'mt-[7px] size-[5px] flex-none rounded-full bg-(--tk-faint)';

const LANE = 'inline-flex items-center gap-1.5 text-[12.5px] font-medium text-(--tk-text)';

function Lane({ ticket }: { ticket: PanelTicket }): ReactNode {
  if (Board.isOpenEpic(ticket))
    return (
      <span className={LANE}>
        <Icon name="rows" />
        Epic
      </span>
    );

  const id: Board.ColumnId | undefined = Board.columnOf(ticket);
  const column: (typeof Board.COLUMNS)[number] | undefined = Board.COLUMNS.find((c) => c.id === id);
  if (!column) return null;

  return (
    <span title={column.does} className={LANE}>
      <ColumnIcon id={column.id} color={column.color} />
      {column.name}
    </span>
  );
}

function PanelHead({ ticket, onClose }: { ticket: PanelTicket; onClose: () => void }): ReactNode {
  const page: string = `/tickets/${ticket.id}`;
  const action: ReactNode = (
    <Link to={page} className="tk-btn tk-line h-7 px-2.5 text-[12.5px]">
      Open full ticket
      <Icon name="arrow" size={12} />
    </Link>
  );

  return (
    <header className="flex flex-none flex-col gap-[5px] pt-4 pr-3.5 pb-3 pl-5">
      <ReceiptTop onClose={onClose} action={action}>
        <Lane ticket={ticket} />
        <i className="bg-muted size-[3px] rounded-full" />
        <span className="text-muted font-mono text-caption font-medium">{ticket.key}</span>
      </ReceiptTop>
      <h2 className="pr-2.5 text-[18px] leading-[1.3] font-semibold tracking-[-0.015em] [overflow-wrap:anywhere]">
        <Link to={page} className="decoration-1 underline-offset-3 hover:underline">
          {ticket.title}
        </Link>
      </h2>
      <Status ticket={ticket} />
    </header>
  );
}

// NOTE: from the ticket's own read, not the board's copy, so that the plans and their gates match.
function Made({
  ticket,
  full,
  onPlan,
}: Pick<Reading, 'onPlan'> & { ticket: PanelTicket; full: Ticket }): ReactNode {
  const { artifacts = [], gates = [] }: Ticket = full;
  const versions: PlanVersion[] = planVersionsOf(full);
  const plan: ArtifactSummary | undefined = latestPlan(full);
  const commented: Gate[] = gates.filter(({ comment }) => comment);

  return (
    <>
      {Board.isStopped(ticket) && <Stopped ticket={full} />}
      {!!artifacts.length && (
        <Artifacts
          artifacts={artifacts}
          versions={versions}
          plan={plan}
          ticket={ticket}
          onPlan={onPlan}
        />
      )}
      {!!commented.length && <Comments gates={commented} />}
    </>
  );
}

function DoneWhen({ dod }: Pick<TicketSummary, 'dod'>): ReactNode {
  return (
    <Cut title="Definition of done">
      <ul className="flex flex-col gap-[5px]">
        {dod.map((item, i) => (
          <li key={i} className="flex gap-[9px] text-(--tk-text)">
            <i className={DOT} />
            <Markdown className="text-body min-w-0 leading-[1.5]">{item}</Markdown>
          </li>
        ))}
      </ul>
    </Cut>
  );
}

function PanelBody({
  ticket,
  read,
  onPlan,
  children,
}: Pick<PanelProps, 'read' | 'onPlan' | 'children'> & { ticket: PanelTicket }): ReactNode {
  return (
    <div className="mx-5 min-h-0 flex-auto overflow-x-hidden overflow-y-auto border-t border-dashed border-(--tk-faint) pb-3">
      <ReadProblem {...read} />
      {children}
      <PlannedTasks ticket={ticket} />
      <Cut title="Ticket">
        <Markdown className="text-body leading-[1.5] text-(--tk-text)">
          {ticket.description}
        </Markdown>
      </Cut>
      {read.ticket && <Made ticket={ticket} full={read.ticket} onPlan={onPlan} />}
      {!!ticket.pull_requests?.length && <Pulls ticket={ticket} />}
      <DoneWhen dod={ticket.dod} />
      <Details ticket={ticket} />
    </div>
  );
}

type PanelProps = Deciding & {
  /** The ticket as the board's list has it. */
  ticket: TicketSummary;
  /** The same one read on its own, with its plan and its runs. */
  read: TicketRead;
  /** The gate whose decision is open over the page, if one is. */
  gateId?: string;
  onGate: (gateId?: string) => void;
  onPlan: () => void;
  /** Forge took the decision of a UI check. */
  onUiChecked?: (decision: GateDecision) => void;
  onClose: () => void;
  /** What a page adds, on top. */
  children?: ReactNode;
};

// NOTE: kept as it was when opened, so that a decision by someone else does not take what is typed off the screen.
function OpenDecision({ ticket, read, gateId, onGate, onUiChecked }: PanelProps): ReactNode {
  const canDecide: boolean = useCan('gates:decide');
  const [checked, setChecked] = useState<Ticket>();
  const isGateRead: boolean = ticket.gate?.id === gateId && Board.isAtSameGate(ticket, read.ticket);
  if (gateId && !checked && canDecide && isGateRead) setChecked(read.ticket);
  if (!gateId && checked) setChecked(undefined);
  if (!checked) return null;

  return <GateDialog ticket={checked} onUiChecked={onUiChecked} onClose={() => onGate()} />;
}

function PanelFoot(props: Omit<PanelProps, 'ticket'> & { ticket: PanelTicket }): ReactNode {
  const { ticket, read, changes, onChanges, onPlan, onDecided, onGate } = props;
  const plan: ArtifactSummary | undefined = latestPlan(read.ticket);

  return (
    <Footer
      ticket={ticket}
      read={read}
      changes={changes}
      onChanges={onChanges}
      // NOTE: without a plan to open, its changes are asked for right here.
      onPlan={plan && onPlan}
      onDecided={onDecided}
      onCheck={() => onGate(ticket.gate?.id)}
    />
  );
}

/** The open ticket, beside the board: what it is, what it made, and what a person can do. */
export function TicketPanel(props: PanelProps): ReactNode {
  const { ticket: listed, read, onPlan, onClose, children }: PanelProps = props;
  const full: Ticket | undefined = read.ticket;
  // NOTE: the board's copy leads, since a change shows there first.
  const ticket: PanelTicket = { ...listed, gates: full?.gates, runs: full?.runs };

  return (
    <Receipt>
      <PanelHead ticket={ticket} onClose={onClose} />
      <PanelBody ticket={ticket} read={read} onPlan={onPlan}>
        {children}
      </PanelBody>
      <PanelFoot {...props} ticket={ticket} />
      <OpenDecision {...props} />
      <span className="sr-only">Modified {dateTime(ticket.modified)}</span>
    </Receipt>
  );
}
