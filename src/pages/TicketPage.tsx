import { readUnsent, useCan, useDeleteTicket, useTicket, useTicketAction } from '../api/queries';
import { usePauseEpic } from '../api/queries';
import { approveWarning, type Unsent } from '../lib/planComments';
import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { ArtifactSummary } from '../api/types';
import type { GateKind, LinkedTicket, OpenGate, Station, Ticket } from '../api/types';
import { ArtifactLink } from '../components/ArtifactLink';
import { EpicPage } from '../components/EpicPage';
import { ConfirmMergeDialog } from '../components/ConfirmMergeDialog';
import { Dialog } from '../components/Dialog';
import { EditTicketDialog } from '../components/EditTicketDialog';
import { GateDialog, NeedsPerson } from '../components/GateDialog';
import { FoldedMarkdown, Markdown } from '../components/Markdown';
import { PipelineFlow, type Picked } from '../components/PipelineFlow';
import { PlanVersions } from '../components/PlanVersions';
import { ArtifactList, PullList } from '../components/RunDetail';
import { Screenshots } from '../components/Screenshots';
import { TicketLinks } from '../components/TicketLinks';
import { latestPlan } from '../components/TicketPanel';
import { TryAgain } from '../components/TryAgain';
import { Icon, PriorityTag, RiskBadge, StatusBadge, Tag } from '../components/ui';
import { Who } from '../components/Who';
import * as Board from '../lib/board';
import { progressOf, runningText } from '../lib/epics';
import { ago, cx, dateTime } from '../lib/format';
import { STATION_LABEL } from '../lib/pipeline';
import { isAgentPlan, planVersionsOf, type PlanVersion } from '../lib/planVersions';
import { isScreenshot } from '../lib/screenshots';
import { isRepeat } from '../lib/shortcut';
import { toast } from '../lib/toast';

const PANEL_TITLE = 'label border-line border-b px-4 py-2.5';
/** Where the page fits one view, each part scrolls by itself. */
const SCROLLS = 'fit:max-h-full fit:overflow-y-auto';
const SUMMARY = 'label hover:text-ink cursor-pointer px-4 py-2.5 select-none';
/** How many list items show before the rest folds away. */
const FOLD = 4;

/** The first few items, and the rest behind a native disclosure. */
function Folded<T>({ items, render }: { items: T[]; render: (item: T, i: number) => ReactNode }) {
  const rest = items.slice(FOLD);
  return (
    <>
      <ul className="grid gap-1.5">{items.slice(0, FOLD).map(render)}</ul>
      {rest.length > 0 && (
        <details className="mt-1.5">
          <summary className="label hover:text-ink cursor-pointer select-none">
            {rest.length} more
          </summary>
          <ul className="mt-1.5 grid gap-1.5">{rest.map((item, i) => render(item, i + FOLD))}</ul>
        </details>
      )}
    </>
  );
}

function Description({ text }: { text: string }) {
  return (
    <section aria-label="Description" className={cx('panel', SCROLLS)}>
      <h2 className={PANEL_TITLE}>description</h2>
      <div className="px-4 py-3.5">
        <FoldedMarkdown text={text} />
      </div>
    </section>
  );
}

const isEdit = (dialog?: TicketDialog): boolean => dialog === 'edit';
const isCancel = (dialog?: TicketDialog): boolean => dialog === 'cancel';
const isMerge = (dialog?: TicketDialog): boolean => dialog === 'merge';

const ITEM =
  'hover:bg-panel2 flex h-9 items-center rounded-md px-2.5 text-left text-body whitespace-nowrap';

/** Cancelling the ticket in forge; the dialog closes once forge has answered. */
function useCancel(ticket: Ticket, onClose: () => void) {
  const act = useTicketAction();
  const cancel = () =>
    act.mutate(
      { ticket, action: { kind: 'update', body: { status: 'cancelled' } } },
      { onSuccess: () => toast(`${ticket.key} cancelled.`), onSettled: onClose },
    );

  return { cancel, cancelling: act.isPending };
}

