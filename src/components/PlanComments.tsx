import { PLAN_UNREAD, ReadProblem, useDecision } from './TicketPanel';
import type { OpenGate, PlanComment, TicketSummary } from '../api/types';
import { useState, type ReactNode, type RefObject } from 'react';
import { waitsForPlanApproval } from '../lib/board';
import { isRepeat, isTyping } from '../lib/shortcut';
import * as Plan from '../lib/planComments';
import * as Api from '../api/queries';
import { toast } from '../lib/toast';
import { cx } from '../lib/format';
import { Avatar } from './ui';

/** The one comment being typed, and which card is open. */
export interface Writer {
  openId?: string;
  /** A comment is on its way to forge, or its delete is. */
  isSaving: boolean;
  begin: (words: Plan.PickedWords) => Promise<void>;
  open: (card: Plan.Marked) => Promise<void>;
  write: (text: string) => void;
  /** Saves what is typed and closes the card. False when forge has not got it: it then stays open. */
  save: () => Promise<boolean>;
  /** Deletes the open comment, or drops one that forge does not have. */
  remove: () => Promise<void>;
  /** Whether the open comment is one that forge lets this person delete. */
  canDelete: boolean;
}

const WORDLESS: string = 'Write the comment or delete it.';

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Sends one comment to forge: a new one, or what an edited one says now. */
function useStore(ticketId: string): (writing: Plan.Writing) => Promise<PlanComment> {
  const { mutateAsync: add } = Api.useAddPlanComment(ticketId);
  const { mutateAsync: edit } = Api.useEditPlanComment(ticketId);
  const store = async ({ edited, words, text }: Plan.Writing): Promise<PlanComment> => {
    const body: string = text.trim();
    const saved: PlanComment = edited
      ? await edit({ id: edited.id, body })
      : await add(Plan.toCreateComment(words, body));

    return saved;
  };

  return store;
}

type Change = Pick<Plan.Writing, 'problem'> & { text?: string };

/** The open card. What is typed in it outlives the reader: closing the plan keeps it. */
function useOpenCard({ writing }: Plan.PlanDraft, onDraft: Plan.EditDraft) {
  const [opened, setOpened] = useState<string>();
  const openId: string | undefined = writing ? Plan.cardOf(writing) : opened;
  const start = (to?: Plan.Writing): void =>
    onDraft(({ note }) => ({ note, ...(to && { writing: to }) }));

  const change = (to: Change): void =>
    onDraft((d) => ({ ...d, ...(d.writing && { writing: { ...d.writing, ...to } }) }));

  const close = (): void => {
    start();
    setOpened(undefined);
  };

  /** Runs a request about the card, and keeps it open, with the reason, when forge refuses. */
  const attempt = async (request: () => Promise<unknown>): Promise<boolean> => {
    try {
      await request();
    } catch (error) {
      change({ problem: reasonOf(error) });

      return false;
    }
    close();

    return true;
  };

  return { openId, start, change, show: setOpened, close, attempt };
}

/** Saves what is typed, if anything is, and closes the card. */
function useSave(
  ticketId: string,
  { writing }: Plan.PlanDraft,
  { change, close, attempt }: ReturnType<typeof useOpenCard>,
): () => Promise<boolean> {
  const store = useStore(ticketId);
  const isSavingNow = Api.useIsSavingNow(ticketId);
  const save = async (): Promise<boolean> => {
    if (isSavingNow()) return false;
    if (!writing || !Plan.isChanged(writing)) {
      close();

      return true;
    }

    if (!writing.text.trim()) {
      change({ problem: WORDLESS });

      return false;
    }
    const isStored: boolean = await attempt(() => store(writing));

    return isStored;
  };

  return save;
}

export function useWriter(
  ticketId: string,
  comments: PlanComment[],
  draft: Plan.PlanDraft,
  onDraft: Plan.EditDraft,
): Writer {
  const me: string | undefined = Api.useMe()?.email;
  const card = useOpenCard(draft, onDraft);
  const { openId, start, change, show, close, attempt } = card;
  const save = useSave(ticketId, draft, card);
  const { mutateAsync: erase } = Api.useDeletePlanComment(ticketId);
  const isSaving: boolean = Api.useIsSavingComment(ticketId);
  const canDelete: boolean = comments.some((c) => c.id === openId && Plan.isEditable(c, me));
  const begin = async (words: Plan.PickedWords): Promise<void> => {
    const isFree: boolean = await save();
    if (isFree) start({ words, text: '' });
  };

  const open = async (to: Plan.Marked): Promise<void> => {
    const isFree: boolean = await save();
    if (!isFree || !Plan.isSaved(to)) return;
    if (Plan.isEditable(to, me)) start({ edited: to, text: to.body });
    else show(to.id);
  };

  const remove = async (): Promise<void> => {
    if (!openId || !canDelete) return close();
    await attempt(() => erase(openId));
  };

  const write = (text: string): void => change({ text, problem: undefined });

  return { openId, isSaving, begin, open, write, save, remove, canDelete };
}

