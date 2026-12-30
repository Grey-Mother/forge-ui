import { useEffect, useState, type ReactNode } from 'react';
import type { RunRead } from '../api/queries';
import type {
  ArtifactSummary,
  ChecksStatus,
  PullRequest,
  ReviewVerdict,
  Run,
  RunUsage,
  RunSummary,
  Ticket,
} from '../api/types';
import { openable } from '../lib/artifacts';
import { ago, cx, dateTime, duration } from '../lib/format';
import { TOKEN_FIELDS, isRunning, passLabel, paymentOf } from '../lib/passes';
import type { PassState, PassNode, Payment } from '../lib/passes';
import { channelName, STATION_LABEL, type StepState } from '../lib/pipeline';
import { isAgentOn, isOnPlan, spentOn } from '../lib/passes';
import { isSamePull, pullName } from '../lib/board';
import { ArtifactLink } from './ArtifactLink';
import { FoldedMarkdown, Markdown } from './Markdown';
import { RunLog } from './RunLog';
import { Json } from './Json';
import { Icon } from './ui';

const STEP_COLOR: Record<StepState, string> = {
  pending: 'var(--color-dim)',
  skipped: 'var(--color-dim)',
  cancelled: 'var(--color-soft)',
  requested: 'var(--color-claude)',
  running: 'var(--color-claude)',
  waiting: 'var(--color-human)',
  succeeded: 'var(--color-ok)',
  incomplete: 'var(--color-warn)',
  failed: 'var(--color-bad)',
};

export const PASS_COLOR: Record<PassState, string> = {
  ...STEP_COLOR,
  changes: 'var(--color-warn)',
  rejected: 'var(--color-bad)',
};

const TICK_MS = 15_000;

/** How long a run has been going, kept current while it is on screen. */
function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return <>{duration(now - Date.parse(since))}</>;
}

/** How long a run took, or has been going; undefined when that is not known. */
export function runTime(run: RunSummary | undefined, state: PassState): ReactNode {
  if (!run?.started) return undefined;
  if (run.finished) return duration(Date.parse(run.finished) - Date.parse(run.started));
  return isAgentOn(state) ? <Elapsed since={run.started} /> : undefined;
}

const VERDICT: Record<ReviewVerdict, { label: string; className: string }> = {
  approve: { label: 'approves', className: 'text-ok' },
  request_changes: { label: 'asks for changes', className: 'text-warn' },
  comment: { label: 'comments', className: 'text-muted' },
};

export const CHECKS: Record<ChecksStatus, { label: string; className: string }> = {
  pending: { label: 'Checks running', className: 'text-muted' },
  passed: { label: 'Checks passed', className: 'text-ok' },
  failed: { label: 'Checks failed', className: 'text-bad' },
  none: { label: 'No checks', className: 'text-muted' },
};

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value : undefined;

type Item = Record<string, unknown>;
const isItem = (value: unknown): value is Item => typeof value === 'object' && value !== null;
/** A list in a result. Forge 1.0 kept a result as sent, so it may be no list, or hold anything. */
const itemsOf = (value: unknown): Item[] =>
  Array.isArray(value) ? (value as unknown[]).filter(isItem) : [];

/** A url from an agent: only an http(s) one becomes a link. */
export function OutLink({ href, children }: { href?: string; children: string }) {
  const className = 'min-w-0 font-mono text-caption [overflow-wrap:anywhere]';
  if (!href || !openable(href)) return <span className={className}>{children}</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cx(className, 'underline-offset-2 hover:underline')}
    >
      {children}
    </a>
  );
}

function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="label">{label}</dt>
      <dd className="text-title font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

/** Who paid, and why not the plan. Nothing for a run from before forge took AI plans. */
function PaidBy({ run }: { run: RunSummary }): ReactNode {
  const payment: Payment | undefined = paymentOf(run);
  if (!payment) return null;

  return (
    <Meta label="payment">
      {payment.payer}
      {payment.reason && (
        <span className="text-muted block text-caption font-normal">{payment.reason}</span>
      )}
    </Meta>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="label mb-1.5">{title}</h4>
      {children}
    </div>
  );
}

function Disclosure({
  title,
  flush = false,
  children,
}: {
  title: string;
  /** The content reaches the edges, as one with its own background does. */
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="border-line overflow-hidden rounded-lg border">
      <summary className="label hover:text-ink cursor-pointer px-3 py-2 select-none rounded-lg -outline-offset-2">
        {title}
      </summary>
      <div className={cx('border-line border-t', !flush && 'px-3 py-2.5')}>{children}</div>
    </details>
  );
}

