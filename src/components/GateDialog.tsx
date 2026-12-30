import { MAX_COMMENT, approveWarning, type Unsent } from '../lib/planComments';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useDecideGate, useUnsent } from '../api/queries';
import { isRepeat } from '../lib/shortcut';
import { Link } from 'react-router';
import { GATE_DECISIONS } from '../api/types';
import type { ArtifactSummary, Gate, GateDecision, GateKind, TicketSummary } from '../api/types';
import type { RunSummary } from '../api/types';
import { moveOutcome, plainReason } from '../lib/board';
import { ago, cx, money } from '../lib/format';
import { nudge } from '../lib/nudge';
import { GATE_LABEL, STATION_LABEL } from '../lib/pipeline';
import { hasOlder, isAgentPlan, isPlan, planVersionsOf } from '../lib/planVersions';
import type { PlanVersion } from '../lib/planVersions';
import { isScreenshot } from '../lib/screenshots';
import { toast } from '../lib/toast';
import { Dialog } from './Dialog';
import { Field, invalidIf, useProblems } from './Field';
import { PlanVersions } from './PlanVersions';
import { ArtifactList, PullList } from './RunDetail';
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
  gates?: Gate[];
};

// NOTE: only a code review shows them, as no other gate decides on a change to the screens.
const hasScreenshots = ({ artifacts = [], gate }: Decided): boolean =>
  gate?.kind === 'code_review' && artifacts.some(isScreenshot);

const hasAny = (plans: ArtifactSummary[]): boolean => plans.length > 0;

const isSame = (a: ArtifactSummary, b: ArtifactSummary): boolean => a.id === b.id;

// NOTE: forge builds the plan attached last, which is not always the newest an agent wrote.
function decisionOn(plans: ArtifactSummary[], versions: PlanVersion[]): string | undefined {
  const built: ArtifactSummary | undefined = plans.at(-1);
  const [newest]: PlanVersion[] = versions;
  if (!built || !newest) return undefined;
  if (isSame(built, newest.plan)) {
    const latest: string = `${newest.label}, the newest`;
    const said: string | undefined = hasOlder(versions) ? latest : undefined;

    return said;
  }

  const version: PlanVersion | undefined = versions.find(({ plan }) => isSame(plan, built));
  const attached: string = `${version?.label ?? built.name}, the plan attached last`;

  return attached;
}

