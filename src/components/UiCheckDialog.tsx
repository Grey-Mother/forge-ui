import { captionOf, screenshotsOf, type ScreenshotPair } from '../lib/screenshots';
import { useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { hasNewShots, joinComments, lastAsked, splitComment } from '../lib/uiCheck';
import { dropScreensDraft, editScreensDraft, useDrafts } from '../lib/drafts';
import type { DecideGate, Gate, GateDecision, OpenGate } from '../api/types';
import { NO_SCREENS_DRAFT, type ScreensDraft } from '../lib/uiCheck';
import { CHOICES, type Decided } from './GateDialog';
import { MAX_COMMENT } from '../lib/planComments';
import { useDecideGate } from '../api/queries';
import { GATE_LABEL } from '../lib/pipeline';
import { plainReason } from '../lib/board';
import { isRepeat } from '../lib/shortcut';
import { Screenshots } from './Screenshots';
import { ago, cx } from '../lib/format';
import { PullList } from './RunDetail';
import { Markdown } from './Markdown';
import { toast } from '../lib/toast';
import { nudge } from '../lib/nudge';
import { Dialog } from './Dialog';

const EMPTY: string = 'Write at least one comment.';
const TOO_LONG: string = 'Your comments can be at most 10,000 characters together.';
const NO_NEW: string = 'The last build saved no new screenshots. These are from an earlier build.';

const WARNING: Partial<Record<GateDecision, string>> = {
  approved: 'Your comments are not sent to the build agent when you approve.',
  rejected: 'This cancels the ticket and closes its unmerged pull requests.',
};

const SURE: Partial<Record<GateDecision, string>> = {
  approved: 'Yes, approve',
  rejected: 'Yes, reject',
};

const isApproval = (status: GateDecision): boolean => status === 'approved';
const isRejection = (status: GateDecision): boolean => status === 'rejected';
const asksChanges = (status: GateDecision): boolean => status === 'changes_requested';
const isTooLong = (comment: string): boolean => comment.length > MAX_COMMENT;
const hasAny = (list: unknown[]): boolean => list.length > 0;

const asksTwice = (status: GateDecision, comment: string): boolean =>
  isRejection(status) || (isApproval(status) && !!comment);

function problemOf(status: GateDecision, comment: string): string | undefined {
  if (asksChanges(status) && !comment) return EMPTY;
  if (isTooLong(comment)) return TOO_LONG;

  return undefined;
}

function pairsOf({ artifacts = [], runs = [] }: Decided): ScreenshotPair[] {
  const [newest] = screenshotsOf(artifacts, runs);
  const pairs: ScreenshotPair[] = newest?.pairs ?? [];

  return pairs;
}

interface Deciding {
  draft: ScreensDraft;
  edit: (edit: (draft: ScreensDraft) => ScreensDraft) => void;
  // NOTE: pressed once, and sent on the second press.
  armed?: GateDecision;
  problem?: string;
  isSending: boolean;
  // NOTE: answers why it cannot be sent, so that the form can point at it.
  decide: (status: GateDecision) => string | undefined;
}

interface Sending {
  send: (body: DecideGate) => void;
  isSending: boolean;
}

// NOTE: on the hook, not on `mutate`, so that both also run when the page has gone on meanwhile.
function useSending(
  { ticket, gate, onClose }: DialogProps,
  onRefused: (problem: string) => void,
): Sending {
  const { mutate, isPending } = useDecideGate({
    onSuccess: (_, { body: { status } }) => {
      dropScreensDraft(gate.id);
      toast(`${ticket.key}: ${CHOICES.ui_check[status]?.done}.`);
      onClose();
    },
    onError: ({ message }) => {
      const reason: string = plainReason(message, ticket);
      onRefused(reason);
    },
  });

  const send = (body: DecideGate): void => mutate({ gateId: gate.id, body });

  return { send, isSending: isPending };
}

function useDeciding(props: DialogProps, captions: string[]): Deciding {
  const { id }: OpenGate = props.gate;
  const { screens } = useDrafts();
  const [armed, setArmed] = useState<GateDecision>();
  const [problem, setProblem] = useState<string>();
  const { send, isSending }: Sending = useSending(props, setProblem);
  const draft: ScreensDraft = screens[id] ?? NO_SCREENS_DRAFT;
  const settle = (next?: GateDecision, wrong?: string): void => {
    setArmed(next);
    setProblem(wrong);
  };

  const edit: Deciding['edit'] = (change) => {
    settle();
    editScreensDraft(id, change);
  };

  const decide = (status: GateDecision): string | undefined => {
    const comment: string = joinComments(captions, draft);
    const wrong: string | undefined = problemOf(status, comment);
    const isAsking: boolean = !wrong && asksTwice(status, comment) && armed !== status;
    settle(isAsking ? status : undefined, wrong);
    if (!wrong && !isAsking) send({ status, ...(comment && { comment }) });

    return wrong;
  };

  return { draft, edit, armed, problem, isSending, decide };
}

function AskedBefore({ text }: { text?: string }): ReactNode {
  if (!text) return null;

  return (
    <div className="grid grid-cols-1 gap-1">
      <span className="text-muted text-caption">Asked for last time</span>
      <blockquote className="border-line border-l-2 pl-3">
        <Markdown>{text}</Markdown>
      </blockquote>
    </div>
  );
}

function CommentBox({
  label,
  value,
  asked,
  isSending,
  onChange,
}: {
  label: string;
  value: string;
  asked?: string;
  isSending: boolean;
  onChange: (text: string) => void;
}): ReactNode {
  return (
    <div className="grid grid-cols-1 gap-2">
      <AskedBefore text={asked} />
      <label className="grid grid-cols-1 gap-1">
        <span className="text-body font-medium [overflow-wrap:anywhere]">{label}</span>
        <textarea
          name={label}
          rows={2}
          value={value}
          readOnly={isSending}
          onChange={(e) => onChange(e.target.value)}
          className="tk-field"
        />
      </label>
    </div>
  );
}

function GoneComments({ asked, captions }: { asked: ScreensDraft; captions: string[] }): ReactNode {
  const gone: [string, string][] = Object.entries(asked.pairs).filter(
    ([caption]) => !captions.includes(caption),
  );

  if (!hasAny(gone)) return null;
  const title: string = 'Asked for last time, on screens not shown now';

  return (
    <section aria-label={title} className="grid grid-cols-1 gap-2">
      <h3 className="text-muted text-caption">{title}</h3>
      {gone.map(([caption, text]) => (
        <blockquote key={caption} className="border-line border-l-2 pl-3">
          <p className="text-body font-medium [overflow-wrap:anywhere]">{caption}</p>
          <Markdown>{text}</Markdown>
        </blockquote>
      ))}
    </section>
  );
}

function About({
  ticket,
  gate,
  asked,
}: Omit<DialogProps, 'onClose'> & { asked?: Gate }): ReactNode {
  const { title, pull_requests: pulls = [], artifacts = [] }: Decided = ticket;
  const isOld: boolean = !!asked && !hasNewShots(artifacts, asked);

  return (
    <div className="grid grid-cols-1 gap-2.5">
      <div className="grid gap-1.5">
        <p className="text-subtitle font-semibold [overflow-wrap:anywhere]">{title}</p>
        <p className="text-muted text-caption">Opened {ago(gate.created)}, waiting for a person.</p>
      </div>
      {hasAny(pulls) && <PullList pulls={pulls} />}
      {isOld && <p className="text-body">{NO_NEW}</p>}
    </div>
  );
}

function Screens({
  ticket,
  captions,
  asked,
  deciding: { draft, edit, isSending },
}: {
  ticket: Decided;
  captions: string[];
  asked: ScreensDraft;
  deciding: Deciding;
}): ReactNode {
  const boxUnder = (pair: ScreenshotPair): ReactNode => {
    const caption: string = captionOf(pair);
    const write = (text: string): void =>
      edit((now) => ({ ...now, pairs: { ...now.pairs, [caption]: text } }));

    return (
      <CommentBox
        label={`Comment on ${caption}`}
        value={draft.pairs[caption] ?? ''}
        asked={asked.pairs[caption]}
        isSending={isSending}
        onChange={write}
      />
    );
  };

  if (!hasAny(captions)) return <p className="text-muted text-body">No screenshots to show.</p>;

  return (
    <Screenshots artifacts={ticket.artifacts ?? []} runs={ticket.runs ?? []} below={boxUnder} />
  );
}

const DECISIONS: { status: GateDecision; look: string }[] = [
  { status: 'approved', look: 'tk-pri' },
  { status: 'changes_requested', look: 'tk-line' },
  { status: 'rejected', look: 'text-bad ml-auto' },
];

function DecisionButton({
  status,
  look,
  deciding: { armed, isSending, decide },
}: {
  status: GateDecision;
  look: string;
  deciding: Deciding;
}): ReactNode {
  const isArmed: boolean = armed === status;
  const press = (e: MouseEvent<HTMLButtonElement>): void => {
    const { form }: HTMLButtonElement = e.currentTarget;
    // NOTE: the second press of a double-click must not answer the question the first one asked.
    if (isRepeat(e)) return;
    const wrong: string | undefined = decide(status);
    const [first] = form?.querySelectorAll('textarea') ?? [];
    if (wrong && form && first) nudge(form, { [first.name]: wrong });
  };

  return (
    <button type="button" disabled={isSending} className={cx('tk-btn', look)} onClick={press}>
      {isArmed ? SURE[status] : CHOICES.ui_check[status]?.label}
    </button>
  );
}

function Buttons({ deciding }: { deciding: Deciding }): ReactNode {
  const { armed, problem }: Deciding = deciding;
  const warning: string | undefined = armed && WARNING[armed];

  return (
    <div className="border-line grid gap-2.5 border-t px-4 py-3">
      <p role="alert" className="text-bad text-body [overflow-wrap:anywhere] empty:hidden">
        {problem ?? warning}
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        {DECISIONS.map(({ status, look }) => (
          <DecisionButton key={status} status={status} look={look} deciding={deciding} />
        ))}
      </div>
    </div>
  );
}

interface DialogProps {
  ticket: Decided;
  gate: OpenGate;
  onClose: () => void;
}

function Checked({
  ticket,
  gate,
  captions,
  deciding,
}: Omit<DialogProps, 'onClose'> & { captions: string[]; deciding: Deciding }): ReactNode {
  const { draft, edit, isSending }: Deciding = deciding;
  const before: Gate | undefined = lastAsked(ticket.gates ?? [], gate);
  const asked: ScreensDraft = splitComment(before?.comment ?? '');

  return (
    <div className="grid grid-cols-1 gap-6 overflow-y-auto p-4">
      <About ticket={ticket} gate={gate} asked={before} />
      <Screens ticket={ticket} captions={captions} asked={asked} deciding={deciding} />
      <GoneComments asked={asked} captions={captions} />
      <CommentBox
        label="Anything else missing or wrong?"
        value={draft.general}
        asked={asked.general}
        isSending={isSending}
        onChange={(general) => edit((now) => ({ ...now, general }))}
      />
    </div>
  );
}

export function UiCheckDialog({ ticket, gate, onClose }: DialogProps): ReactNode {
  const captions: string[] = pairsOf(ticket).map(captionOf);
  const deciding: Deciding = useDeciding({ ticket, gate, onClose }, captions);
  const title: string = `${GATE_LABEL[gate.kind]} · ${ticket.key}`;
  const ignore = (e: FormEvent): void => e.preventDefault();

  return (
    <Dialog
      title={title}
      onClose={onClose}
      busy={deciding.isSending}
      className="w-[min(960px,94vw)]"
    >
      <form onSubmit={ignore} className="flex min-h-0 flex-col">
        <Checked ticket={ticket} gate={gate} captions={captions} deciding={deciding} />
        <Buttons deciding={deciding} />
      </form>
    </Dialog>
  );
}
