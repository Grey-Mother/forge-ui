import { useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useDeleteTicket, useTicket, useTicketAction } from '../api/queries';
import type { PullRequest, Station, Ticket } from '../api/types';
import { ConfirmMergeDialog } from '../components/ConfirmMergeDialog';
import { Dialog } from '../components/Dialog';
import { EditTicketDialog } from '../components/EditTicketDialog';
import { Markdown } from '../components/Markdown';
import { STEP_COLOR, StationTrack } from '../components/StationTrack';
import { Avatar, PriorityTag, RiskBadge, StatusBadge, Tag } from '../components/ui';
import { openable } from '../lib/artifacts';
import { columnName, isSettled, mergesOnMove, moveOf, type Move } from '../lib/board';
import { ago, cx } from '../lib/format';
import { STATION_LABEL } from '../lib/pipeline';
import { toast } from '../lib/toast';

const date = (iso: string) => new Date(iso).toLocaleString();
const PANEL_TITLE = 'label border-line border-b px-4 py-2.5';
const SUMMARY = 'label hover:text-ink cursor-pointer px-4 py-2.5 select-none';
/** How many list items show before the rest folds away. */
const FOLD = 4;

// What forge does not serve yet, in a word each.
const COMING = [
  ['Linked artifacts', 'GM-020'],
  ['Plan and review notes', 'run output'],
  ['Plan comments', 'not planned'],
] as const;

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

