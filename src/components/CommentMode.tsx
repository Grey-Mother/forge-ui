import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useMe } from '../api/queries';
import {
  CARD_WIDTH,
  cardAt,
  componentsOf,
  describeElement,
  type CommentTarget,
  type Message,
} from '../lib/comment';
import { ago, cx } from '../lib/format';
import { nameOf } from '../lib/people';
import { toast } from '../lib/toast';
import { FoldedMarkdown } from './Markdown';
import { Icon } from './ui';

interface Point {
  x: number;
  y: number;
}

interface Pin extends Point {
  id: string;
  el: Element;
  /** As it was when the comment was left: a reply says the same, though a reload replaced it. */
  target: CommentTarget;
  /** What was said on it, oldest first. */
  messages: Message[];
}

interface Picked {
  el: Element;
  /** Where the composer goes. */
  at: CSSProperties;
}

interface Done {
  id: string;
  note: string;
  /** Claude could not do it: `note` says why. */
  failed?: unknown;
}

const FRAME_GAP = 5;
const PIN_SIZE = 28;

/** Claude's answer comes back over Vite's own socket. Taken here, not in the component: a hot update
 * of this file drops its listeners, and only running the file again puts them back. */
const DONE = 'comment:done';
import.meta.hot?.on(DONE, (detail: unknown) => dispatchEvent(new CustomEvent(DONE, { detail })));

const isDone = (value: unknown): value is Done =>
  typeof value === 'object' &&
  value !== null &&
  'id' in value &&
  typeof value.id === 'string' &&
  'note' in value &&
  typeof value.note === 'string';

/** The element an event is about, unless it is this overlay's own. */
const targetOf = (e: Event): Element | null =>
  e.target instanceof Element && !e.target.closest('[data-comment-ui]') ? e.target : null;

const clamp = (value: number, low: number, high: number): number =>
  Math.min(Math.max(value, low), Math.max(low, high));

/** Where the tip of an element's pin points: its top right corner, with the pin kept on screen. */
function cornerOf(el: Element): Point {
  const rect = el.getBoundingClientRect();
  return {
    x: clamp(rect.right - 6, 6, innerWidth - PIN_SIZE - 6),
    y: clamp(rect.top + 6, PIN_SIZE + 6, innerHeight - 6),
  };
}

/** Under the element, or above it when there is no room, where it grows upwards. */
function composerAt(el: Element): CSSProperties {
  const rect = el.getBoundingClientRect();
  const left: number = clamp(rect.left - FRAME_GAP, 12, innerWidth - CARD_WIDTH - 12);
  return rect.bottom + 180 > innerHeight
    ? { left, bottom: clamp(innerHeight - rect.top + 14, 12, innerHeight - 180) }
    : { left, top: Math.max(rect.bottom + 14, 12) };
}

/** The rounded frame round an element. It follows it each frame: agents turn, pages scroll. */
function Frame({ el }: { el: Element }) {
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const follow = () => {
      const rect = el.getBoundingClientRect();
      const [radius = '0px'] = getComputedStyle(el).borderTopLeftRadius.split(' ');
      Object.assign(frame.current?.style ?? {}, {
        left: `${rect.left - FRAME_GAP}px`,
        top: `${rect.top - FRAME_GAP}px`,
        width: `${rect.width + 2 * FRAME_GAP}px`,
        height: `${rect.height + 2 * FRAME_GAP}px`,
        borderRadius: `max(12px, calc(${radius} + ${FRAME_GAP}px))`,
      });
      raf = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(raf);
  }, [el]);
  return <div ref={frame} aria-hidden className="comment-frame" />;
}

/** Where a comment or a reply is written. It empties once it is sent. */
function MessageField({
  label,
  placeholder,
  autoFocus,
  onSend,
  className,
  style,
}: {
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
  onSend: (text: string) => Promise<boolean>;
  className: string;
  style?: CSSProperties;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    if (await onSend(text.trim())) setText('');
    setBusy(false);
  };

  return (
    <form onSubmit={submit} style={style} className={className}>
      <div className="comment-field rounded-[10px] p-2.5">
        <div className="flex items-start gap-1.5">
          <span aria-hidden className="comment-at rounded-full px-2 py-0.5">
            @Claude
          </span>
          <textarea
            autoFocus={autoFocus}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) void submit(e);
            }}
            placeholder={placeholder}
            aria-label={label}
            className="placeholder:text-soft field-sizing-content max-h-40 min-w-0 flex-1 resize-none bg-transparent py-0.5 outline-none"
          />
          <button
            type="submit"
            disabled={!text.trim() || busy}
            aria-label="Send to Claude"
            className="comment-send grid size-6.5 shrink-0 place-items-center self-end rounded-full text-white transition-opacity disabled:opacity-0"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="M8 13V3.5M3.5 8 8 3.5 12.5 8"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </div>
    </form>
  );
}