const SMALL = 'tk-btn h-7 px-[9px] text-[12.5px]';

/** Who wrote a comment, where, and the words it is about. */
function CardHead({ card, place }: { card: Plan.Marked; place: string }) {
  const nameOf = Api.useNameOf();
  const me: string = Api.useMe()?.email ?? '';
  const author: string = Plan.isSaved(card) ? card.user_id : me;
  const isSent: boolean = Plan.isSaved(card) && Plan.isSent(card);

  return (
    <span className="text-muted flex w-full flex-col gap-1 text-[12.5px]">
      <span className="flex w-full items-center gap-1.5">
        <Avatar name={author} label={nameOf(author)} size={16} />
        <span className="min-w-0 flex-1 truncate font-medium text-(--tk-text)">
          {nameOf(author)}
        </span>
        <span className="flex-none tabular-nums">{isSent ? `${place} · Sent` : place}</span>
      </span>
      {card.quote && <span className="w-full truncate">{card.quote.replace(/\s+/g, ' ')}</span>}
    </span>
  );
}

/** A comment as it reads. A press opens it: to change it, or to see its words. */
function CommentCard({
  comment,
  place,
  isOpen,
  onOpen,
}: {
  comment: PlanComment;
  place: string;
  isOpen: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={isOpen}
      onClick={onOpen}
      className={cx(
        'hover:bg-panel2 flex w-full flex-col gap-[3px] rounded-[7px] px-2.5 py-2 text-left transition-colors duration-160',
        isOpen && 'bg-panel2',
      )}
    >
      <CardHead card={comment} place={place} />
      <span className="w-full text-subtitle whitespace-pre-line [overflow-wrap:anywhere]">
        {comment.body}
      </span>
    </button>
  );
}

// NOTE: a newer plan moves the card to the earlier versions, which must not end typing elsewhere.
const focusWhenIdle = (field: HTMLTextAreaElement | null): void => {
  if (!isTyping()) field?.focus();
};

/** The comment being typed, which only its author sees until it is saved. */
function CommentEditor({
  card,
  place,
  writing,
  writer,
}: {
  card: Plan.Marked;
  place: string;
  writing: Plan.Writing;
  writer: Writer;
}) {
  // NOTE: one that was sent or deleted meanwhile can only be let go.
  const dropLabel: string = writer.canDelete || writing.words ? 'Delete' : 'Discard';

  return (
    <div className="tk-pop flex flex-col gap-2 rounded-[10px] p-2.5">
      <CardHead card={card} place={place} />
      <textarea
        ref={focusWhenIdle}
        value={writing.text}
        rows={2}
        maxLength={Plan.MAX_COMMENT}
        readOnly={writer.isSaving}
        onChange={(e) => writer.write(e.target.value)}
        placeholder="What should change here?"
        aria-label={`Your comment on ${place.toLowerCase()}`}
        className="tk-field max-h-40 min-h-[60px]"
      />
      {writing.problem && (
        <p role="alert" className="text-bad text-[12.5px] [overflow-wrap:anywhere]">
          {writing.problem}
        </p>
      )}
      <span className="flex items-center justify-end gap-1">
        {writer.isSaving && (
          <span className="text-muted mr-auto text-[12.5px]">Not saved yet…</span>
        )}
        <button
          type="button"
          className={cx(SMALL, 'text-muted')}
          onClick={() => void writer.remove()}
        >
          {dropLabel}
        </button>
        <button type="button" className={SMALL} onClick={() => void writer.save()}>
          Done
        </button>
      </span>
    </div>
  );
}

/** What is read of a plan and said about it. */
export interface Judged {
  ticket: TicketSummary;
  version: Plan.PlanVersion;
  /** Forge has yet to say that this is still the plan the gate is about. */
  isUnread: boolean;
  /** Why the plan cannot be approved as it shows here. Changes can always be asked for. */
  whyNot?: string;
  draft: Plan.PlanDraft;
  onDraft: Plan.EditDraft;
  onDecided: () => void;
}