/** What forge does on a cancel, said before it is sent: it cannot be taken back. */
function CancelText() {
  return (
    <div className="grid gap-2 p-4 text-body">
      <p>Cancelling stops the ticket for good. Forge then:</p>
      <ul className="text-muted grid list-disc gap-1 pl-5">
        <li>ends the open run as failed,</li>
        <li>rejects the open gate in your name,</li>
        <li>closes the pull requests that are not merged.</li>
      </ul>
      <p className="text-muted">A cancelled ticket cannot be started again.</p>
    </div>
  );
}

/** What a cancelled epic leaves running, as forge cancels none of its tasks. */
function EpicCancelText({ epic }: { epic: Ticket }): ReactNode {
  const { running } = progressOf(epic);

  return (
    <div className="grid gap-2 p-4 text-body">
      {Board.isAny(running) && <p>{runningText(running)}</p>}
      <p>No other task starts, and a cancelled epic cannot be started again.</p>
      {Board.isAny(running) && epic.parts_paused && (
        <p className="text-muted">It is paused already.</p>
      )}
    </div>
  );
}

function CancelButtons({
  what = 'ticket',
  cancelling,
  busy = cancelling,
  onKeep,
  onCancel,
  children,
}: {
  what?: 'ticket' | 'epic';
  /** Something to do in place of the cancel. */
  children?: ReactNode;
  cancelling: boolean;
  /** Whether anything is being sent, the cancel or what is in its place. */
  busy?: boolean;
  onKeep: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="border-line flex flex-wrap justify-end gap-2 border-t px-4 py-3">
      <button type="button" className="btn" onClick={onKeep} disabled={busy}>
        Keep {what}
      </button>
      {children}
      <button type="button" className="btn bg-bad text-white" disabled={busy} onClick={onCancel}>
        {cancelling ? 'Cancelling…' : `Cancel ${what}`}
      </button>
    </div>
  );
}

function CancelDialog({ ticket, onClose }: { ticket: Ticket; onClose: () => void }) {
  const { cancel, cancelling } = useCancel(ticket, onClose);
  return (
    <Dialog
      title={`Cancel ${ticket.key}?`}
      onClose={onClose}
      busy={cancelling}
      className="w-[min(460px,94vw)]"
    >
      <CancelText />
      <CancelButtons cancelling={cancelling} onKeep={onClose} onCancel={cancel} />
    </Dialog>
  );
}

/** As `CancelDialog`, with a pause in its place while tasks of the epic run. */
function CancelEpicDialog({ epic, onClose }: { epic: Ticket; onClose: () => void }): ReactNode {
  const { cancel, cancelling } = useCancel(epic, onClose);
  const { set, isSending } = usePauseEpic(epic);
  const canPause: boolean = Board.isAny(progressOf(epic).running) && !epic.parts_paused;
  const busy: boolean = cancelling || isSending;

  return (
    <Dialog
      title={`Cancel ${epic.key}?`}
      onClose={onClose}
      busy={busy}
      className="w-[min(460px,94vw)]"
    >
      <EpicCancelText epic={epic} />
      <CancelButtons
        what="epic"
        cancelling={cancelling}
        busy={busy}
        onKeep={onClose}
        onCancel={cancel}
      >
        {canPause && (
          <button type="button" className="btn" disabled={busy} onClick={() => set(true, onClose)}>
            Pause instead
          </button>
        )}
      </CancelButtons>
    </Dialog>
  );
}

type TicketDialog = 'edit' | 'cancel' | 'merge';

function MenuItem({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={ITEM} onClick={onClick}>
      {children}
    </button>
  );
}

/** The move forge can make next, by the name of the column it takes the ticket to. */
function MoveItem({
  move,
  busy,
  onMove,
}: {
  move: Board.Move;
  busy: boolean;
  onMove: (move: Board.Move) => void;
}) {
  return (
    <button
      type="button"
      className={ITEM}
      title={`This will ${move.does}`}
      disabled={busy}
      onClick={() => onMove(move)}
    >
      Move to {Board.columnName(move.to)}
    </button>
  );
}