function PlansUnderReview({ ticket }: { ticket: Decided }): ReactNode {
  const plans: ArtifactSummary[] = (ticket.artifacts ?? []).filter(isPlan);
  const attached: ArtifactSummary[] = plans.filter((p) => !isAgentPlan(p));
  const versions: PlanVersion[] = planVersionsOf(ticket);
  const decision: string | undefined = decisionOn(plans, versions);
  return hasAny(plans) ? (
    <div className="grid grid-cols-1 gap-1.5">
      {decision && (
        <p className="text-body [overflow-wrap:anywhere]">Your decision is about {decision}.</p>
      )}
      <PlanVersions versions={versions} />
      {hasAny(attached) && <ArtifactList artifacts={attached} />}
    </div>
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

function CodeUnderReview({ ticket }: { ticket: Decided }): ReactNode {
  return (
    <>
      {ticket.pull_requests?.length ? (
        <PullList pulls={ticket.pull_requests} />
      ) : (
        <span className="text-muted">No pull requests.</span>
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
function UnderReview({ ticket, kind }: { ticket: Decided; kind: GateKind }) {
  if (kind === 'budget')
    return (
      <p className="text-body">
        {money(ticket.cost_usd)}, which reached the ticket’s cap. {STATION_LABEL[ticket.station]}{' '}
        waits to run.
      </p>
    );
  if (kind === 'code_review') return <CodeUnderReview ticket={ticket} />;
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

const isApproval = (choice: GateDecision): boolean => choice === 'approved';
const asksChanges = (choice: GateDecision): boolean => choice === 'changes_requested';

interface UnsentAt {
  warning?: string;
  isSure: boolean;
  setSure: (isSure: boolean) => void;
  isPending: boolean;
  needsComment: boolean;
}

/** What the choice needs because of the comments on the plan that forge has and nobody sent. */
function useUnsentAt(ticket: Decided, choice: GateDecision): UnsentAt {
  const unsent: Unsent = useUnsent(ticket);
  const [isSure, setSure] = useState<boolean>(false);
  const warning: string | undefined = isApproval(choice) ? approveWarning(unsent) : undefined;
  // NOTE: a press counts for what the warning said then, not for a comment that came after it all.
  if (isSure && !warning) setSure(false);
  const isPending: boolean = isApproval(choice) && unsent.isPending;
  // NOTE: the comments on its lines go along, and can say it all.
  const needsComment: boolean = asksChanges(choice) && !unsent.saved;

  return { warning, isSure, setSure, isPending, needsComment };
}

const isRejection = (choice: GateDecision): boolean => choice === 'rejected';

function SubmitButton({
  choice,
  isSending,
  isReading,
  children,
}: {
  choice: GateDecision;
  isSending: boolean;
  isReading: boolean;
  children: ReactNode;
}): ReactNode {
  return (
    <button
      type="submit"
      className={cx('btn', isRejection(choice) ? 'btn-danger' : 'btn-pri')}
      disabled={isSending || isReading}
      onClick={(e) => isRepeat(e) && e.preventDefault()}
    >
      {isSending ? 'Sending…' : children}
    </button>
  );
}

function problemsOf(comment: string, needsComment: boolean): ReturnType<typeof invalidIf> {
  const problems: ReturnType<typeof invalidIf> = invalidIf({
    ...(needsComment && !comment && { comment: 'Say what to change.' }),
    ...(comment.length > MAX_COMMENT && {
      comment: 'A comment can be at most 10,000 characters.',
    }),
  });

  return problems;
}

/** A person's decision at the ticket's open gate: approve, reject, or ask for changes where it can. */
export function GateDialog({ ticket, onClose }: { ticket: Decided; onClose: () => void }) {
  const decide = useDecideGate();
  const { problems, setProblems, onInput } = useProblems();
  const [choice, setChoice] = useState<GateDecision>('approved');
  const { warning, isSure, setSure, isPending, needsComment } = useUnsentAt(ticket, choice);
  const gate = ticket.gate;
  if (!gate) return null;
  const choices = CHOICES[gate.kind];
  const sendLabel: string | undefined = isSure ? 'Yes, approve' : choices[choice]?.label;
  const offered: GateDecision[] = GATE_DECISIONS.filter((d) => choices[d]);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (warning && !isSure) {
      setSure(true);
      return;
    }

    const comment = String(new FormData(e.currentTarget).get('comment') ?? '').trim();
    const invalid: ReturnType<typeof invalidIf> = problemsOf(comment, needsComment);
    if (invalid) {
      setProblems(invalid.problems);
      nudge(e.currentTarget, invalid.problems);
      return;
    }
    // NOTE: forge takes an approve even when the merge then fails, so ask where the ticket is.
    const merges: boolean = gate.kind === 'code_review' && choice === 'approved';
    decide.mutate(
      {
        ...(merges && { ticketId: ticket.id }),
        gateId: gate.id,
        body: { status: choice, ...(comment && { comment }) },
      },
      {
        onSuccess: (now) => {
          toast(now ? moveOutcome(now, 'done') : `${ticket.key}: ${choices[choice]?.done}.`);
          onClose();
        },
        onError: (refusal: Error) => setProblems({ form: plainReason(refusal.message, ticket) }),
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
            <UnderReview ticket={ticket} kind={gate.kind} />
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
            label={needsComment ? 'What to change' : 'Comment (optional)'}
            problems={problems}
          >
            {(props) => (
              <textarea
                {...props}
                rows={3}
                maxLength={10000}
                required={needsComment}
                className="field w-full resize-y"
              />
            )}
          </Field>
        </div>
        <div className="border-line flex items-center gap-2 border-t px-4 py-3">
          <p role="alert" className="text-bad text-body mr-auto">
            {problems.form ?? warning}
          </p>
          <button type="button" className="btn" onClick={onClose} disabled={decide.isPending}>
            Not now
          </button>
          <SubmitButton choice={choice} isSending={decide.isPending} isReading={isPending}>
            {sendLabel}
          </SubmitButton>
        </div>
      </form>
    </Dialog>
  );
}
