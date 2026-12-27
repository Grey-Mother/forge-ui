import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { TokenAccess } from '../api/types';
import { isStill } from '../lib/media';
import { rem } from '../lib/scale';

/** One question, in seconds: typed, sent to the agent, worked on, answered, and gone. */
const SENT = 1.7;
const THINK = 2.5;
const REPLY = 3.5;
const SHOWN = 4.2;
const END = 8.2;
/** The moment to stand still at, for someone who wants no motion: the answer is there. */
const STILL = 6;

const LANES = [
  { n: 11, name: 'done', color: 'var(--color-ok)' },
  { n: 3, name: 'review', color: 'var(--color-warn)' },
  { n: 2, name: 'build', color: 'var(--color-ink)' },
  { n: 2, name: 'plan', color: 'var(--color-claude)' },
  { n: 6, name: 'backlog', color: 'var(--color-dim)' },
];

function BoardReply() {
  return (
    <>
      <div className="flex gap-[3px]">
        {LANES.map(({ n, name, color }) => (
          <i key={name} className="h-[5px] rounded-full" style={{ flex: n, background: color }} />
        ))}
      </div>
      <div className="text-muted mt-2.5 flex flex-wrap gap-x-3.5 gap-y-1 text-body">
        {LANES.map(({ n, name, color }) => (
          <span key={name} className="flex items-center gap-1.5">
            <i className="size-1.5 rounded-full" style={{ background: color }} />
            {n} {name}
          </span>
        ))}
      </div>
    </>
  );
}

/** What to ask first, each with the access it needs and what forge answers. */
const EXAMPLES: { ask: string; needs: TokenAccess; reply: ReactNode }[] = [
  { ask: 'Show me the forge board', needs: 'read', reply: <BoardReply /> },
  {
    ask: 'Where is GM-123, and what does its plan say?',
    needs: 'read',
    reply: (
      <>
        It’s in <b className="text-claude font-medium">Plan</b>, waiting for you. The plan has three
        steps.
      </>
    ),
  },
  {
    ask: 'Create a forge ticket to remove the legacy checkout flag',
    needs: 'write',
    reply: (
      <>
        <span className="text-muted block font-mono text-caption">GM-124</span>
        <span className="block font-medium">Remove the legacy checkout flag</span>
        <span className="text-muted block text-body">Added to Backlog</span>
      </>
    ),
  },
  {
    ask: 'Approve the plan of GM-123',
    needs: 'approve',
    reply: (
      <>
        <span className="text-ok">✓</span> Plan approved. GM-123 is on its way to Build.
      </>
    ),
  },
];

/** How far `t` is from `from` to `to`, 0 to 1, starting and ending softly. */
export function ease(t: number, from: number, to: number): number {
  const x: number = Math.max(0, Math.min(1, (t - from) / (to - from)));
  return x * x * (3 - 2 * x);
}

const LINE = 'M48 104C48 250 64 352 146 352';
const RING = 'M194 304A48 48 0 1 1 193.9 304';
/** A point on LINE, from the client (0) to the agent (1). */
function along(u: number): [x: number, y: number] {
  const v: number = 1 - u;
  const at = (a: number, b: number, c: number, d: number): number =>
    v ** 3 * a + 3 * v * v * u * b + 3 * v * u * u * c + u ** 3 * d;
  return [at(48, 48, 64, 146), at(104, 250, 352, 352)];
}

/** How long a poke keeps the agent busy, and when it bumps the client on a run up the line. */
const ROMP = 2.4;
const BUMP = 1.1;
const HOME = along(1);

/** Where a poked agent is, from its place: a lap of its ring, then a run to the client, in turns. */
export function rompAt(pokes: number, t: number): { x: number; y: number; size: number } {
  if (t >= ROMP) return { x: 0, y: 0, size: 1 };
  if (pokes % 2) {
    const r: number = 48 * ease(t, 0, 0.35) * (1 - ease(t, 1.95, 2.35));
    const angle: number = Math.PI * (4 * ease(t, 0.15, 2.15) - 0.5);
    return { x: Math.cos(angle) * r, y: Math.sin(angle) * r, size: 1 - (r / 48) * 0.55 };
  }
  // NOTE: the line ends at the ring's edge, and the agent stands in its middle.
  const out: number = ease(t, 0, 0.3) * (1 - ease(t, 2.05, 2.35));
  const [x, y] = along(1 - ease(t, 0.25, BUMP) * (1 - ease(t, 1.2, 2.1)));
  return { x: (x - HOME[0] - 48) * out, y: (y - HOME[1]) * out, size: 1 - out * 0.55 };
}

/** The parts of the scene that move, by their `data-part`. */
type Parts = Record<
  'ask' | 'typed' | 'caret' | 'dot' | 'arc' | 'agent' | 'client' | 'reply',
  HTMLElement
>;

/** A poke: how many there were, and the seconds since the last. */
interface Poke {
  count: number;
  t: number;
}