/** Asked in the menu, where Move to Build was pressed, when that would leave comments unsent. */
function ApproveQuestion({
  warning,
  onNo,
  onYes,
}: Pick<PlanQuestion, 'warning'> & Answers): ReactNode {
  return (
    <div className="grid w-64 gap-2 p-2.5">
      <p role="alert" className="text-bad text-body text-pretty">
        {warning}
      </p>
      <div className="flex justify-end gap-2">
        <button type="button" autoFocus className="btn btn-sm" onClick={onNo}>
          Not yet
        </button>
        <button
          type="button"
          className="btn btn-sm btn-pri"
          onClick={(e) => !isRepeat(e) && onYes()}
        >
          Yes, approve
        </button>
      </div>
    </div>
  );
}

/** The menu's own items: what a person can do to the ticket in forge. Delete is added by Actions. */
function TicketMenuItems({
  ticket,
  busy,
  plan,
  pick,
  onMove,
}: Pick<TicketMenu, 'busy' | 'plan' | 'pick' | 'onMove'> & { ticket: Ticket }) {
  const canDecide: boolean = useCan('gates:decide');
  const move: Board.Move | undefined = Board.moveOf(canDecide ? ticket : Board.withoutGate(ticket));
  // NOTE: forge takes no edit and no cancel on a done or cancelled ticket.
  const open: boolean = !Board.isSettled(ticket);
  return (
    <>
      {open && <MenuItem onClick={() => pick('edit')}>Edit</MenuItem>}
      {plan.question && (
        <ApproveQuestion warning={plan.question.warning} onNo={plan.onNo} onYes={plan.onYes} />
      )}
      {move && !plan.question && <MoveItem move={move} busy={busy} onMove={onMove} />}
      {open && <MenuItem onClick={() => pick('cancel')}>Cancel ticket</MenuItem>}
    </>
  );
}

const DELETE_ITEM = 'rounded-md px-2.5 py-1.5 text-left text-body whitespace-nowrap';

/** Deleting the ticket in forge, then going back to the board. */
function useDeleteAndLeave(ticket: Ticket) {
  const remove = useDeleteTicket();
  const navigate = useNavigate();
  const deleteIt = () =>
    remove.mutate(ticket.id, {
      onSuccess: () => {
        toast(`${ticket.key} deleted.`);
        void navigate('/tickets');
      },
    });

  return { deleteIt, deleting: remove.isPending };
}

/** Delete asks twice: the first click arms it, the second deletes. */
function DeleteItem({
  ticket,
  armed,
  onArm,
}: {
  ticket: Ticket;
  armed: boolean;
  onArm: () => void;
}) {
  const { deleteIt, deleting } = useDeleteAndLeave(ticket);
  const onClick: () => void = armed ? deleteIt : onArm;
  return (
    <button
      type="button"
      disabled={deleting}
      onClick={onClick}
      className={cx(DELETE_ITEM, armed ? 'bg-bad text-white' : 'text-bad hover:bg-panel2')}
    >
      {armed ? 'Click again to delete' : 'Delete ticket'}
    </button>
  );
}

interface PlanQuestion {
  warning: string;
  // NOTE: the move it asked about, whatever the ticket does meanwhile.
  move: Board.Move;
}

interface Answers {
  onNo: () => void;
  onYes: () => void;
}

interface PlanMove extends Answers {
  question?: PlanQuestion;
  isReading: boolean;
  approve: (ticketId: string, move: Board.Move) => Promise<void>;
}

/** Approves the plan, but asks first, in the menu, when that would leave comments unsent. */
function usePlanMove(
  menu: RefObject<HTMLDetailsElement | null>,
  send: (move: Board.Move) => void,
): PlanMove {
  const [question, setQuestion] = useState<PlanQuestion>();
  const [isReading, setReading] = useState(false);
  const leave = (move: Board.Move): void => {
    menu.current?.removeAttribute('open');
    send(move);
  };

  const approve = async (ticketId: string, move: Board.Move): Promise<void> => {
    setReading(true);
    const unsent: Unsent = await readUnsent(ticketId);
    setReading(false);
    const warning: string | undefined = approveWarning(unsent);
    if (!warning) {
      leave(move);
      return;
    }

    setQuestion({ warning, move });
    // NOTE: the menu may have been closed while the comments were read.
    menu.current?.setAttribute('open', '');
  };

  const onNo = (): void => setQuestion(undefined);
  const onYes = (): void => {
    onNo();
    if (question) leave(question.move);
  };

  return { question, isReading, approve, onNo, onYes };
}

