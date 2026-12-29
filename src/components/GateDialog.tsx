import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useDecideGate } from '../api/queries';
import { GATE_DECISIONS } from '../api/types';
import type { ArtifactSummary, GateDecision, GateKind, TicketSummary } from '../api/types';
import type { PullRequest, PullRequestKey, RunSummary, Ticket } from '../api/types';
import { moveOutcome, partialOutcome, plainReason, pullName } from '../lib/board';
import { ago, cx, money } from '../lib/format';
import { nudge } from '../lib/nudge';
import { GATE_LABEL, STATION_LABEL } from '../lib/pipeline';
import { isScreenshot } from '../lib/screenshots';
import { toast } from '../lib/toast';
import { ArtifactLink } from './ArtifactLink';
import { Dialog } from './Dialog';
import { Field, invalidIf, useProblems } from './Field';
import { PullList, type PullChoice } from './RunDetail';
import { Screenshots } from './Screenshots';
import { Icon, StatusBadge } from './ui';

type Choice = { label: string; does: string; done: string };

/**
 * What each decision does at each gate, in forge's words (PATCH /v1/gates/{id}). A budget gate holds a
 * run that has not started, so it has nothing to change.
 */
export const CHOICES: Record<GateKind, Partial<Record<GateDecision, Choice>>> = {
  plan_approval: {
    approved: {
      label: 'Approve plan',
      does: 'The build agent starts on it.',
      done: 'plan approved',
    },
    changes_requested: {
      label: 'Request changes',
      does: 'The plan agent writes the plan again, with your comment in its task.',
      done: 'changes requested on the plan',
    },
    rejected: { label: 'Reject', does: 'The ticket is cancelled.', done: 'rejected and cancelled' },
  },
  code_review: {
    approved: {
      label: 'Approve and merge',
      does: 'Forge merges the pull requests. A merge cannot be taken back.',
      done: 'approved, forge is merging',
    },
    changes_requested: {
      label: 'Request changes',
      does: 'The build agent fixes the same pull requests, with your comment in its task. Review then runs again.',
      done: 'changes requested on the code',
    },
    rejected: {
      label: 'Reject',
      does: 'The ticket is cancelled and its unmerged pull requests are closed.',
      done: 'rejected, its pull requests closed',
    },
  },
  budget: {
    approved: {
      label: 'Approve more budget',
      does: 'The waiting agent starts, and the ticket can spend as much as its cap again.',
      done: 'more budget approved',
    },
    rejected: {
      label: 'Reject',
      does: 'The ticket is cancelled and its unmerged pull requests are closed.',
      done: 'rejected and cancelled',
    },
  },
};

const REVIEWED: Record<GateKind, string> = {
  plan_approval: 'The plan',
  code_review: 'Pull requests',
  budget: 'Spent so far',
};

type Decided = Pick<
  TicketSummary,
  'id' | 'key' | 'title' | 'gate' | 'pull_requests' | 'station' | 'cost_usd'
> & {
  artifacts?: ArtifactSummary[];
  // NOTE: its builds tell which images belong together.
  runs?: RunSummary[];
};

// NOTE: only a code review shows them, as no other gate decides on a change to the screens.
const hasScreenshots = ({ artifacts = [], gate }: Decided): boolean =>
  gate?.kind === 'code_review' && artifacts.some(isScreenshot);

function PlansUnderReview({ ticket }: { ticket: Decided }): ReactNode {
  const plans: ArtifactSummary[] = (ticket.artifacts ?? []).filter((a) => a.type === 'plan');
  return plans.length ? (
    <ul className="grid gap-1">
      {plans.map((p) => (
        <li key={p.id}>
          <ArtifactLink artifact={p} />
        </li>
      ))}
    </ul>
  ) : (
    <Link
      to={`/tickets/${ticket.id}?station=plan`}
      className="inline-flex items-center gap-1.5 hover:underline"
    >
      Read the plan on the ticket
      <Icon name="arrow" size={12} />
    </Link>
  );
}

// NOTE: undefined when there is nothing to choose: another decision, or fewer than two left to merge.
type Merge = PullChoice & { chosen: PullRequest[]; total: number };