/** Claude's burst, on its orange. */
function ClaudeAvatar({ size }: { size: number }) {
  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className="bg-claude grid shrink-0 place-items-center rounded-full text-white"
    >
      <svg width="64%" height="64%" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.5">
        {[0, 30, 60, 90, 120, 150].map((deg) => (
          <path key={deg} d="M8 1v14" strokeLinecap="round" transform={`rotate(${deg} 8 8)`} />
        ))}
      </svg>
    </span>
  );
}

/** What people call you, or "You" until forge says who you are. */
function useMyName(): string {
  const me = useMe();
  const name: string = me ? nameOf(me) : 'You';

  return name;
}

/** The first letters of your first and last name. */
function Initials() {
  const words: string[] = useMyName().trim().split(/\s+/);
  return (
    <>
      {words[0]?.[0]}
      {words.length > 1 && words.at(-1)?.[0]}
    </>
  );
}

const youSaid = (text: string): Message => ({ from: 'you', text, at: Date.now() });

/** How many of your messages Claude has yet to answer. An answer too many answers nothing. */
const unanswered = (messages: Message[]): number =>
  messages.reduce((count, { from }) => (from === 'you' ? count + 1 : Math.max(0, count - 1)), 0);

const when = ({ at }: Message): string => ago(at).replace(/^just | ago$/, '');

/** Claude's place in the thread until its answer is there. */
function Working({ since }: { since: Message }) {
  return (
    <div role="status" className="grid grid-cols-[24px_1fr] items-center gap-x-2 gap-y-1.5">
      <span aria-hidden className="comment-dots">
        <i />
        <i />
        <i />
      </span>
      <span className="flex items-center gap-2">
        <span className="text-subtitle font-medium">Claude</span>
        <span className="text-soft text-caption">{when(since)}</span>
      </span>
      <span className="text-soft col-start-2">Working…</span>
    </div>
  );
}

/** Who wrote a message, and when. */
function Byline({ message }: { message: Message }) {
  const me: string = useMyName();
  const mine: boolean = message.from === 'you';
  return (
    <div className="flex min-w-0 items-center gap-2">
      {mine ? (
        <span
          aria-hidden
          className="comment-me grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-medium text-white uppercase"
        >
          <Initials />
        </span>
      ) : (
        <ClaudeAvatar size={24} />
      )}
      <span className="truncate text-subtitle font-medium">{mine ? me : 'Claude'}</span>
      <span className="text-soft text-caption whitespace-nowrap">{when(message)}</span>
    </div>
  );
}