/** Draws the scene as it is `t` seconds into its question. */
function draw(parts: Parts, text: string, t: number, poke: Poke): void {
  const { ask, typed, caret, dot, arc, agent, client, reply } = parts;
  const gone: number = 1 - ease(t, END - 0.45, END);
  const letters: number = Math.max(0, Math.min(1, (t - 0.25) / (SENT - 0.5)));
  typed.textContent = text.slice(0, Math.round(text.length * letters));
  ask.style.opacity = String(ease(t, 0, 0.25) * gone);
  caret.style.opacity = t < SENT ? '1' : '0';

  const isAnswer: boolean = t >= REPLY;
  const way: number = isAnswer ? 1 - ease(t, REPLY, SHOWN) : ease(t, SENT, THINK);
  const [x, y] = along(way);
  dot.setAttribute('cx', String(x));
  dot.setAttribute('cy', String(y));
  dot.style.opacity = way > 0 && way < 1 ? '1' : '0';
  dot.style.fill = isAnswer ? 'var(--color-ok)' : 'var(--color-claude)';

  arc.setAttribute('stroke-dasharray', `${ease(t, THINK, REPLY)} 1`);
  arc.style.opacity = t > THINK ? String(1 - ease(t, REPLY + 0.1, REPLY + 0.7)) : '0';
  arc.style.stroke = isAnswer ? 'var(--color-ok)' : 'var(--color-claude)';

  const hop = (at: number): number => Math.sin(ease(t, at, at + 0.45) * Math.PI) * 5;
  const { x: aside, y: down, size } = rompAt(poke.count, poke.t);
  const up: number = poke.t < ROMP ? 0 : hop(THINK - 0.05) + hop(REPLY - 0.1);
  agent.style.translate = `${rem(aside)} ${rem(down - up)}`;
  agent.style.scale = String(size);
  const bump: number = poke.count % 2 ? 0 : ease(poke.t, BUMP, BUMP + 0.45);
  client.style.scale = String(1 + Math.sin(bump * Math.PI) * 0.1);
  const shown: number = ease(t, SHOWN - 0.08, SHOWN + 0.4);
  reply.style.opacity = String(shown * gone);
  reply.style.translate = `0 ${rem((1 - shown) * 10)}`;
}

/**
 * Beside the setup: a client asks forge something and the agent answers, one example after the
 * other. Only what the person's role allows. Decoration, so a screen reader gets the questions.
 * Poke the agent and it runs.
 */
export function ClientScene({ access }: { access: TokenAccess[] }) {
  const examples = EXAMPLES.filter(({ needs }) => access.includes(needs));
  const count: number = examples.length;
  const [turn, setTurn] = useState(0);
  const { ask, reply } = examples[turn % count]!;
  const box = useRef<HTMLDivElement>(null);
  // NOTE: outside the question's own clock, so the agent runs on when the next one starts.
  const poke = useRef<Poke>({ count: 0, t: ROMP });
  const pokeIt = () => {
    if (isStill() || poke.current.t < ROMP) return;
    poke.current = { count: poke.current.count + 1, t: 0 };
  };
  useEffect(() => {
    const parts = Object.fromEntries(
      [...box.current!.querySelectorAll<HTMLElement>('[data-part]')].map((el) => [
        el.dataset.part,
        el,
      ]),
    ) as Parts;
    const next = () => setTurn((now) => (now + 1) % count);
    if (isStill()) {
      draw(parts, ask, STILL, poke.current);
      const timer = setTimeout(next, END * 1000);
      return () => clearTimeout(timer);
    }

    let t = 0;
    let last: number | undefined;
    let raf = 0;
    const frame = (now: number) => {
      // NOTE: a tab that was in the background goes on where it stopped.
      const step: number = Math.min(0.05, (now - (last ?? now)) / 1000);
      t += step;
      poke.current.t += step;
      last = now;
      if (t >= END) return next();
      draw(parts, ask, t, poke.current);
      raf = requestAnimationFrame(frame);
    };
    draw(parts, ask, 0, poke.current);
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [ask, count, turn]);

  return (
    <aside aria-label="What you can ask" className="sticky top-5.5 h-[450px] w-[380px]">
      <ul className="sr-only">
        {examples.map((example) => (
          <li key={example.ask}>{example.ask}</li>
        ))}
      </ul>
      <div ref={box} className="absolute inset-0">
        <div className="client-glow" />
        <svg
          aria-hidden="true"
          viewBox="0 0 380 450"
          className="absolute inset-0 size-full overflow-visible"
        >
          <g
            fill="none"
            stroke="var(--color-dim)"
            strokeWidth="1.5"
            strokeDasharray="3.4 4.6"
            strokeLinecap="round"
          >
            <path d={LINE} />
            <path d={RING} />
          </g>
          <path
            data-part="arc"
            d={RING}
            pathLength="1"
            fill="none"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle data-part="dot" r="5" />
        </svg>
        <button
          data-part="agent"
          type="button"
          aria-label="Poke the agent"
          className="absolute top-[326px] left-[168px] z-1 size-[52px] cursor-pointer rounded-full"
          onClick={pokeIt}
        >
          <span className="client-agent" />
        </button>
        <span
          data-part="client"
          aria-hidden="true"
          className="absolute top-11 left-6 grid size-12 place-items-center rounded-[13px] bg-(--tk-card) shadow-[var(--tk-ring),var(--tk-shadow)]"
        >
          <svg viewBox="0 0 16 16" className="size-[22px]">
            <path
              d="M3 4.5 6.5 8 3 11.5M8.5 11.5H13"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <div
          aria-hidden="true"
          className="absolute top-11 left-[88px] grid w-[292px] justify-items-start gap-2.5 text-subtitle"
        >
          <p data-part="ask" className="bg-panel2 min-h-12 rounded-[14px] rounded-tl px-4 py-3">
            <span data-part="typed" />
            <i
              data-part="caret"
              className="bg-claude ml-0.5 inline-block h-3.5 w-[1.5px] align-[-2px]"
            />
          </p>
          <div data-part="reply" className="w-full pt-1 pr-0.5 pl-4">
            {reply}
          </div>
        </div>
      </div>
    </aside>
  );
}
