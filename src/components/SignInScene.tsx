import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { setPref, usePref } from '../lib/prefs';
import type { LastPerson } from '../lib/signIn';
import { LAMP_OFF, RING, SignInMotion, type Pose } from '../lib/signInMotion';
import { CODE, KEYS, QUARTERS, ROWS, SCENE, STARS, tickPath } from '../lib/signInScene';
import { Icon } from './ui';

// NOTE: lib/signInMotion finds the parts it moves by their data attributes, and writes to them
// directly. So what it moves has no value here that a render could change back.

const TICK = {
  fill: 'none',
  stroke: 'var(--color-ok)',
  strokeWidth: 2.2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  pathLength: 1,
  strokeDasharray: 1,
  strokeDashoffset: 1,
  opacity: 0,
} as const;
const PUFFS: number[] = Array.from({ length: 16 }, (_, i) => i);
const BOARD: string =
  'M-24.5 16.5H24.5a3 3 0 0 1 2.9 2.2L32.3 38a3.2 3.2 0 0 1 -3.1 4H-29.2a3.2 3.2 0 0 1 -3.1 -4L-27.4 18.7a3 3 0 0 1 2.9 -2.2Z';

function Eyes() {
  return (
    <>
      <span data-eye className="sign-in-eye" />
      <span data-eye className="sign-in-eye" />
    </>
  );
}

function CrewEyes() {
  return (
    <span data-eyes className="absolute inset-0 flex items-center justify-center gap-2 pt-[3px]">
      <span className="sign-in-eye" />
      <span className="sign-in-eye" />
    </span>
  );
}

function Bug() {
  return (
    <g data-bug opacity="0">
      <path data-legs stroke="var(--color-ink)" strokeLinecap="round" fill="none" />
      <ellipse cx="-.6" rx="3.9" ry="3" fill="var(--color-ink)" />
      <circle cx="3.6" cy="-.3" r="2.1" fill="var(--color-ink)" />
      <circle cx="4.2" cy="-.9" r=".85" fill="var(--card)" />
      <path d="M-1 -2.7V2.7" stroke="var(--card)" strokeWidth=".6" opacity=".7" />
      <circle cx="-2.5" cy="-1" r=".6" fill="var(--color-claude)" />
      <circle cx=".9" cy=".9" r=".6" fill="var(--color-claude)" />
      <path
        d="M4 -2.2L5.6 -4.4M5 -1.7L7.2 -3.2"
        stroke="var(--color-ink)"
        strokeWidth=".7"
        strokeLinecap="round"
        fill="none"
      />
    </g>
  );
}

function Pen() {
  return (
    <g transform="translate(-37 37)">
      <g data-pen>
        <path d="M.8 -1.3Q-.4 0 .8 1.3L5 2.2V-2.2Z" fill="#4a4a50" />
        <path
          d="M4 -2.3L10.5 -4.8V4.8L4 2.3Z"
          fill="#232327"
          stroke="var(--tool-edge)"
          strokeWidth=".7"
          strokeLinejoin="round"
        />
        <rect x="10" y="-5.2" width="17" height="10.4" rx="1.2" fill="#ebe7de" />
        <rect x="10" y="1.8" width="17" height="3.4" rx="1.2" fill="#cdc6b8" />
        <path d="M14 -1.8h8.5" stroke="#232327" strokeWidth="1.7" strokeLinecap="round" />
        <path
          d="M25 -5.8H34.5a2 2 0 0 1 2 2V3.8a2 2 0 0 1 -2 2H25Z"
          fill="#232327"
          stroke="var(--tool-edge)"
          strokeWidth=".7"
        />
        <path d="M26 -7.2H33" stroke="#232327" strokeWidth="2" strokeLinecap="round" />
      </g>
    </g>
  );
}

function Keyboard() {
  return (
    <>
      <path d={BOARD} transform="translate(0 2.6)" fill="var(--keyboard-edge)" />
      <path d={BOARD} fill="var(--keyboard)" />
      {KEYS.map(({ x, y, w, h }) => (
        <g key={`${x} ${y}`} data-key>
          <rect x={x} y={y + 1.1} width={w} height={h} rx="1.4" fill="var(--keyboard-edge)" />
          <rect x={x} y={y} width={w} height={h} rx="1.4" fill="var(--key)" />
          <rect
            data-lit
            x={x}
            y={y}
            width={w}
            height={h}
            rx="1.4"
            fill="var(--color-claude)"
            opacity="0"
          />
        </g>
      ))}
    </>
  );
}