function Runs({ ticket, station }: { ticket: Ticket; station: Station }) {
  const runs = ticket.stations.filter((r) => r.name === station);
  const agentless = station === 'intake' || station === 'deploy';
  return (
    <div className="border-line border-t px-4 py-3">
      <h3 className="label mb-2">{STATION_LABEL[station]} runs</h3>
      {runs.length ? (
        <ul className="grid gap-1.5">
          {runs.map((run) => (
            <li key={run.id} className="flex flex-wrap items-baseline gap-x-3 text-[13px]">
              <span className="tabular-nums">Attempt {run.attempt}</span>
              <span
                className="inline-flex items-center gap-1.5 font-mono text-[12px]"
                style={{ color: STEP_COLOR[run.status] }}
              >
                <i className="size-1.5 rounded-full bg-current" />
                {run.status}
              </span>
              <span className="label ml-auto [overflow-wrap:anywhere]">{run.id}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-soft text-[13px]">{agentless ? 'No agent runs here.' : 'No runs.'}</p>
      )}
    </div>
  );
}

function Description({ text }: { text: string }) {
  const long = text.length > 420 || text.split('\n').length > 8;
  const [open, setOpen] = useState(false);
  return (
    <section aria-label="Description" className="panel">
      <h2 className={PANEL_TITLE}>description</h2>
      <div className="px-4 py-3.5">
        <div
          className={cx(
            long &&
              !open &&
              'max-h-36 overflow-hidden [mask-image:linear-gradient(#000_60%,transparent)]',
          )}
        >
          <Markdown>{text}</Markdown>
        </div>
        {long && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="btn btn-sm mt-2.5"
          >
            {open ? 'Show less' : 'Show more'}
          </button>
        )}
      </div>
    </section>
  );
}

const isEdit = (dialog?: TicketDialog): boolean => dialog === 'edit';

const isCancel = (dialog?: TicketDialog): boolean => dialog === 'cancel';

const isMerge = (dialog?: TicketDialog): boolean => dialog === 'merge';

const ITEM = 'hover:bg-panel2 rounded-md px-2.5 py-1.5 text-left text-[13px] whitespace-nowrap';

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
    <div className="grid gap-2 p-4 text-[13.5px]">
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

function CancelButtons({
  cancelling,
  onKeep,
  onCancel,
}: {
  cancelling: boolean;
  onKeep: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="border-line flex justify-end gap-2 border-t px-4 py-3">
      <button type="button" className="btn" onClick={onKeep} disabled={cancelling}>
        Keep ticket
      </button>
      <button
        type="button"
        className="btn bg-bad text-white"
        disabled={cancelling}
        onClick={onCancel}
      >
        {cancelling ? 'Cancelling…' : 'Cancel ticket'}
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
  move: Move;
  busy: boolean;
  onMove: (move: Move) => void;
}) {
  return (
    <button
      type="button"
      className={ITEM}
      title={`This will ${move.does}`}
      disabled={busy}
      onClick={() => onMove(move)}
    >
      Move to {columnName(move.to)}
    </button>
  );
}

/** The menu's own items: what a person can do to the ticket in forge. Delete is added by Actions. */
function TicketMenuItems({
  ticket,
  move,
  busy,
  onPick,
  onMove,
}: {
  ticket: Ticket;
  move?: Move;
  busy: boolean;
  onPick: (dialog: TicketDialog) => void;
  onMove: (move: Move) => void;
}) {
  // NOTE: forge takes no edit and no cancel on a done or cancelled ticket.
  const open: boolean = !isSettled(ticket);
  return (
    <>
      {open && <MenuItem onClick={() => onPick('edit')}>Edit</MenuItem>}
      {move && <MoveItem move={move} busy={busy} onMove={onMove} />}
      {open && <MenuItem onClick={() => onPick('cancel')}>Cancel ticket</MenuItem>}
    </>
  );
}

const DELETE_ITEM = 'rounded-md px-2.5 py-1.5 text-left text-[13px] whitespace-nowrap';

/** Deleting the ticket in forge, then going back to the board. */
function useDeleteAndLeave(ticket: Ticket) {
  const remove = useDeleteTicket();
  const navigate = useNavigate();
  const deleteIt = () =>
    remove.mutate(ticket.id, {
      onSuccess: () => {
        toast(`${ticket.key} deleted.`);
        void navigate('/');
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

/** The menu's state: which dialog is open, and the move a merge confirm was opened for. */
function useTicketMenu(ticket: Ticket) {
  const act = useTicketAction();
  const menu = useRef<HTMLDetailsElement>(null);
  const [dialog, setDialog] = useState<TicketDialog>();
  const [merge, setMerge] = useState<Move>();
  const close = () => setDialog(undefined);
  const pick = (which: TicketDialog) => {
    menu.current?.removeAttribute('open');
    setDialog(which);
  };

  const send = (move: Move) => act.mutate({ ticket, action: move.action, to: move.to });
  // NOTE: a move to Done merges the pull requests, so it asks first, and keeps the move it asked about.
  const onMove = (move: Move) => {
    if (!mergesOnMove(move)) {
      menu.current?.removeAttribute('open');
      send(move);
      return;
    }

    setMerge(move);
    pick('merge');
  };

  const onMerge = () => {
    close();
    if (merge) send(merge);
  };

  return { menu, dialog, busy: act.isPending, close, pick, onMove, onMerge };
}

function Actions({ ticket }: { ticket: Ticket }) {
  const { menu, dialog, busy, close, pick, onMove, onMerge } = useTicketMenu(ticket);
  const [armed, setArmed] = useState(false);
  const move: Move | undefined = moveOf(ticket);
  return (
    <>
      <details ref={menu} className="relative ml-auto" onToggle={() => setArmed(false)}>
        <summary
          aria-label="Ticket actions"
          className="btn btn-sm cursor-pointer list-none px-2.5 [&::-webkit-details-marker]:hidden"
        >
          <span aria-hidden="true" className="tracking-widest">
            •••
          </span>
        </summary>
        <div className="bg-panel shadow-lift absolute right-0 z-10 mt-1.5 grid min-w-44 rounded-lg p-1">
          <TicketMenuItems ticket={ticket} move={move} busy={busy} onPick={pick} onMove={onMove} />
          <DeleteItem ticket={ticket} armed={armed} onArm={() => setArmed(true)} />
        </div>
      </details>
      {isEdit(dialog) && <EditTicketDialog ticket={ticket} onClose={close} />}
      {isCancel(dialog) && <CancelDialog ticket={ticket} onClose={close} />}
      {isMerge(dialog) && (
        <ConfirmMergeDialog ticket={ticket} onConfirm={onMerge} onClose={close} />
      )}
    </>
  );
}

/** A pull request by its repo and number, linked when its url can be opened. */
function PullLink({ pull }: { pull: PullRequest }) {
  const name: string = `${pull.repo}#${pull.number}`;
  // NOTE: the url is agent output, so only an http(s) one becomes a link.
  if (!openable(pull.url))
    return <span className="font-mono text-[12px] [overflow-wrap:anywhere]">{name}</span>;
  return (
    <a
      href={pull.url}
      target="_blank"
      rel="noopener noreferrer"
      className="font-mono text-[12px] underline-offset-2 [overflow-wrap:anywhere] hover:underline"
    >
      {name}
    </a>
  );
}

/** The pull requests of the ticket's latest build, with how forge's merge of each went. */
function PullRequests({ ticket }: { ticket: Ticket }) {
  const pulls: PullRequest[] = ticket.pull_requests ?? [];
  if (!pulls.length) return null;
  return (
    <section aria-label="Pull requests" className="panel">
      <h2 className={PANEL_TITLE}>pull requests · {pulls.length}</h2>
      <ul className="grid gap-1.5 px-4 py-3">
        {pulls.map((pull) => (
          <li key={pull.url} className="text-[12.5px]">
            <PullLink pull={pull} />
            {pull.merged && <span className="text-ok ml-2">merged</span>}
            {pull.merge_error && (
              <span className="text-bad ml-2">merge failed: {pull.merge_error}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[84px_minmax(0,1fr)] items-baseline gap-2">
      <dt className="label">{label}</dt>
      <dd className="min-w-0 text-[12.5px] [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

export function Component() {
  const { id = '' } = useParams();
  const ticket = useTicket(id);
  // Follows the ticket as forge moves it, until you pick a station yourself.
  const [picked, setPicked] = useState<Station>();
  const station = picked ?? ticket.station;
  const move: Move | undefined = moveOf(ticket);

  return (
    <div className="grid gap-4 px-6 pt-6 pb-10">
      <header className="grid gap-2.5">
        <nav aria-label="Breadcrumb" className="label">
          <Link to="/tickets" className="hover:text-ink">
            Tickets
          </Link>{' '}
          / <span className="text-ink font-medium">{ticket.key}</span>
        </nav>
        <h1 className="text-[22px] leading-tight font-medium tracking-tight text-balance">
          {ticket.title}
        </h1>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
          <span className="bg-panel2 rounded-full px-2.5 py-1">
            <StatusBadge status={ticket.status} />
          </span>
          <span className="text-muted flex items-center gap-1.5 text-[12.5px]">
            <Avatar name={ticket.user_id} size={18} />
            {ticket.user_id}
          </span>
          <PriorityTag prio={ticket.priority} />
          {ticket.risk && <RiskBadge risk={ticket.risk} />}
          {ticket.tags.map((tag) => (
            <Tag key={tag} name={tag} />
          ))}
          <span className="label" title={`Created ${date(ticket.created)}`}>
            changed <time dateTime={ticket.modified}>{ago(ticket.modified)}</time>
          </span>
          <Actions ticket={ticket} />
        </div>
      </header>

      <section aria-label="Pipeline" className="panel">
        <div className="@container px-2 py-3">
          <StationTrack ticket={ticket} selected={station} onSelect={setPicked} />
        </div>
        <Runs ticket={ticket} station={station} />
        {ticket.status === 'waiting' && (
          <p className="border-line text-human border-t px-4 py-2.5 text-[13px]">
            Needs a person
            {move && (
              <span className="text-muted">
                {' '}
                · to {move.does}, choose Move to {columnName(move.to)} in the ••• menu
              </span>
            )}
          </p>
        )}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Description text={ticket.description} />

        <div className="grid gap-4">
          <section aria-label="Done when" className="panel">
            <h2 className={PANEL_TITLE}>done when · {ticket.dod.length}</h2>
            <div className="px-4 py-3 text-[13px]">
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

          <PullRequests ticket={ticket} />

          <section aria-label="Repositories" className="panel">
            <h2 className={PANEL_TITLE}>repositories · {ticket.repositories.length}</h2>
            <div className="px-4 py-3">
              <Folded
                items={ticket.repositories}
                render={(repo) => (
                  <li key={repo}>
                    <a
                      href={`https://github.com/${repo}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-[12px] underline-offset-2 [overflow-wrap:anywhere] hover:underline"
                    >
                      {repo}
                    </a>
                  </li>
                )}
              />
            </div>
          </section>

          <details className="panel">
            <summary className={SUMMARY}>details</summary>
            <dl className="border-line grid gap-2 border-t px-4 py-3">
              <Fact label="type">{ticket.type}</Fact>
              <Fact label="origin">{ticket.origin}</Fact>
              {ticket.risk?.reason && <Fact label="risk">{ticket.risk.reason}</Fact>}
              <Fact label="created">{date(ticket.created)}</Fact>
              <Fact label="changed">{date(ticket.modified)}</Fact>
              <Fact label="auto approve">{ticket.auto_approve ? 'yes' : 'no'}</Fact>
              <Fact label="config">{ticket.config_version ?? 'not pinned'}</Fact>
              <Fact label="id">{ticket.id}</Fact>
              <Fact label="pipeline">{ticket.pipeline_id}</Fact>
            </dl>
          </details>

          <details className="border-line rounded-xl border border-dashed">
            <summary className={SUMMARY}>coming with forge</summary>
            <ul className="border-line grid gap-1.5 border-t border-dashed px-4 py-3 text-[12.5px]">
              {COMING.map(([what, when]) => (
                <li key={what} className="flex justify-between gap-3">
                  <span className="text-muted">{what}</span>
                  <span className="label">{when}</span>
                </li>
              ))}
            </ul>
          </details>
        </div>
      </div>
    </div>
  );
}