interface Moves {
  plan: PlanMove;
  busy: boolean;
  onMove: (move: Board.Move) => void;
  onConfirm: () => void;
}

/** Moves the ticket from its menu, after a question where the move needs one. */
function useMoves(
  ticket: Ticket,
  menu: RefObject<HTMLDetailsElement | null>,
  onMerge: () => void,
): Moves {
  const act = useTicketAction();
  const [asked, setAsked] = useState<Board.Move>();
  const send = (move: Board.Move): void => act.mutate({ ticket, action: move.action, to: move.to });
  const plan: PlanMove = usePlanMove(menu, send);
  // NOTE: a confirm keeps the move it asked about, whatever the ticket does meanwhile.
  const onMove = (move: Board.Move): void => {
    if (Board.approvesPlan(ticket, move)) {
      void plan.approve(ticket.id, move);
      return;
    }

    menu.current?.removeAttribute('open');
    setAsked(move);
    if (Board.mergesOnMove(move)) onMerge();
    else send(move);
  };

  const onConfirm = (): void => {
    if (asked) send(asked);
  };

  const busy: boolean = act.isPending || plan.isReading;

  return { plan, busy, onMove, onConfirm };
}

/** The menu's state: which dialog is open, and the moves. */
function useTicketMenu(ticket: Ticket) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [dialog, setDialog] = useState<TicketDialog>();
  const close = () => setDialog(undefined);
  const pick = (which: TicketDialog) => {
    menu.current?.removeAttribute('open');
    setDialog(which);
  };

  const moves: Moves = useMoves(ticket, menu, () => pick('merge'));
  const onConfirm = (): void => {
    close();
    moves.onConfirm();
  };

  // NOTE: what was asked goes when the menu closes.
  const onToggle = (): void => {
    if (!menu.current?.open) moves.plan.onNo();
  };

  return { ...moves, menu, dialog, close, pick, onConfirm, onToggle };
}

type TicketMenu = ReturnType<typeof useTicketMenu>;

function TicketDialogs({
  ticket,
  dialog,
  close,
  onConfirm,
}: Pick<TicketMenu, 'dialog' | 'close' | 'onConfirm'> & {
  ticket: Ticket;
}): ReactNode {
  const cancel: ReactNode = Board.isOpenEpic(ticket) ? (
    <CancelEpicDialog epic={ticket} onClose={close} />
  ) : (
    <CancelDialog ticket={ticket} onClose={close} />
  );

  return (
    <>
      {isEdit(dialog) && <EditTicketDialog ticket={ticket} onClose={close} />}
      {isCancel(dialog) && cancel}
      {isMerge(dialog) && (
        <ConfirmMergeDialog ticket={ticket} onConfirm={onConfirm} onClose={close} />
      )}
    </>
  );
}

interface Rights {
  canWrite: boolean;
  canDelete: boolean;
}

function ActionsMenu({
  ticket,
  menuState,
  canWrite,
  canDelete,
}: Rights & { ticket: Ticket; menuState: TicketMenu }): ReactNode {
  const { menu, onToggle }: TicketMenu = menuState;
  const [armed, setArmed] = useState<boolean>(false);

  return (
    <details
      ref={menu}
      className="relative ml-auto"
      onToggle={() => {
        setArmed(false);
        onToggle();
      }}
    >
      <summary
        aria-label="Ticket actions"
        className="btn btn-sm cursor-pointer list-none px-2.5 [&::-webkit-details-marker]:hidden"
      >
        <span aria-hidden="true" className="tracking-widest">
          •••
        </span>
      </summary>
      <div className="bg-panel absolute right-0 z-10 mt-1.5 grid min-w-44 rounded-xl p-[5px] [box-shadow:var(--shadow-card),var(--shadow-lift-lg)]">
        {canWrite && <TicketMenuItems {...menuState} ticket={ticket} />}
        {canDelete && <DeleteItem ticket={ticket} armed={armed} onArm={() => setArmed(true)} />}
      </div>
    </details>
  );
}