interface Judging extends Judged {
  read: Api.PlanCommentsRead;
  /** Every card, in the order of the plan. */
  cards: Plan.Marked[];
  writer: Writer;
  /** Something is on its way to forge, so nothing changes meanwhile. */
  isLocked: boolean;
}

const isUnsent = (card: Plan.Marked): boolean => !Plan.isSaved(card) || !Plan.isSent(card);

/** What sending does, or approving when there is nothing to send. */
function tipFor({ cards, version }: Pick<Judging, 'cards' | 'version'>, count: number): string {
  if (!count) return 'The build starts once you approve.';
  if (cards.some((card) => isUnsent(card) && !Plan.isOn(card, version)))
    return 'The plan changed after some of the comments. Check them, then send them.';

  return 'The agent will update the plan for you to review.';
}

/** Saves what is typed and then sends the plan back, or stops when forge did not take it. */
function useSend(
  { ticket, writer, draft }: Pick<Judging, 'ticket' | 'writer' | 'draft'>,
  decide: ReturnType<typeof useDecision>['send'],
): () => Promise<void> {
  const send = async (): Promise<void> => {
    const isSaved: boolean = await writer.save();
    if (isSaved) return decide('changes_requested', draft.note.trim());
    // NOTE: the card says why, but the plan may have been closed meanwhile.
    toast(`${ticket.key}: a comment could not be saved, so the plan was not sent back.`);
  };

  return send;
}

interface Choice {
  label: string;
  isOff: boolean;
  onPress: () => void;
}