function useMergeChoice(ticket: Decided, decision: GateDecision): Merge | undefined {
  const [skipped, setSkipped] = useState<string[]>([]);
  const open: PullRequest[] = (ticket.pull_requests ?? []).filter(({ merged }) => !merged);
  const isMerge: boolean = ticket.gate?.kind === 'code_review' && decision === 'approved';
  const isChosen = (pull: PullRequest): boolean => !skipped.includes(pullName(pull));
  const onToggle = (pull: PullRequest): void => {
    const name: string = pullName(pull);
    setSkipped((now) => (now.includes(name) ? now.filter((n) => n !== name) : [...now, name]));
  };

  if (!isMerge || open.length < 2) return undefined;

  const merge: Merge = {
    chosen: open.filter(isChosen),
    total: open.length,
    isChosen,
    onToggle,
  };

  return merge;
}

const isAll = ({ chosen, total }: Merge): boolean => chosen.length === total;

const countOf = (merge: Merge): string =>
  isAll(merge) ? `all ${merge.total}` : `${merge.chosen.length} of ${merge.total}`;

function mergeHint(merge: Merge): string {
  if (!merge.chosen.length) return 'Choose at least one pull request to merge.';

  const merges: string = `Forge merges ${countOf(merge)} open pull requests.`;
  const hint: string = isAll(merge)
    ? merges
    : `${merges} The ticket keeps waiting for a decision on the rest.`;

  return hint;
}

// NOTE: only when some are left out, so approving all also works with a forge that cannot choose.
const keysOf = (merge?: Merge): PullRequestKey[] | undefined =>
  merge && !isAll(merge)
    ? merge.chosen.map(({ repository, number }) => ({ repository, number }))
    : undefined;

/** What to say once forge took the approval; without `now`, the ticket could not be read after it. */
function approvedOutcome(key: string, chosen: PullRequestKey[], now?: Ticket): string {
  const outcome: string = now
    ? partialOutcome(now, chosen)
    : `${key}: approved, forge is merging what you chose.`;

  return outcome;
}

const isUnknownChoice = (message: string): boolean =>
  message.includes("additional properties 'pull_requests'");

function refusalOf(message: string, ticket: Decided): string {
  const reason: string = isUnknownChoice(message)
    ? 'This forge cannot approve only some pull requests yet, so nothing was merged. Update forge, or approve all of them.'
    : plainReason(message, ticket);

  return reason;
}

function CodeUnderReview({ ticket, merge }: { ticket: Decided; merge?: Merge }): ReactNode {
  return (
    <>
      {ticket.pull_requests?.length ? (
        <PullList pulls={ticket.pull_requests} choice={merge} />
      ) : (
        <span className="text-muted">No pull requests.</span>
      )}
      {merge && (
        <p role="status" className="text-muted text-caption">
          {mergeHint(merge)}
        </p>
      )}
      {hasScreenshots(ticket) && (
        <section aria-label="Screenshots" className="mt-2.5 grid grid-cols-1 gap-1.5">
          <h3 className="label">Screenshots</h3>
          <Screenshots artifacts={ticket.artifacts ?? []} runs={ticket.runs ?? []} />
        </section>
      )}
    </>
  );
}

/** What the person reads before deciding: the plan, the pull requests and what they change on screen, or the cost. */
function UnderReview({ ticket, kind, merge }: { ticket: Decided; kind: GateKind; merge?: Merge }) {
  if (kind === 'budget')
    return (
      <p className="text-body">
        {money(ticket.cost_usd)}, which reached the ticket’s cap. {STATION_LABEL[ticket.station]}{' '}
        waits to run.
      </p>
    );
  if (kind === 'code_review') return <CodeUnderReview ticket={ticket} merge={merge} />;
  return <PlansUnderReview ticket={ticket} />;
}

/**
 * "Needs a person" that opens the gate's decision. It sits inside a draggable card or a row link,
 * so it keeps its press, click and keys to itself.
 */