function Actions({ ticket }: { ticket: Ticket }) {
  const menuState: TicketMenu = useTicketMenu(ticket);
  const canWrite: boolean = useCan('tickets:write');
  const canDelete: boolean = useCan('tickets:delete');
  return (
    <>
      {(canWrite || canDelete) && (
        <ActionsMenu
          ticket={ticket}
          menuState={menuState}
          canWrite={canWrite}
          canDelete={canDelete}
        />
      )}
      <TicketDialogs {...menuState} ticket={ticket} />
    </>
  );
}

function ScreenshotsPanel({ ticket }: { ticket: Ticket }): ReactNode {
  return (
    <section aria-label="Screenshots" className="panel">
      <h2 className={PANEL_TITLE}>screenshots</h2>
      <div className="px-4 py-3">
        <Screenshots artifacts={ticket.artifacts ?? []} runs={ticket.runs} />
      </div>
    </section>
  );
}

/** What the ticket's runs made, its plans and images among them, and the pull requests of its latest build. */
function Made({ ticket }: { ticket: Ticket }) {
  const pulls = ticket.pull_requests ?? [];
  const made: ArtifactSummary[] = ticket.artifacts ?? [];
  const artifacts: ArtifactSummary[] = made.filter((a) => !isScreenshot(a));
  const versions: PlanVersion[] = planVersionsOf(ticket);
  const others: ArtifactSummary[] = artifacts.filter((a) => !isAgentPlan(a));
  return (
    <>
      {pulls.length > 0 && (
        <section aria-label="Pull requests" className="panel">
          <h2 className={PANEL_TITLE}>pull requests · {pulls.length}</h2>
          <div className="px-4 py-3">
            <PullList pulls={pulls} />
          </div>
        </section>
      )}
      {made.some(isScreenshot) && <ScreenshotsPanel ticket={ticket} />}
      {artifacts.length > 0 && (
        <section aria-label="Artifacts" className="panel">
          <h2 className={PANEL_TITLE}>artifacts · {artifacts.length}</h2>
          <div className="grid grid-cols-1 gap-1.5 px-4 py-3">
            <PlanVersions versions={versions} />
            {others.length > 0 && <ArtifactList artifacts={others} />}
          </div>
        </section>
      )}
    </>
  );
}

function LinkedPanel({ name, tickets }: { name: string; tickets?: LinkedTicket[] }): ReactNode {
  if (!tickets?.length) return null;
  const title: string = name.toLowerCase();

  return (
    <section aria-label={name} className="panel">
      <h2 className={PANEL_TITLE}>
        {title} · {tickets.length}
      </h2>
      <div className="px-4 py-3">
        <TicketLinks tickets={tickets} />
      </div>
    </section>
  );
}

/** Whether a plan run is still to come or under way. A task has its epic's plan. */
const willPlan = ({ station, status, parent }: Ticket): boolean =>
  !parent &&
  (station === 'intake' || station === 'plan') &&
  (status === 'ready' || status === 'in_progress');

/** Where the plan will look: the ticket's own organization, when forge names it. */
const plannedIn = ({ organization }: Ticket): string =>
  organization ? `The plan picks them, in ${organization}.` : 'The plan picks them.';