/** What a person can press now, the main one last. */
function Choices({ choices }: { choices: Choice[] }) {
  return (
    <div className="flex gap-1.5">
      {choices.map(({ label, isOff, onPress }, i) => (
        // NOTE: by place, so the focus stays when the words on a button change.
        <button
          key={i}
          type="button"
          disabled={isOff}
          className={cx('tk-btn flex-1', i === choices.length - 1 ? 'tk-pri' : 'tk-line')}
          onClick={(e) => !isRepeat(e) && onPress()}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * Approving, which asks twice with anything unsent: the second press is on the other side of the
 * first.
 */
function useApprove(
  gateId: string,
  warning: string | undefined,
  isOff: boolean,
  onApprove: () => void,
): { approve: Choice; sure?: Choice[] } {
  // NOTE: kept with its gate, so a press never counts for the plan that comes after.
  const [armedAt, setArmedAt] = useState<string>();
  // NOTE: a press was about what was unsent then, and must not count for what is written later.
  if (armedAt && !warning) setArmedAt(undefined);
  const isArmed: boolean = armedAt === gateId;
  const onPress = (): void => (warning ? setArmedAt(gateId) : onApprove());
  const approve: Choice = { label: 'Approve', isOff, onPress };
  const sure: Choice[] = [
    { label: 'Not yet', isOff: false, onPress: () => setArmedAt(undefined) },
    { label: 'Yes, approve', isOff, onPress: onApprove },
  ];

  return { approve, ...(isArmed && { sure }) };
}

/** What a person can decide, and what is said about it. */
function useChoices({ gate, ...judging }: Judging & { gate: OpenGate }) {
  const { ticket, read, draft, isUnread, whyNot, isLocked, onDecided } = judging;
  const { send: decide, problem } = useDecision(ticket, gate, onDecided);
  const sendBack = useSend(judging, decide);
  const unsent: Plan.Unsent = Plan.toUnsent(read, draft);
  const warning: string | undefined = Plan.approveWarning(unsent);
  const isOff: boolean = isLocked || isUnread;
  const cannotApprove: boolean = isOff || !!whyNot || unsent.isPending;
  const { approve, sure } = useApprove(gate.id, warning, cannotApprove, () => decide('approved'));
  const send: Choice = { label: 'Send', isOff, onPress: () => void sendBack() };
  const open: Choice[] = unsent.count ? [approve, send] : [approve];
  const choices: Choice[] = sure ?? open;
  const tip: string = isUnread ? PLAN_UNREAD : (whyNot ?? tipFor(judging, unsent.count));
  const wrong: string | undefined = sure ? warning : problem;

  return { choices, wrong, tip };
}

/** Under the comments: one on the whole plan, then send them all, or approve. */
function Decide(props: Judging & { gate: OpenGate }) {
  const { draft, onDraft, isLocked } = props;
  const { choices, wrong, tip } = useChoices(props);

  return (
    <div className="border-line flex flex-none flex-col gap-3 border-t px-5 pt-4 pb-5">
      <textarea
        value={draft.note}
        readOnly={isLocked}
        rows={2}
        maxLength={Plan.MAX_COMMENT}
        onChange={(e) => onDraft((d) => ({ ...d, note: e.target.value }))}
        placeholder="Comment on the whole plan"
        aria-label="Comment on the whole plan"
        className="tk-field max-h-[140px] min-h-[60px]"
      />
      <p
        role={wrong ? 'alert' : undefined}
        aria-live="polite"
        className={cx('text-[12.5px] text-pretty', wrong ? 'text-bad' : 'text-muted')}
      >
        {wrong ?? tip}
      </p>
      <Choices choices={choices} />
    </div>
  );
}

/** What shows in place of the comments while there are none. */
function noneSaid(read: Api.PlanCommentsRead, canWrite: boolean): string | undefined {
  if (read.error) return undefined;
  if (read.isPending) return 'Reading the comments…';
  const said: string = canWrite
    ? 'Select words in the plan to comment on them, or use the icon beside a line.'
    : 'No comments yet.';

  return said;
}

type RailProps = Judging & {
  rail: RefObject<HTMLDivElement | null>;
  onOpen: (card: Plan.Marked) => void;
  /** Whether this person can comment on this plan. */
  canWrite: boolean;
};

/** A comment, as it reads or as it is typed. */
function Card({
  card,
  version,
  draft: { writing },
  writer,
  onOpen,
}: Pick<RailProps, 'version' | 'draft' | 'writer' | 'onOpen'> & { card: Plan.Marked }) {
  const place: string = Plan.placeLabel(card, version);
  if (writing && Plan.cardOf(writing) === card.id)
    return <CommentEditor card={card} place={place} writing={writing} writer={writer} />;
  if (!Plan.isSaved(card)) return null;

  return (
    <CommentCard
      comment={card}
      place={place}
      isOpen={card.id === writer.openId}
      onOpen={() => onOpen(card)}
    />
  );
}

/** The cards beside the plan's words, then those on earlier versions, which have no words here. */
function Cards(props: RailProps): ReactNode {
  const { cards, version } = props;
  const isHere = (card: Plan.Marked): boolean => Plan.isOn(card, version);
  const earlier: Plan.Marked[] = cards.filter((card) => !isHere(card));

  return (
    <>
      {cards.filter(isHere).map((card) => (
        <div
          key={card.id}
          data-comment={card.id}
          className="min-[900px]:absolute min-[900px]:inset-x-2.5"
        >
          <Card card={card} {...props} />
        </div>
      ))}
      {earlier.length > 0 && (
        <section
          data-earlier
          aria-label="Earlier versions"
          className="flex flex-col gap-1.5 min-[900px]:absolute min-[900px]:inset-x-2.5"
        >
          <h4 className="text-muted px-2.5 pt-3 font-semibold">Earlier versions</h4>
          {earlier.map((card) => (
            <div key={card.id} data-comment={card.id}>
              <Card card={card} {...props} />
            </div>
          ))}
        </section>
      )}
    </>
  );
}

/** Beside the plan: what everyone said about it, and the decision for who can make it. */
export function PlanCommentsRail(props: RailProps) {
  const { ticket, rail, cards, read, canWrite, isLocked } = props;
  const canDecide: boolean = Api.useCan('gates:decide');
  const gate: OpenGate | undefined = waitsForPlanApproval(ticket) ? ticket.gate : undefined;

  return (
    <aside
      aria-label="Comments on the plan"
      className="border-line flex w-[330px] min-h-0 flex-none flex-col border-l max-[899px]:max-h-[46%] max-[899px]:w-full max-[899px]:border-t max-[899px]:border-l-0"
    >
      {read.error && (
        <div className="flex-none px-5 pt-4">
          <ReadProblem {...read} />
        </div>
      )}
      <div className="min-h-0 flex-auto overflow-x-hidden max-[899px]:overflow-y-auto min-[900px]:overflow-clip">
        <div ref={rail} inert={isLocked} className="relative flex flex-col gap-1.5 px-5 pt-6 pb-4">
          <h3 className="flex items-baseline gap-2 text-[15px] font-semibold">
            Comments
            <span className="text-muted font-mono text-caption font-normal">
              {read.comments.length || ''}
            </span>
          </h3>
          {!cards.length && <p className="text-muted">{noneSaid(read, canWrite)}</p>}
          <Cards {...props} />
        </div>
      </div>
      {gate && canDecide && <Decide gate={gate} {...props} />}
    </aside>
  );
}
