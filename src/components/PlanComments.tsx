import type { CreatePlanComment, OpenGate, PlanComment, TicketSummary } from '../api/types';
import { PLAN_UNREAD, ReadProblem, useDecision } from './TicketPanel';
import { useState, type ReactNode, type RefObject } from 'react';
import { SMALL_BUTTON, WORDLESS_NOTE } from '../lib/constants';
import { isRepeat, isTyping } from '../lib/shortcut';
import { waitsForPlanApproval } from '../lib/board';
import * as Plan from '../lib/planComments';
import * as Api from '../api/queries';
import { toast } from '../lib/toast';
import { cx } from '../lib/format';
import { Avatar } from './ui';

export interface Writer {
  openId?: string;
  isSaving: boolean;
  begin: (words: Plan.PickedWords) => Promise<void>;
  open: (card: Plan.Marked) => Promise<void>;
  write: (text: string) => void;
  // NOTE: false when forge has not got what is typed: the card then stays open.
  save: () => Promise<boolean>;
  remove: () => Promise<void>;
  canDelete: boolean;
}

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

type Store = (writing: Plan.Writing) => Promise<PlanComment>;

function useStore(ticketId: string): Store {
  const { mutateAsync: add } = Api.useAddPlanComment(ticketId);
  const { mutateAsync: edit } = Api.useEditPlanComment(ticketId);
  const store: Store = async ({ edited, words, text }: Plan.Writing): Promise<PlanComment> => {
    const body: string = text.trim();
    if (edited) {
      const changed: PlanComment = await edit({ id: edited.id, body });

      return changed;
    }

    const comment: CreatePlanComment = Plan.toCreateComment(words, body);
    const added: PlanComment = await add(comment);

    return added;
  };

  return store;
}

type Change = Pick<Plan.Writing, 'problem'> & { text?: string };

interface OpenCard {
  openId?: string;
  start: (to?: Plan.Writing) => void;
  change: (to: Change) => void;
  show: (id: string) => void;
  close: () => void;
  attempt: (request: () => Promise<unknown>) => Promise<boolean>;
}

// NOTE: what is typed in the open card outlives the reader: closing the plan keeps it.
function useOpenCard({ writing }: Plan.PlanDraft, onDraft: Plan.EditDraft): OpenCard {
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

  // NOTE: the card stays open, with the reason, when forge refuses.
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

function useSave(
  ticketId: string,
  { writing }: Plan.PlanDraft,
  { change, close, attempt }: OpenCard,
): () => Promise<boolean> {
  const store: Store = useStore(ticketId);
  const isSavingNow: () => boolean = Api.useIsSavingNow(ticketId);
  const save = async (): Promise<boolean> => {
    if (isSavingNow()) return false;
    if (!writing || !Plan.isChanged(writing)) {
      close();

      return true;
    }

    if (!writing.text.trim()) {
      change({ problem: WORDLESS_NOTE });

      return false;
    }

    const isStored: boolean = await attempt(() => store(writing));

    return isStored;
  };

  return save;
}

function useRemove(
  ticketId: string,
  { openId, close, attempt }: OpenCard,
  canDelete: boolean,
): () => Promise<void> {
  const { mutateAsync: erase } = Api.useDeletePlanComment(ticketId);
  const remove = async (): Promise<void> => {
    if (!openId || !canDelete) {
      close();
      return;
    }

    await attempt(() => erase(openId));
  };

  return remove;
}

export function useWriter(
  ticketId: string,
  comments: PlanComment[],
  draft: Plan.PlanDraft,
  onDraft: Plan.EditDraft,
): Writer {
  const me: string | undefined = Api.useMe()?.email;
  const card: OpenCard = useOpenCard(draft, onDraft);
  const { openId, start, change, show }: OpenCard = card;
  const save: () => Promise<boolean> = useSave(ticketId, draft, card);
  const isSaving: boolean = Api.useIsSavingComment(ticketId);
  const canDelete: boolean = comments.some((c) => c.id === openId && Plan.isEditable(c, me));
  const remove: () => Promise<void> = useRemove(ticketId, card, canDelete);
  const begin = async (words: Plan.PickedWords): Promise<void> => {
    const isFree: boolean = await save();
    if (isFree) start({ words, text: '' });
  };

  const open = async (to: Plan.Marked): Promise<void> => {
    // NOTE: `to` has the text from before what is typed in it now.
    if (Plan.isSaved(to) && to.id === openId) return;
    const isFree: boolean = await save();
    if (!isFree || !Plan.isSaved(to)) return;
    if (Plan.isEditable(to, me)) start({ edited: to, text: to.body });
    else show(to.id);
  };

  const write = (text: string): void => change({ text, problem: undefined });

  return { openId, isSaving, begin, open, write, save, remove, canDelete };
}

function CardHead({ card, place }: { card: Plan.Marked; place: string }): ReactNode {
  const nameOf: ReturnType<typeof Api.useNameOf> = Api.useNameOf();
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
}): ReactNode {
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

interface Action {
  label: string;
  look?: string;
  onPress: () => void;
}

interface EditorChoice {
  isAsking: boolean;
  actions: Action[];
}

/** What can be done with the comment being typed, or the answers once Delete asked. */
function useEditorChoice(writing: Plan.Writing, writer: Writer): EditorChoice {
  const [isArmed, setArmed] = useState<boolean>(false);
  // NOTE: only one that forge has is lost for good.
  const isAsking: boolean = isArmed && writer.canDelete;
  // NOTE: one that was sent or deleted meanwhile can only be let go.
  const label: string = writer.canDelete || writing.words ? 'Delete' : 'Discard';
  const drop = (): void => {
    setArmed(false);
    void writer.remove();
  };

  const onPress: () => void = writer.canDelete ? () => setArmed(true) : drop;
  const typing: Action[] = [
    { label, look: 'text-muted', onPress },
    { label: 'Done', onPress: () => void writer.save() },
  ];

  const sure: Action[] = [
    { label: 'Keep it', onPress: () => setArmed(false) },
    { label: 'Yes, delete', look: 'text-bad', onPress: drop },
  ];

  const actions: Action[] = isAsking ? sure : typing;

  return { isAsking, actions };
}

function EditorActions({ writing, writer }: { writing: Plan.Writing; writer: Writer }): ReactNode {
  const { isAsking, actions }: EditorChoice = useEditorChoice(writing, writer);

  return (
    <span className="flex items-center justify-end gap-1">
      {writer.isSaving && <span className="text-muted mr-auto text-[12.5px]">Not saved yet…</span>}
      {isAsking && (
        <span role="alert" className="text-bad mr-auto text-[12.5px]">
          Delete this comment?
        </span>
      )}
      {actions.map(({ label, look, onPress }, i) => (
        // NOTE: by place, so the focus stays when the words on a button change.
        <button
          key={i}
          type="button"
          className={cx(SMALL_BUTTON, look)}
          onClick={(e) => !isRepeat(e) && onPress()}
        >
          {label}
        </button>
      ))}
    </span>
  );
}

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
}): ReactNode {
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
      <EditorActions writing={writing} writer={writer} />
    </div>
  );
}