export function NeedsPerson({ kind, onDecide }: { kind: GateKind; onDecide: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Needs a person: decide the ${GATE_LABEL[kind].toLowerCase()}`}
      title={`Decide the ${GATE_LABEL[kind].toLowerCase()}`}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onDecide();
      }}
      className="hover:bg-human/10 -mx-1.5 inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 transition-colors"
    >
      <StatusBadge status="waiting" />
      <Icon name="arrow" size={11} className="text-human" />
    </button>
  );
}

/** A person's decision at the ticket's open gate: approve, reject, or ask for changes where it can. */
export function GateDialog({ ticket, onClose }: { ticket: Decided; onClose: () => void }) {
  const decide = useDecideGate();
  const { problems, setProblems, onInput } = useProblems();
  const [choice, setChoice] = useState<GateDecision>('approved');
  const merge: Merge | undefined = useMergeChoice(ticket, choice);
  const gate = ticket.gate;
  if (!gate) return null;
  const choices = CHOICES[gate.kind];
  const offered: GateDecision[] = GATE_DECISIONS.filter((d) => choices[d]);

  const isNoneChosen: boolean = merge?.chosen.length === 0;
  const label: string | undefined = choices[choice]?.label;
  const action: string | undefined = merge ? `${label} ${countOf(merge)}` : label;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isNoneChosen) return;
    const comment = String(new FormData(e.currentTarget).get('comment') ?? '').trim();
    const invalid = invalidIf({
      ...(choice === 'changes_requested' && !comment && { comment: 'Say what to change.' }),
      ...(comment.length > 10000 && { comment: 'A comment can be at most 10,000 characters.' }),
    });
    if (invalid) {
      setProblems(invalid.problems);
      nudge(e.currentTarget, invalid.problems);
      return;
    }
    // NOTE: forge takes an approve even when the merge then fails, so ask where the ticket is.
    const merges: boolean = gate.kind === 'code_review' && choice === 'approved';
    const pull_requests: PullRequestKey[] | undefined = keysOf(merge);
    decide.mutate(
      {
        ...(merges && { ticketId: ticket.id }),
        gateId: gate.id,
        body: {
          status: choice,
          ...(comment && { comment }),
          ...(pull_requests && { pull_requests }),
        },
      },
      {
        onSuccess: (now) => {
          const outcome: string = now
            ? moveOutcome(now, 'done')
            : `${ticket.key}: ${choices[choice]?.done}.`;
          toast(pull_requests ? approvedOutcome(ticket.key, pull_requests, now) : outcome);
          onClose();
        },
        onError: (refusal: Error) => setProblems({ form: refusalOf(refusal.message, ticket) }),
      },
    );
  };

  return (
    <Dialog
      title={`${GATE_LABEL[gate.kind]} · ${ticket.key}`}
      onClose={onClose}
      busy={decide.isPending}
      className={hasScreenshots(ticket) ? 'w-[min(960px,94vw)]' : 'w-[min(560px,94vw)]'}
    >
      <form onSubmit={submit} onInput={onInput} noValidate className="flex min-h-0 flex-col">
        <div className="grid gap-4 overflow-y-auto p-4">
          <div className="grid gap-1.5">
            <p className="text-subtitle font-semibold">{ticket.title}</p>
            <p className="text-muted text-caption">
              Opened {ago(gate.created)}, waiting for a person.
            </p>
          </div>
          <div className="grid gap-1.5">
            <span className="label">{REVIEWED[gate.kind]}</span>
            <UnderReview ticket={ticket} kind={gate.kind} merge={merge} />
          </div>
          <fieldset className="grid gap-1.5">
            <legend className="label mb-1.5">Your decision</legend>
            <div
              role="radiogroup"
              aria-label="Your decision"
              className={cx(
                'grid gap-2',
                offered.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
              )}
            >
              {offered.map((d) => (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={choice === d}
                  onClick={() => setChoice(d)}
                  className={cx(
                    'rounded-[10px] px-3 py-2.5 text-left transition-[box-shadow,background-color]',
                    choice === d
                      ? d === 'rejected'
                        ? 'bg-bad/8 [box-shadow:inset_0_0_0_1.5px_var(--color-bad)]'
                        : 'bg-panel2 [box-shadow:inset_0_0_0_1.5px_var(--color-ink)]'
                      : 'hover:bg-panel2 [box-shadow:inset_0_0_0_1px_var(--color-line)]',
                  )}
                >
                  <span className={cx('block font-semibold', d === 'rejected' && 'text-bad')}>
                    {choices[d]?.label}
                  </span>
                  <span className="text-muted text-caption block">{choices[d]?.does}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <Field
            name="comment"
            label={choice === 'changes_requested' ? 'What to change' : 'Comment (optional)'}
            problems={problems}
          >
            {(props) => (
              <textarea
                {...props}
                rows={3}
                maxLength={10000}
                required={choice === 'changes_requested'}
                className="field w-full resize-y"
              />
            )}
          </Field>
        </div>
        <div className="border-line flex items-center gap-2 border-t px-4 py-3">
          <p role="alert" className="text-bad text-body mr-auto">
            {problems.form}
          </p>
          <button type="button" className="btn" onClick={onClose} disabled={decide.isPending}>
            Not now
          </button>
          <button
            type="submit"
            className={cx('btn', choice === 'rejected' ? 'btn-danger' : 'btn-pri')}
            disabled={decide.isPending || isNoneChosen}
          >
            {decide.isPending ? 'Sending…' : action}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