/** The items of a result that name a pull request. An older forge called it `repo`, and stored runs keep that. */
const pullsIn = (value: unknown): (Item & PullRequest)[] =>
  itemsOf(value).flatMap((item) => {
    const repository = textOf(item.repository) ?? textOf(item.repo);
    return repository && typeof item.number === 'number'
      ? [{ ...item, repository, number: item.number, url: textOf(item.url) ?? '' }]
      : [];
  });

/** The checks that failed on an unmerged pull request, each a link to its log. */
export function FailedChecks({ pr: { merged, checks } }: { pr: PullRequest }) {
  if (merged || !checks?.failed.length) return null;
  return (
    <ul aria-label="Failed checks" className="grid grid-cols-1 gap-0.5 pl-[21px]">
      {checks.failed.map((check, i) => (
        <li key={i}>
          <OutLink href={check.url}>{check.name}</OutLink>
        </li>
      ))}
    </ul>
  );
}

/** Which of the unmerged pull requests an approval is for, and what to do when that changes. */
export interface PullChoice {
  isChosen: (pull: PullRequest) => boolean;
  onToggle: (pull: PullRequest) => void;
}

function PullMark({ pull, choice }: { pull: PullRequest; choice?: PullChoice }): ReactNode {
  if (!choice || pull.merged)
    return <Icon name={pull.merged ? 'merged' : 'pr'} size={13} className="text-muted shrink-0" />;
  return (
    <input
      type="checkbox"
      aria-label={`Merge ${pullName(pull)}`}
      checked={choice.isChosen(pull)}
      onChange={() => choice.onToggle(pull)}
      className="accent-ink size-[13px] shrink-0"
    />
  );
}

/**
 * Pull requests, with how the checks and forge's merge of each went. With a `choice`, each unmerged
 * one has a checkbox.
 */