/** A pin on its element, and what was said there: point at it to read, click it to stay. */
function Thread({
  pin,
  onReply,
  onDismiss,
}: {
  pin: Pin;
  onReply: (text: string) => Promise<boolean>;
  onDismiss: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const last: Message | undefined = pin.messages.at(-1);
  const asked: Message | undefined = pin.messages.findLast(({ from }) => from === 'you');
  const working: boolean = unanswered(pin.messages) > 0;
  const count: number = pin.messages.length;
  /** How many messages there were when you last looked. */
  const [read, setRead] = useState(count);
  if (open && read !== count) setRead(count);

  const stay = () => clearTimeout(leaving.current);
  // A moment's grace, to cross from the pin to its card. Not while you write in it.
  const leave = () => {
    stay();
    leaving.current = setTimeout(() => {
      if (!root.current?.matches(':hover, :focus-within')) setOpen(false);
    }, 200);
  };
  useEffect(() => () => clearTimeout(leaving.current), []);

  // The newest message shows from its start.
  useEffect(() => {
    const box = list.current;
    const newest = box?.lastElementChild;
    if (open && box && newest instanceof HTMLElement) {
      box.scrollTop = newest.offsetTop - box.offsetTop;
    }
  }, [open, count]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open]);

  return (
    <div
      ref={root}
      onMouseEnter={() => {
        stay();
        setOpen(true);
      }}
      onMouseLeave={leave}
      onBlur={leave}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-label={working ? 'Claude is working on it' : `Claude: ${last?.text}`}
        onClick={() => {
          // Shown first: a hidden field takes no focus.
          flushSync(() => setOpen(true));
          root.current?.querySelector('textarea')?.focus();
        }}
        style={{ left: pin.x, top: pin.y - PIN_SIZE, width: PIN_SIZE, height: PIN_SIZE }}
        className="comment-pin animate-pop fixed z-[65] grid place-items-center text-caption font-medium text-white uppercase"
      >
        <Initials />
        {/* Claude's dot: it pulses while Claude works, and stays until you have read the answer. */}
        {(working || read < count) && (
          <span
            aria-hidden
            className={cx(
              'comment-dot',
              working && 'animate-breathe',
              last?.failed ? 'bg-bad' : 'bg-claude',
            )}
          />
        )}
      </button>
      <div
        role="dialog"
        aria-label="Comment thread"
        hidden={!open}
        style={{
          ...cardAt({ x: pin.x + PIN_SIZE / 2, y: pin.y - PIN_SIZE / 2 }),
          width: CARD_WIDTH,
        }}
        className="comment-card text-subtitle fixed z-[70] flex flex-col rounded-[18px]"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 pt-3 pr-2.5 pb-1.5 pl-4">
          {pin.messages[0] && <Byline message={pin.messages[0]} />}
          <span className="text-muted flex shrink-0">
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Done: take this comment off the page"
              title="Done: take it off the page"
              className="hover:bg-panel2 hover:text-ink grid size-7 place-items-center rounded-lg"
            >
              <Icon name="check" size={16} />
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close"
              title="Close (Esc)"
              className="hover:bg-panel2 hover:text-ink grid size-7 place-items-center rounded-lg"
            >
              <Icon name="close" size={16} />
            </button>
          </span>
        </div>
        <div ref={list} className="grid min-h-0 gap-3.5 overflow-y-auto px-4 pb-3">
          {pin.messages.map((m, i) => (
            <div key={i} className="grid min-w-0 gap-1.5">
              {i > 0 && <Byline message={m} />}
              {m.from === 'you' ? (
                <p className="leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {i === 0 && <span className="comment-link">@Claude </span>}
                  {m.text}
                </p>
              ) : (
                <div className={cx(m.failed && 'text-bad')}>
                  <FoldedMarkdown text={m.text} moreClass="text-muted hover:text-ink mt-1" />
                </div>
              )}
            </div>
          ))}
          {working && asked && <Working since={asked} />}
        </div>
        {/* It stays while Claude works, so what you are writing does too. */}
        <MessageField label="Reply to Claude" onSend={onReply} className="shrink-0 px-4 pb-4" />
      </div>
    </div>
  );
}

/**
 * Where the overlay goes. A modal dialog makes the rest of the page inert, so inside one the
 * overlay has to be its child. It is moved, not drawn again, when a dialog opens or closes: that
 * would take the pins with it, and what is being written in them.
 */
function useHost(active: boolean): HTMLElement {
  const [host] = useState(() => document.createElement('div'));
  useEffect(() => {
    if (!active) return;
    const settle = () => {
      const parent: Element = document.querySelector('dialog[open]') ?? document.body;
      if (host.parentElement !== parent) parent.append(host);
    };
    settle();
    const observer = new MutationObserver(settle);
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['open'] });
    return () => {
      observer.disconnect();
      host.remove();
    };
  }, [active, host]);
  return host;
}

/**
 * Dev server only (C): click anything, say what should change, and Claude Code changes it. The
 * comment goes to the dev server (scripts/comments-plugin.mjs), which starts Claude for it.
 */