export interface Judged {
  ticket: TicketSummary;
  version: Plan.PlanVersion;
  // NOTE: true until forge says that this is still the plan the gate is about.
  isUnread: boolean;
  // NOTE: only approving needs this to be empty: changes can always be asked for.
  whyNot?: string;
  draft: Plan.PlanDraft;
  onDraft: Plan.EditDraft;
  onDecided: () => void;
}

interface Judging extends Judged {
  read: Api.PlanCommentsRead;
  cards: Plan.Marked[];
  writer: Writer;
  // NOTE: something is on its way to forge, so nothing changes meanwhile.
  isLocked: boolean;
}

const isUnsent = (card: Plan.Marked): boolean => !Plan.isSaved(card) || !Plan.isSent(card);

function tipFor({ cards, version }: Pick<Judging, 'cards' | 'version'>, count: number): string {
  if (!count) return 'The build starts once you approve.';
  if (cards.some((card) => isUnsent(card) && !Plan.isOn(card, version)))
    return 'The plan changed after some of the comments. Check them, then send them.';

  return 'The agent will update the plan for you to review.';
}

type SendDecision = ReturnType<typeof useDecision>['send'];

function useSend(
  { ticket, writer, draft }: Pick<Judging, 'ticket' | 'writer' | 'draft'>,
  decide: SendDecision,
): () => Promise<void> {
  const isSavingNow: () => boolean = Api.useIsSavingNow(ticket.id);
  const send = async (): Promise<void> => {
    // NOTE: a second quick press would say that what the first one is saving could not be saved.
    if (isSavingNow()) return;
    const isSaved: boolean = await writer.save();
    if (isSaved) {
      const note: string = draft.note.trim();
      decide('changes_requested', note);
      return;
    }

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

// NOTE: the last choice is the main one.
function Choices({ choices }: { choices: Choice[] }): ReactNode {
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

// NOTE: asks twice with anything unsent, and the second press is on the other side of the first.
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

interface Offered {
  choices: Choice[];
  wrong?: string;
  tip: string;
}

function useChoices({ gate, ...judging }: Judging & { gate: OpenGate }): Offered {
  const { ticket, read, draft, isUnread, whyNot, isLocked, onDecided } = judging;
  const { send: decide, problem } = useDecision(ticket, gate, onDecided);
  const sendBack: () => Promise<void> = useSend(judging, decide);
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

function Decide(props: Judging & { gate: OpenGate }): ReactNode {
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

function CommentsSkeleton(): ReactNode {
  return (
    <div role="status" aria-label="Loading comments" className="flex flex-col gap-2.5 py-2">
      {['46%', '92%', '70%'].map((width) => (
        <span key={width} className="orbit-sk h-2.5 rounded-md" style={{ width }} />
      ))}
    </div>
  );
}

function NoCards({ read, canWrite }: Pick<RailProps, 'read' | 'canWrite'>): ReactNode {
  if (read.error) return null;
  if (read.isPending) return <CommentsSkeleton />;
  const said: string = canWrite
    ? 'Select words in the plan to comment on them, or use the icon beside a line.'
    : 'No comments yet.';

  return <p className="text-muted">{said}</p>;
}

type RailProps = Judging & {
  rail: RefObject<HTMLDivElement | null>;
  onOpen: (card: Plan.Marked) => void;
  canWrite: boolean;
};

function Card({
  card,
  version,
  draft: { writing },
  writer,
  onOpen,
}: Pick<RailProps, 'version' | 'draft' | 'writer' | 'onOpen'> & { card: Plan.Marked }): ReactNode {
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

// NOTE: these have no words in the plan on screen, so they go under the cards that do.
function EarlierCards({ earlier, ...props }: RailProps & { earlier: Plan.Marked[] }): ReactNode {
  return (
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
  );
}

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
      {Plan.hasCards(earlier) && <EarlierCards earlier={earlier} {...props} />}
    </>
  );
}

export function PlanCommentsRail(props: RailProps): ReactNode {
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
          {!cards.length && <NoCards read={read} canWrite={canWrite} />}
          <Cards {...props} />
        </div>
      </div>
      {gate && canDecide && <Decide gate={gate} {...props} />}
    </aside>
  );
}