function Glass() {
  return (
    <g data-glass>
      <g data-grip>
        <rect x="17.5" y="-2.8" width="5" height="5.6" fill="#8f8778" />
        <rect
          x="21"
          y="-4.7"
          width="13.5"
          height="9.4"
          rx="3.6"
          fill="#232327"
          stroke="var(--tool-edge)"
          strokeWidth=".7"
        />
        <rect x="24" y="-4.7" width="3" height="9.4" fill="var(--color-claude)" />
        <path
          d="M29 -2.4H31.5"
          stroke="#fff"
          strokeWidth="1.2"
          strokeLinecap="round"
          opacity=".3"
        />
      </g>
      <clipPath id="sign-in-lens">
        <circle r="15" />
      </clipPath>
      <circle r="15.5" fill="var(--color-bg)" />
      <g clipPath="url(#sign-in-lens)">
        <g data-zoom>
          <rect
            width="132"
            height="96"
            rx="8"
            fill="var(--card)"
            stroke="var(--faint)"
            strokeWidth=".6"
          />
          {ROWS.map((row) => (
            <g key={row.y}>
              <rect x="16" y={row.y} width={row.w} height="6" rx="3" fill="var(--color-claude)" />
              <path data-seen d={tickPath(row)} {...TICK} />
            </g>
          ))}
          <Bug />
        </g>
        <g data-face opacity="0">
          <circle r="16" fill="var(--color-claude)" />
          <rect data-big-eye x="-6.5" y="-6.5" width="13" height="13" rx="6.5" fill="var(--eye)" />
        </g>
        <path data-glint d="M-5 -20L3 -20L-9 20L-17 20Z" fill="#fff" opacity=".22" />
      </g>
      <circle r="15" fill="var(--glass)" />
      <circle r="17" fill="none" stroke="#ebe7de" strokeWidth="4.2" />
      <circle r="19.2" fill="none" stroke="#b9b09e" strokeWidth=".9" />
      <circle r="14.8" fill="none" stroke="#232327" strokeWidth="1.3" />
      <path
        data-burst
        stroke="var(--claude-text)"
        strokeWidth="2.3"
        strokeLinecap="round"
        fill="none"
        opacity="0"
      />
      <path
        d="M-14 -9.7A17 17 0 0 1 -4.5 -16.4"
        fill="none"
        stroke="#fff"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </g>
  );
}

function Helmet() {
  return (
    <g data-helmet>
      <path d="M-17.5 -6.5C-17.5 -18 -9.5 -25 0 -25S17.5 -18 17.5 -6.5Z" fill="#f3b63f" />
      <path
        d="M-3.6 -25.6h7.2a1.6 1.6 0 0 1 1.6 1.6V-8H-5.2V-24a1.6 1.6 0 0 1 1.6 -1.6Z"
        fill="#f8cb6a"
      />
      <rect x="-22.5" y="-9.5" width="45" height="5" rx="2.5" fill="#dd9a26" />
    </g>
  );
}

/** The planner, the builder, the reviewer and the shipper: a tool each, and where it grows from. */
const CREW: { tool: ReactNode; origin: string }[] = [
  { tool: <Pen />, origin: '6px 32px' },
  { tool: <Keyboard />, origin: '19px 50px' },
  { tool: <Glass />, origin: '1px 23px' },
  { tool: <Helmet />, origin: '19px 12px' },
];