export function CommentMode() {
  const [on, setOn] = useState(false);
  const [hovered, setHovered] = useState<Element | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [pins, setPins] = useState<Pin[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The key's place, not its letter, so it works in a Hebrew layout too.
      if (e.code !== 'KeyC' || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const typing = 'input:not([type=checkbox], [type=radio]), textarea, select';
      if (e.repeat || document.activeElement?.matches(typing)) return;
      e.preventDefault();
      setPicked(null);
      setHovered(null);
      setOn((was) => !was);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // While it is on, the page's own clicks are off: a click picks the element instead.
  useEffect(() => {
    if (!on) return;
    const onMove = (e: MouseEvent) => {
      if (!picked) setHovered(targetOf(e));
    };
    const onClick = (e: MouseEvent) => {
      const el = targetOf(e);
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      setPicked({ el, at: composerAt(el) });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Before a dialog or the command bar takes it as theirs.
      e.preventDefault();
      e.stopPropagation();
      if (picked) setPicked(null);
      else setOn(false);
    };
    document.documentElement.toggleAttribute('data-commenting', true);
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.documentElement.toggleAttribute('data-commenting', false);
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [on, picked]);

  // ponytail: pins follow a scroll or a resize, not a layout that shifts by itself. An element
  // that a hot reload replaced keeps its pin where it was.
  const pinned: boolean = pins.length > 0;
  const host: HTMLElement = useHost(on || pinned);
  useEffect(() => {
    if (!pinned) return;
    const place = () =>
      setPins((all) => all.map((p) => (p.el.isConnected ? { ...p, ...cornerOf(p.el) } : p)));
    addEventListener('scroll', place, true);
    addEventListener('resize', place);
    return () => {
      removeEventListener('scroll', place, true);
      removeEventListener('resize', place);
    };
  }, [pinned]);

  useEffect(() => {
    const onDone = (e: Event) => {
      const data: unknown = e instanceof CustomEvent ? e.detail : undefined;
      if (!isDone(data)) return;
      const { id, note: text } = data;
      const failed: boolean = !!data.failed;
      if (failed) toast('Claude did not finish a comment. Its pin says why.');
      setPins((all) =>
        all.map((p) =>
          p.id === id
            ? { ...p, messages: [...p.messages, { from: 'claude', text, at: Date.now(), failed }] }
            : p,
        ),
      );
    };
    addEventListener(DONE, onDone);
    return () => removeEventListener(DONE, onDone);
  }, []);

  /** Whether the dev server took it. */
  const send = async (
    id: string,
    comment: string,
    target: CommentTarget,
    thread: Message[],
  ): Promise<boolean> => {
    try {
      const res = await fetch('/__comments', {
        method: 'POST',
        body: JSON.stringify({ id, comment, ...target, thread }),
      });
      if (!res.ok) throw new Error(await res.text());
      const answer: unknown = await res.json();
      const listening: boolean =
        typeof answer === 'object' &&
        answer !== null &&
        'listening' in answer &&
        !!answer.listening;
      if (!listening) {
        toast('Kept: your Claude session takes it once it is done with the last one.');
      }
      return true;
    } catch (error) {
      toast(`The comment was not sent: ${error instanceof Error ? error.message : 'no answer'}`);
      return false;
    }
  };
  const comment = async (el: Element, text: string): Promise<boolean> => {
    const id: string = crypto.randomUUID().slice(0, 8);
    const target: CommentTarget = describeElement(el);
    const pin: Pin = {
      id,
      el,
      target,
      messages: [youSaid(text)],
      ...cornerOf(el),
    };
    // On the page before it is sent, so an answer always finds its pin.
    setPins((all) => [...all, pin]);
    const sent: boolean = await send(id, text, target, []);
    if (!sent) {
      setPins((all) => all.filter((p) => p.id !== id));
      return false;
    }
    setPicked(null);
    setOn(false);
    return true;
  };
  const reply = async (pin: Pin, text: string): Promise<boolean> => {
    const message: Message = youSaid(text);
    const change = (next: (messages: Message[]) => Message[]) =>
      setPins((all) =>
        all.map((p) => (p.id === pin.id ? { ...p, messages: next(p.messages) } : p)),
      );
    // There before it is sent, as in `comment`: a quick answer would count for an earlier message.
    change((messages) => [...messages, message]);
    const sent: boolean = await send(pin.id, text, pin.target, pin.messages);
    if (!sent) change((messages) => messages.filter((m) => m !== message));
    return sent;
  };

  if (!on && !pinned) return null;
  const target: Element | null = picked?.el ?? hovered;
  const name: string | undefined = target ? componentsOf(target, 1)[0] : undefined;

  return createPortal(
    // Dark on a light page too, as Claude's own comments are.
    <div data-comment-ui="" className="dark text-ink">
      {pins.map((pin) => (
        <Thread
          key={pin.id}
          pin={pin}
          onReply={(text) => reply(pin, text)}
          onDismiss={() => setPins((all) => all.filter((p) => p.id !== pin.id))}
        />
      ))}
      {on && target && <Frame el={target} />}
      {on && picked && (
        <MessageField
          label="Comment for Claude"
          placeholder="What should change?"
          autoFocus
          onSend={(text) => comment(picked.el, text)}
          style={{ ...picked.at, width: CARD_WIDTH }}
          className="comment-card animate-pop text-subtitle fixed z-[70] rounded-[18px] p-3"
        />
      )}
      {on && name && (
        <div
          role="status"
          className="comment-pill animate-pop text-body fixed bottom-7 left-1/2 z-[70] flex h-9 -translate-x-1/2 items-center gap-2 rounded-full pr-3 pl-2.5 whitespace-nowrap"
        >
          <span className="comment-blob" />
          <b className="font-semibold">{name}</b>
          <kbd className="text-soft font-mono text-micro">esc</kbd>
        </div>
      )}
    </div>,
    host,
  );
}