/** The repositories the build may change. The plan names them, so there are none before it ran. */
function Repositories({ ticket }: { ticket: Ticket }) {
  return (
    <section aria-label="Repositories" className="panel">
      <h2 className={PANEL_TITLE}>repositories · {ticket.repositories.length}</h2>
      <div className="px-4 py-3">
        {!ticket.repositories.length && (
          <p className="text-muted text-body">{willPlan(ticket) ? plannedIn(ticket) : 'None.'}</p>
        )}
        <Folded
          items={ticket.repositories}
          render={(repo) => (
            <li key={repo}>
              <a
                href={`https://github.com/${repo}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-caption underline-offset-2 [overflow-wrap:anywhere] hover:underline"
              >
                {repo}
              </a>
            </li>
          )}
        />
      </div>
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[84px_minmax(0,1fr)] items-baseline gap-2">
      <dt className="label">{label}</dt>
      <dd className="min-w-0 text-caption [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/** Under the pipeline: what the open gate waits for, and the button for someone who can decide. */
function GateFooter({
  gate,
  station,
  mergeError,
  canDecide,
  onDecide,
}: {
  gate: OpenGate;
  station: Station;
  mergeError?: string;
  canDecide: boolean;
  onDecide: () => void;
}) {
  const whose: string = canDecide ? 'your' : 'an approver’s';
  const waiting: Record<GateKind, string> = {
    plan_approval: `The plan is waiting for ${whose} approval.`,
    ui_check: `The screenshots are waiting for ${whose} check.`,
    code_review: `The code is waiting for ${whose} review.`,
    budget: `The ticket reached its spending cap. ${STATION_LABEL[station]} is waiting for ${whose} approval to spend more.`,
  };
  const failed: string = `The merge failed: ${mergeError}. Fix it on GitHub, then ${canDecide ? 'approve' : 'an approver approves'} again.`;
  return (
    <div className="bg-human/5 mt-2.5 flex flex-wrap items-center gap-3 rounded-xl px-5 py-2.5">
      <p className="text-body mr-auto min-w-0 [overflow-wrap:anywhere]">
        {mergeError && gate.kind === 'code_review' ? failed : waiting[gate.kind]}
      </p>
      {canDecide && (
        <button type="button" className="btn btn-pri" onClick={onDecide}>
          Decide
        </button>
      )}
    </div>
  );
}

function Standing({ ticket }: { ticket: Ticket }): ReactNode {
  const standing: string = Board.standingOf(ticket);
  if (Board.isStopped(ticket)) return <span className="text-bad text-caption">{standing}</span>;
  if (Board.isReadyToStart(ticket)) return <span className="text-ok text-caption">{standing}</span>;

  return <StatusBadge status={ticket.status} checking={Board.isWaitingForChecks(ticket)} />;
}

/** Where the ticket is: its status, or the open gate for someone who can decide it. */
function State({ ticket, onDecide }: { ticket: Ticket; onDecide?: () => void }) {
  return ticket.gate && onDecide ? (
    <span className="bg-human/8 rounded-full px-2.5 py-1">
      <NeedsPerson kind={ticket.gate.kind} onDecide={onDecide} />
    </span>
  ) : (
    <span className="bg-panel2 rounded-full px-2.5 py-1">
      <Standing ticket={ticket} />
    </span>
  );
}

/** The rest of what forge has on the ticket, folded away. */
function Details({ ticket }: { ticket: Ticket }) {
  return (
    <details className="panel">
      <summary className={SUMMARY}>details</summary>
      <dl className="border-line grid gap-2 border-t px-4 py-3">
        <Fact label="type">{ticket.type}</Fact>
        <Fact label="origin">{ticket.origin}</Fact>
        {ticket.organization && <Fact label="organization">{ticket.organization}</Fact>}
        {ticket.risk?.reason && <Fact label="risk">{ticket.risk.reason}</Fact>}
        <Fact label="created">{dateTime(ticket.created)}</Fact>
        <Fact label="changed">{dateTime(ticket.modified)}</Fact>
        <Fact label="auto approve">{ticket.auto_approve ? 'yes' : 'no'}</Fact>
        <Fact label="config">{ticket.pipeline.config.slice(0, 12)}</Fact>
        <Fact label="id">{ticket.id}</Fact>
        <Fact label="pipeline">{ticket.pipeline.id}</Fact>
      </dl>
    </details>
  );
}

/** Which task of which epic the ticket is, with the way there. */
function EpicOf({ parent, part_number }: Pick<Ticket, 'parent' | 'part_number'>): ReactNode {
  if (!parent || !part_number) return null;

  return (
    <p className="text-muted text-[12.5px]">
      Task {part_number} of {parent.parts_total} of{' '}
      <Link
        to={`/tickets/${parent.id}`}
        className="text-ink underline-offset-2 [overflow-wrap:anywhere] hover:underline"
      >
        {parent.key}: {parent.title}
      </Link>
    </p>
  );
}

export function Component(): ReactNode {
  const { id = '' } = useParams();
  const ticket: Ticket = useTicket(id);
  if (!Board.isEpic(ticket)) return <TicketView ticket={ticket} />;

  return (
    <EpicPage ticket={ticket} actions={<Actions key={id} ticket={ticket} />}>
      <Description text={ticket.description} />
      <Made ticket={ticket} />
      <LinkedPanel name="Waits for" tickets={ticket.waits_for} />
      <LinkedPanel name="Waited for by" tickets={ticket.waited_for_by} />
      <Details ticket={ticket} />
    </EpicPage>
  );
}

function TicketView({ ticket }: { ticket: Ticket }): ReactNode {
  const { gate } = ticket;
  const canDecide: boolean = useCan('gates:decide');
  // Follows the ticket as forge moves it, until a run or a station is picked here or in a link.
  const [params, setParams] = useSearchParams();
  const picked: Picked = {
    gate: params.get('gate'),
    run: params.get('run'),
    station: params.get('station'),
  };
  const pick = (to: Record<string, string>) => setParams(to, { replace: true });
  // NOTE: the ticket as it was when its gate was clicked; a poll must not swap the gate under you.
  const [deciding, setDeciding] = useState<Ticket>();
  const decide = () => setDeciding(ticket);
  const mergeError: string | undefined = Board.lastMergeErrorOf(ticket);
  const plan = latestPlan(ticket);

  return (
    <div className="grid grid-cols-1 gap-4 px-6 pt-6 pb-10 fit:-mb-6 fit:flex fit:h-dvh fit:flex-col fit:pb-5">
      <header className="grid gap-2.5">
        <nav aria-label="Breadcrumb" className="label">
          <Link to="/tickets" className="hover:text-ink">
            Tickets
          </Link>{' '}
          / <span className="text-ink font-semibold">{ticket.key}</span>
        </nav>
        <h1 className="text-display font-bold text-balance">{ticket.title}</h1>
        <EpicOf {...ticket} />
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
          <State ticket={ticket} onDecide={canDecide ? decide : undefined} />
          {plan && (
            <ArtifactLink artifact={plan} className="btn btn-sm">
              <Icon name="plan" size={14} className="text-plan" />
              Open plan
            </ArtifactLink>
          )}
          <span className="text-muted flex items-center gap-1.5 text-caption">
            created by
            <Who email={ticket.user_id} size={18} />
          </span>
          <PriorityTag prio={ticket.priority} />
          {ticket.risk && <RiskBadge risk={ticket.risk} />}
          {ticket.tags.map((tag) => (
            <Tag key={tag} name={tag} />
          ))}
          <span className="label" title={`Created ${dateTime(ticket.created)}`}>
            changed <time dateTime={ticket.modified}>{ago(ticket.modified)}</time>
          </span>
          {/* NOTE: another ticket has its own menu, so what was asked about this one goes. */}
          <Actions key={ticket.id} ticket={ticket} />
        </div>
      </header>

      <PipelineFlow
        ticket={ticket}
        picked={picked}
        onPick={pick}
        footer={
          (gate && (
            <GateFooter
              gate={gate}
              station={ticket.station}
              mergeError={mergeError}
              canDecide={canDecide}
              onDecide={decide}
            />
          )) ||
          (Board.isStopped(ticket) && <TryAgain ticket={ticket} />)
        }
      >
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px] fit:h-full fit:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] fit:grid-rows-[minmax(0,1fr)]">
          <Description text={ticket.description} />

          <div className="grid grid-cols-1 gap-4 fit:contents">
            <section aria-label="Done when" className={cx('panel', SCROLLS)}>
              <h2 className={PANEL_TITLE}>done when · {ticket.dod.length}</h2>
              <div className="px-4 py-3 text-body">
                <Folded
                  items={ticket.dod}
                  render={(item, i) => (
                    <li key={i} className="flex gap-2">
                      <i className="border-dim mt-1 size-3 shrink-0 rounded-sm border" />
                      <Markdown>{item}</Markdown>
                    </li>
                  )}
                />
              </div>
            </section>

            <div className={cx('grid grid-cols-1 gap-4 fit:-m-px fit:p-px fit:pb-1', SCROLLS)}>
              <Made ticket={ticket} />

              <LinkedPanel name="Waits for" tickets={ticket.waits_for} />

              <LinkedPanel name="Waited for by" tickets={ticket.waited_for_by} />

              <Repositories ticket={ticket} />

              <Details ticket={ticket} />
            </div>
          </div>
        </div>
      </PipelineFlow>
      {deciding && <GateDialog ticket={deciding} onClose={() => setDeciding(undefined)} />}
    </div>
  );
}