export function PullList({ pulls, choice }: { pulls: PullRequest[]; choice?: PullChoice }) {
  return (
    <ul className="grid grid-cols-1 gap-1.5">
      {pulls.map((p) => (
        <li key={pullName(p)} className="text-body">
          <span className="flex items-center gap-2">
            <PullMark pull={p} choice={choice} />
            <OutLink href={p.url}>{pullName(p)}</OutLink>
            {p.merged && <span className="text-ok text-caption">merged</span>}
            {!p.merged && p.checks && (
              <span
                className={cx(
                  'shrink-0 text-caption whitespace-nowrap',
                  CHECKS[p.checks.status].className,
                )}
              >
                {CHECKS[p.checks.status].label}
              </span>
            )}
          </span>
          <FailedChecks pr={p} />
          {p.merge_error && (
            <p className="text-bad text-caption [overflow-wrap:anywhere]">
              merge failed: {p.merge_error}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

/** What an agent made, such as a plan. A click on one shows it. */
export function ArtifactList({ artifacts }: { artifacts: Pick<ArtifactSummary, 'id' | 'name'>[] }) {
  return (
    <ul className="grid grid-cols-1 gap-1.5">
      {artifacts.map((a) => (
        <li key={a.id} className="flex min-w-0 items-center gap-2 text-body">
          <Icon name="artifact" size={13} className="text-muted shrink-0" />
          <ArtifactLink artifact={a} />
        </li>
      ))}
    </ul>
  );
}

function Reviews({ run }: { run: Run }) {
  const reviews = pullsIn(run.result?.reviews);
  // The review agent's own notes, which forge never checks.
  const notes = pullsIn(run.result?.details);
  if (!reviews.length) return null;
  return (
    <Part title="reviews">
      <ul className="grid grid-cols-1 gap-2.5">
        {reviews.map((review) => {
          const { repository: repo, number } = review;
          const note = notes.find((n) => isSamePull(n, review));
          const summary = textOf(note?.summary);
          const verdict = VERDICT[review.verdict as ReviewVerdict] ?? {
            label: textOf(review.verdict) ?? 'no verdict',
            className: 'text-muted',
          };
          return (
            <li key={`${repo}#${number}`} className="grid grid-cols-1 gap-1 text-body">
              <span className="flex flex-wrap items-center gap-2">
                <OutLink
                  href={textOf(note?.review_url) ?? `https://github.com/${repo}/pull/${number}`}
                >
                  {`${repo}#${number}`}
                </OutLink>
                <span className={cx('text-caption', verdict.className)}>{verdict.label}</span>
              </span>
              {summary && <Markdown>{summary}</Markdown>}
            </li>
          );
        })}
      </ul>
    </Part>
  );
}

function Usage({ run }: { run: Run }) {
  const rows: [string, string | undefined][] = [
    ['run id', run.id],
    ['job', run.job_name],
    ['requested', dateTime(run.created)],
    ['started', run.started && dateTime(run.started)],
    ['finished', run.finished && dateTime(run.finished)],
    ...TOKEN_FIELDS.map(([field, label]): [string, string | undefined] => [
      `${label} tokens`,
      run.usage?.[field]?.toLocaleString('en-US'),
    ]),
  ];
  return (
    <Disclosure title="times, tokens and ids">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
        {rows.map(
          ([label, value]) =>
            value && (
              <div key={label} className="contents">
                <dt className="label">{label}</dt>
                <dd className="text-caption [overflow-wrap:anywhere] tabular-nums">{value}</dd>
              </div>
            ),
        )}
      </dl>
    </Disclosure>
  );
}

/** Everything forge has on the run, the parts people read first. */
function RunBody({
  run,
  ticket,
  isLatest,
  onEnlarge,
}: {
  run: Run;
  ticket: Ticket;
  isLatest: boolean;
  onEnlarge?: () => void;
}) {
  const { result } = run;
  const plan = textOf(result?.plan_md);
  // The ticket knows which of them merged since, and their checks: an agent's own are not forge's.
  const pulls = pullsIn(result?.pull_requests).map(
    (p): PullRequest =>
      (isLatest && ticket.pull_requests?.find((t) => isSamePull(t, p))) || {
        ...p,
        checks: undefined,
      },
  );
  const artifacts = itemsOf(result?.artifacts).flatMap((a) => {
    const id = textOf(a.id);
    return id ? [{ id, name: textOf(a.name) ?? 'unnamed' }] : [];
  });
  const risk: unknown = result?.risk;
  const level = isItem(risk) ? textOf(risk.level) : undefined;
  return (
    <>
      {run.error && (
        <p className="bg-bad/8 text-bad rounded-lg px-3 py-2 text-body [overflow-wrap:anywhere]">
          {run.error}
        </p>
      )}
      {run.summary && <FoldedMarkdown text={run.summary} />}
      {level && isItem(risk) && (
        <p className="text-body">
          <span className="font-semibold">Rated the risk {level}:</span> {textOf(risk.reason)}
        </p>
      )}
      <Reviews run={run} />
      {pulls.length > 0 && (
        <Part title="pull requests">
          <PullList pulls={pulls} />
        </Part>
      )}
      {artifacts.length > 0 && (
        <Part title="artifacts">
          <ArtifactList artifacts={artifacts} />
        </Part>
      )}
      <div className="grid grid-cols-1 gap-2">
        {plan && (
          <Disclosure title="the plan">
            <Markdown>{plan}</Markdown>
          </Disclosure>
        )}
        <Usage run={run} />
        {result && (
          <Disclosure title="raw result" flush>
            <Json
              value={result}
              onEnlarge={onEnlarge}
              title={`Raw result · ${STATION_LABEL[run.station]}, attempt ${run.attempt}`}
            />
          </Disclosure>
        )}
      </div>
    </>
  );
}

/** A stop where no agent ran: what forge or a person did there. */
function NoRun({ node, ticket }: { node: PassNode; ticket: Ticket }) {
  const pulls = ticket.pull_requests ?? [];
  if (node.state === 'skipped')
    return <p className="text-muted text-body">This station was skipped, so it has no run.</p>;
  if (node.station === 'review' && node.gates.length)
    return (
      <p className="text-muted text-body">
        No review ran: the checks did not pass or did not finish, or a pull request was closed. A
        person decides instead.
      </p>
    );
  if (node.station !== 'intake' && node.station !== 'deploy')
    return (
      <p className="text-muted text-body">
        {ticket.gate?.kind === 'budget'
          ? 'Its agent starts once a person approves more budget.'
          : 'The ticket stopped before its agent started.'}
      </p>
    );
  return (
    <>
      <p className="text-muted text-body">
        {node.station === 'intake'
          ? `Opened ${ago(ticket.created)} via ${ticket.origin}. `
          : 'Forge merges the pull requests. '}
        Forge does this itself, no agent runs here.
      </p>
      {node.station === 'deploy' && pulls.length > 0 && <PullList pulls={pulls} />}
    </>
  );
}

/** Deploy's run: forge's own post of the merged ticket to Slack. */
function SlackPost({ node, ticket, read }: { node: PassNode; ticket: Ticket; read?: RunRead }) {
  const run = read?.run;
  const channel = textOf(run?.result?.channel);
  const permalink = textOf(run?.result?.permalink);
  const pulls = ticket.pull_requests ?? [];
  return (
    <>
      {node.state === 'running' ? (
        <p className="text-muted text-body">Posting to Slack…</p>
      ) : !run ? (
        <Unread ticket={ticket} read={read} />
      ) : node.state !== 'succeeded' ? (
        // NOTE: by the ticket's state: the run may still be what was read of it before it failed.
        <p className="bg-bad/8 text-bad rounded-lg px-3 py-2 text-body [overflow-wrap:anywhere]">
          Could not post to Slack{run.error && `: ${run.error}`}
        </p>
      ) : (
        <p className="flex flex-wrap items-center gap-x-3 text-body">
          Posted to {channel ? channelName(channel) : 'Slack'}
          {permalink && <OutLink href={permalink}>Open the message</OutLink>}
        </p>
      )}
      {pulls.length > 0 && (
        <Part title="pull requests">
          <PullList pulls={pulls} />
        </Part>
      )}
    </>
  );
}

function Unread({ ticket, read }: { ticket: Ticket; read?: RunRead }) {
  if (read?.missing)
    return (
      <p className="text-muted text-body">
        Forge has no details for this run.
        {ticket.cost_usd === undefined && ' They need a forge newer than 1.3.0.'}
      </p>
    );
  if (read?.error)
    return <p className="text-bad text-body">Could not read this run: {read.error.message}</p>;
  return <p className="text-muted text-body">Reading the run…</p>;
}

/** What is picked in the flow, under the flow: its pass, its name and how it stands. */
export function Detail({
  label,
  where,
  chip,
  color,
  children,
}: {
  label: string;
  where: string;
  chip: string;
  color: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className="grid min-w-0 grid-cols-1 content-start gap-4 px-5 py-4 [overflow-wrap:anywhere]"
    >
      <div className="flex items-start gap-3">
        <div>
          <p className="label">{where}</p>
          <h3 className="text-title font-semibold">{label}</h3>
        </div>
        <span
          className="text-ink ml-auto rounded-md px-2 py-1 text-caption font-semibold whitespace-nowrap"
          style={{ background: `color-mix(in srgb, ${color} 18%, transparent)` }}
        >
          {chip}
        </span>
      </div>
      {children}
    </section>
  );
}

function RunFacts({
  record,
  run,
  state,
}: {
  record: RunSummary;
  run?: Run;
  state: PassState;
}): ReactNode {
  const usage: RunUsage | undefined = run?.usage;

  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-2">
      <Meta label="time">{runTime(record, state) ?? '–'}</Meta>
      <Meta label="started">{record.started ? ago(record.started) : '–'}</Meta>
      <Meta label={isOnPlan(record) ? 'used' : 'cost'}>{spentOn(record, usage) ?? '–'}</Meta>
      <PaidBy run={record} />
      <Meta label="model">{usage?.model ?? '–'}</Meta>
    </dl>
  );
}

function AtWork({ state }: { state: PassState }): ReactNode {
  return (
    <p className="text-muted text-body">
      {isRunning(state)
        ? 'The agent is at work. What it made shows here once it is done.'
        : 'Waiting for an agent to pick it up.'}
    </p>
  );
}

const isQueued = (state: PassState): boolean => state === 'requested';

/** An agent's run, with its log under the report. */
function AgentRun({
  record,
  state,
  ticket,
  read,
  isLatest,
  onEnlarge,
}: {
  record: RunSummary;
  state: PassState;
  ticket: Ticket;
  read?: RunRead;
  isLatest: boolean;
  onEnlarge?: () => void;
}): ReactNode {
  const run: Run | undefined = read?.run;
  const going: boolean = isRunning(record.status);

  return (
    <>
      <RunFacts record={record} run={run} state={state} />
      {/* NOTE: by the stop's state: a run a merge overtook stays requested and reads as skipped. */}
      {isQueued(state) && <AtWork state={state} />}
      {run ? (
        <RunBody run={run} ticket={ticket} isLatest={isLatest} onEnlarge={onEnlarge} />
      ) : (
        <Unread ticket={ticket} read={read} />
      )}
      {/* NOTE: one place while it runs and after: a node that moves loses its scroll. */}
      {!isQueued(record.status) && (
        <RunLog
          ticketId={ticket.id}
          run={record}
          onEnlarge={onEnlarge}
          asToday={going && <AtWork state={record.status} />}
        />
      )}
    </>
  );
}

/** The picked stop: its run in full, as GET /v1/tickets/{id}/runs/{run_id} has it. */
export function StopDetail({
  ticket,
  node,
  read,
  isLatest,
  onEnlarge,
}: {
  ticket: Ticket;
  node: PassNode;
  read?: RunRead;
  /** No later run of this station: the ticket's pull requests are this one's. */
  isLatest: boolean;
  /** The run's log or result was opened over the page. */
  onEnlarge?: () => void;
}) {
  return (
    <Detail
      label={node.label}
      where={`pass ${node.pass + 1}`}
      chip={passLabel(node)}
      color={PASS_COLOR[node.state]}
    >
      {node.run && node.station === 'deploy' ? (
        <SlackPost node={node} ticket={ticket} read={read} />
      ) : node.run ? (
        <AgentRun
          record={node.run}
          state={node.state}
          ticket={ticket}
          read={read}
          isLatest={isLatest}
          onEnlarge={onEnlarge}
        />
      ) : (
        <NoRun node={node} ticket={ticket} />
      )}
    </Detail>
  );
}