function Rocket() {
  return (
    <svg
      data-rocket
      width="64"
      height="150"
      viewBox="0 0 64 150"
      className="absolute top-0 left-0 -mt-[52px] -ml-8 origin-[32px_52px] overflow-visible opacity-0"
    >
      <g data-flame className="origin-[32px_98px]">
        <path d="M21 97C19 112 27 122 32 138C37 122 45 112 43 97Z" fill="var(--color-claude)" />
        <path d="M26 97C25 106 29 112 32 121C35 112 39 106 38 97Z" fill="#fbd9c4" />
      </g>
      <g data-fin className="origin-[16px_78px]">
        <path d="M15 62C6 68 4 80 5 94L17 86Z" fill="var(--claude-text)" />
      </g>
      <g data-fin className="origin-[48px_78px]">
        <path d="M49 62C58 68 60 80 59 94L47 86Z" fill="var(--claude-text)" />
      </g>
      <path
        data-hull
        fill="var(--card)"
        stroke="var(--faint)"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      {CODE.map(({ y }) => (
        <path key={y} data-code stroke="var(--color-claude)" strokeLinecap="round" fill="none" />
      ))}
      {QUARTERS.map((i) => (
        <path
          key={i}
          data-check
          d="M0 0l2.6 2.8 5-6"
          fill="none"
          stroke="var(--color-ok)"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

function Card() {
  return (
    <div
      data-card
      className="absolute top-0 left-0 -mt-12 -ml-[66px] h-24 w-[132px] rounded-lg bg-(--card) opacity-0 shadow-[0_0_0_1px_var(--color-line),0_14px_28px_-18px_rgb(0_0_0/0.35)]"
    >
      {ROWS.map(({ y, w }) => (
        <span key={y} className="absolute left-4 h-1.5" style={{ top: y, width: w }}>
          <span data-ink className="absolute top-0 left-0 h-1.5 w-0 rounded-[3px] bg-(--mark)" />
          <span data-fill className="bg-claude absolute top-0 left-0 h-1.5 w-0 rounded-[3px]" />
        </span>
      ))}
      <svg width="132" height="96" viewBox="0 0 132 96" className="absolute inset-0">
        {ROWS.map((row) => (
          <path key={row.y} data-tick d={tickPath(row)} {...TICK} />
        ))}
        <Bug />
      </svg>
    </div>
  );
}

function LaunchButton() {
  return (
    <svg
      data-box
      width="56"
      height="34"
      viewBox="-28 0 56 34"
      className="absolute top-0 -left-7 origin-[28px_34px] overflow-visible opacity-0"
    >
      <g data-knob>
        <path d="M-13 12V9.5C-13 3.5 -7 0 0 0S13 3.5 13 9.5V12Z" fill="#e5484d" />
        <path
          d="M-7.5 5.5C-5.5 3.6 -3 2.7 -.5 2.6"
          fill="none"
          stroke="#fff"
          strokeWidth="1.8"
          strokeLinecap="round"
          opacity=".65"
        />
      </g>
      <rect x="-17" y="9" width="34" height="5" rx="2" fill="#4a4a50" />
      <rect x="-24" y="13" width="48" height="20" rx="4.5" fill="#2b2b30" stroke="var(--faint)" />
      <path d="M-18 28l5 -9h5l-5 9ZM-8 28l5 -9h5l-5 9ZM2 28l5 -9h5l-5 9Z" fill="#f3b63f" />
      <circle data-lamp cx="17.5" cy="23.5" r="2.2" fill={LAMP_OFF} />
    </svg>
  );
}

function Factory() {
  return (
    <div className="sign-in-pull pointer-events-none absolute inset-0">
      <div
        data-scene
        className="absolute top-1/2 left-1/2 -mt-[380px] -ml-[640px] h-[760px] w-[1280px]"
      >
        <svg
          viewBox={`0 0 ${SCENE.width} ${SCENE.height}`}
          className="absolute inset-0 overflow-visible"
        >
          {PUFFS.map((i) => (
            <circle key={i} data-puff r="0" fill="var(--faint)" opacity="0" />
          ))}
        </svg>
        <Rocket />
        <Card />
        <LaunchButton />
        {CREW.map(({ tool, origin }, i) => (
          <span
            key={origin}
            data-crew
            className="sign-in-crew absolute top-0 left-0 -mt-[19px] -ml-[19px] size-[38px]"
          >
            <span
              className="sign-in-skin absolute inset-0"
              style={{ animationDelay: `${-i * 0.7}s` }}
            />
            <CrewEyes />
            <svg
              data-kit
              width="38"
              height="38"
              viewBox="-19 -19 38 38"
              className="absolute inset-0 overflow-visible opacity-0"
              style={{ transformOrigin: origin }}
            >
              {tool}
            </svg>
          </span>
        ))}
      </div>
    </div>
  );
}

function Sky() {
  return (
    <div data-sky className="pointer-events-none absolute inset-0">
      {STARS.map(({ x, y, opacity, duration, delay, path }) => {
        const style: CSSProperties & Record<`--${string}`, string | number> = {
          left: `${x}%`,
          top: `${y}%`,
          '--o': opacity,
          '--d': `${duration}s`,
          '--w': `${delay}s`,
        };
        return (
          <svg
            key={path + x}
            data-star
            viewBox="-6 -6 12 12"
            className="sign-in-star"
            style={style}
          >
            <path d={path} fill="currentColor" />
          </svg>
        );
      })}
    </div>
  );
}

/** The big agent, asleep on its ring, round the initials of who was here last. */
function Guide({ person }: { person?: LastPerson }) {
  return (
    <div aria-hidden="true" className="relative h-[200px] w-[220px] shrink-0">
      {person && (
        <span
          className="absolute grid place-items-center rounded-full font-mono text-[52px] leading-none font-semibold"
          style={{
            left: RING.x - RING.r,
            top: RING.y - RING.r,
            width: RING.r * 2,
            height: RING.r * 2,
            color: person.color,
            background: `color-mix(in srgb, ${person.color} 18%, transparent)`,
          }}
        >
          {person.initials}
        </span>
      )}
      <svg viewBox="0 0 220 200" className="absolute inset-0 overflow-visible">
        <circle
          cx={RING.x}
          cy={RING.y}
          r={RING.r}
          fill="none"
          strokeLinecap="round"
          stroke="var(--ring)"
          strokeWidth="2"
          strokeDasharray="5 6"
        />
      </svg>
      <span data-snore className="sign-in-snore">
        <b data-z>z</b>
        <b data-z>z</b>
        <b data-z>z</b>
      </span>
      <span
        data-guide
        className="absolute top-0 left-0 -mt-[26px] -ml-[26px] size-[52px] translate-none [transform:translate(110px,40px)]"
      >
        <span className="sign-in-skin absolute inset-0" />
        <span
          data-gaze
          className="absolute inset-0 flex items-center justify-center gap-[12.5px] pt-[5px]"
        >
          <Eyes />
        </span>
      </span>
    </div>
  );
}

function ThemeButton() {
  const dark: boolean = usePref('theme') === 'dark';
  const name: string = dark ? 'Light theme' : 'Dark theme';
  return (
    <button
      type="button"
      title={name}
      aria-label={name}
      onClick={() => setPref('theme', dark ? 'light' : 'dark')}
      className="text-muted hover:bg-panel2 hover:text-ink absolute top-5 right-5 z-10 grid size-[38px] place-items-center rounded-lg transition-colors duration-150"
    >
      <Icon name={dark ? 'sun' : 'moon'} size={16} strokeWidth={1.4} />
    </button>
  );
}

/** The page round the sign-in: agents that plan, build, review and ship a card, again and again. */
export function SignInScene({
  pose,
  person,
  children,
}: {
  pose: Pose;
  person?: LastPerson;
  children: ReactNode;
}) {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!root.current) return;
    const motion = new SignInMotion(root.current);
    motion.start();
    return () => motion.stop();
  }, []);

  return (
    <main
      ref={root}
      data-pose={pose}
      className="sign-in relative h-dvh min-h-[560px] w-full overflow-hidden text-center text-subtitle"
    >
      <ThemeButton />
      <div aria-hidden="true">
        <div data-dots className="sign-in-dots pointer-events-none absolute -inset-[30px]" />
        <Sky />
        <Factory />
      </div>
      <div className="sign-in-enter absolute inset-0 flex flex-col items-center justify-center px-6 pb-6">
        <Guide person={person} />
        <div
          aria-live="polite"
          className="flex min-h-[224px] w-full max-w-[420px] flex-col items-center pt-7"
        >
          {children}
        </div>
      </div>
    </main>
  );
}
