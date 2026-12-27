import { isStill } from './media';

/** Draws one moment, in ms since the poke. */
type Draw = (t: number) => void;

/** What the show plays on. Its sizes are the drawing's own: `sky` is zoomed to the card's. */
interface Stage {
  sky: HTMLElement;
  /** The agent on the card, away while his double runs. */
  live: HTMLElement;
  /** What the card says he does, away as well. */
  word: HTMLElement;
  /** The middle of the agent on the card. */
  x: number;
  y: number;
  /** The card's width. */
  w: number;
  /** How much bigger the card is than the drawing. */
  zoom: number;
}

/** The width the agent is drawn at here; on the card it is as much bigger as the whole UI. */
const AGENT_PX: number = 14;

// NOTE: in ms: they run out from GO for OUT, back in from IN for BACK, and go home at HOME.
const GO: number = 1000;
const OUT: number = 1700;
const IN: number = 2850;
const BACK: number = 1500;
const HOME: number = 4650;
const END: number = 5600;
/** The agent's little hop as he is poked, while he holds his breath. */
const HOP_MS: number = 260;
/** When he draws his arm, and how long that and putting it away take. */
const DRAW_AT: number = 250;
const DRAW_MS: number = 400;
const SHEATHE_MS: number = 320;
/** When the others pop up, how far apart, and how long each takes. */
const CREW_AT: number = 230;
const CREW_EVERY: number = 70;
const CREW_MS: number = 320;
/** Home again he bounces once, then breathes on. */
const BOUNCE_AT: number = HOME + 250;
const BREATHE_AT: number = HOME + 500;
const SETTLE_MS: number = 450;

interface Runner {
  /** How far in front of the agent he lines up. */
  ahead: number;
  size: number;
  /** How late he starts to run. */
  lag: number;
}

// NOTE: the agent, then the front runner last; one tight file, with barely a gap between bodies.
const CREW: Runner[] = [
  { ahead: 0, size: AGENT_PX, lag: 50 },
  { ahead: 25, size: 12, lag: 40 },
  { ahead: 43, size: 12, lag: 30 },
  { ahead: 61, size: 12, lag: 20 },
  { ahead: 79, size: 12, lag: 10 },
  { ahead: 97, size: 12, lag: 0 },
];

const isAgent = (i: number): boolean => i === 0;

/** How much of `d` ms from `a` on has passed at `t`, 0 to 1. */
const at = (t: number, a: number, d: number): number => Math.max(0, Math.min(1, (t - a) / d));
const soft = (u: number): number => u * u * (3 - 2 * u);
const pop = (u: number): number => 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2);

/** How far someone has run from his place in the line at time t. */
function dash({ x, w }: Stage, t: number, lag: number): number {
  const isLeaving: boolean = t < GO + lag + OUT;

  return isLeaving
    ? (w - x + 60) * Math.pow(at(t, GO + lag, OUT), 1.35)
    : -(x + 160) * Math.pow(1 - at(t, IN + lag, BACK), 1.6);
}

/** How far above the crew the smoke's layer starts; it ends under the line, behind them. */
const HAZE_ABOVE: number = 18;

function hazeOf({ y }: Stage): HTMLElement {
  const haze: HTMLElement = document.createElement('span');
  Object.assign(haze.style, {
    position: 'absolute',
    left: '0',
    right: '0',
    top: `${y - HAZE_ABOVE}px`,
    bottom: '0',
    overflow: 'hidden',
    zIndex: '0',
  });

  return haze;
}

/** One puff of smoke: when it was born, how long it lasts, and how it looks on its way. */
interface Puff {
  born: number;
  life: number;
  thick: number;
  up: number;
  drift: number;
}

/** The part of its life in which a puff thickens; it thins out over the rest. */
const PUFF_IN: number = 0.18;

function drawPuff(puff: HTMLElement, { born, life, thick, up, drift }: Puff, now: number): void {
  const r: number = (now - born) / life;
  const isOn: boolean = r > 0 && r < 1;
  puff.style.display = isOn ? 'block' : 'none';
  if (!isOn) return;
  const u: number = 1 - (1 - r) * (1 - r);
  const a: number = Math.min(1, u / PUFF_IN);
  const z: number = Math.max(0, (u - PUFF_IN) / (1 - PUFF_IN));
  const x: string = (-drift * (0.25 * a + 0.75 * z)).toFixed(2);
  const y: string = (-up * (0.3 * a + 0.7 * z)).toFixed(2);
  const scale: string = (0.35 + 0.5 * a + 0.95 * z).toFixed(3);
  puff.style.opacity = (thick * a * (1 - z)).toFixed(3);
  puff.style.transform = `translate(${x}px,${y}px) scale(${scale})`;
}

/** Who kicks up the smoke, in turn: the agent, last in the file, makes the most of it. */
const SMOKERS: number[] = [0, 1, 4];
const SMOKE_FROM: number = 600;
const SMOKE_EVERY: number = 30;
/** How long a puff lasts, give or take its wobble. */
const PUFF_MS: number = 1150;
const SMOKE_END: number = IN + BACK - 150;

/** The nth puff, hung where its runner passes at `born`; none while he stands or is off the card. */
function puffOf(stage: Stage, haze: HTMLElement, n: number, born: number): Draw | undefined {
  const smoker: number = SMOKERS[n % SMOKERS.length] ?? 0;
  const { ahead, lag }: Runner = CREW[smoker] ?? { ahead: 0, size: 0, lag: 0 };
  if (born < GO + lag + 60) return undefined;
  const isDust: boolean = isAgent(smoker);
  const wobble: number = Math.sin(n * 12.9);
  const x: number = stage.x + ahead + dash(stage, born, lag) + (isDust ? -6 : -3);
  const size: number = (isDust ? 19 : 15) + wobble * 2.5;
  if (x < -12 || x > stage.w + 12) return undefined;
  const puff: HTMLElement = document.createElement('span');
  Object.assign(puff.style, {
    position: 'absolute',
    left: `${x - size / 2}px`,
    top: `${HAZE_ABOVE + 7 + wobble * 0.5 - size * 0.28}px`,
    width: `${size}px`,
    height: `${size * 0.56}px`,
    borderRadius: '50%',
    background: 'radial-gradient(closest-side,var(--color-muted),transparent)',
    opacity: '0',
    display: 'none',
  });

  haze.append(puff);
  const look: Pick<Puff, 'up' | 'thick'> = isDust ? { up: 3, thick: 0.5 } : { up: 2, thick: 0.6 };
  const smoke: Puff = { ...look, born, life: PUFF_MS + wobble * 100, drift: 9 + wobble * 4 };

  return (now) => drawPuff(puff, smoke, now);
}

/** Smoke hangs where they passed and thins out: flat puffs kicked up at their feet. */
function smokeOf(stage: Stage): Draw[] {
  const haze: HTMLElement = hazeOf(stage);
  stage.sky.append(haze);
  const count: number = Math.ceil((SMOKE_END - SMOKE_FROM) / SMOKE_EVERY);
  const puffs: (Draw | undefined)[] = Array.from({ length: count }, (_, n) =>
    puffOf(stage, haze, n, SMOKE_FROM + n * SMOKE_EVERY),
  );

  return puffs.filter((puff) => puff !== undefined);
}

// NOTE: the gear fits a body of radius 5 in the middle of a 24 box, facing right.
const INK: string = 'var(--color-ink)';
const GLOW: string = 'var(--tk-card)';
const line = (d: string, color: string, width: number): string =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"></path>`;

const solid = (d: string): string =>
  `<path d="${d}" fill="${INK}" stroke="${INK}" stroke-width=".7" stroke-linejoin="round"></path>`;

const cut = (d: string, width: number = 1): string => line(d, GLOW, width);
const pole = (d: string): string => line(d, INK, 1.6);

const BANNER: string = [
  '<g transform="translate(0 1.500)">',
  pole('M20 20.500 20 -.6M15 .9 25 .9'),
  '<g data-flag="" style="transform-box:fill-box;transform-origin:50% 0">',
  solid(
    'M15.600 1H24.400L24 5 25 8.200 24.600 13.200 22.400 11.200 20 13.600 17.800 11.300 15.300 13.400 15.800 8Z',
  ),
  '<path d="M20.300 2.700C21.500 4.600 22.900 5.500 22.900 7.300A2.800 2.800 0 0 1 17.300 7.300C17.300 5.700 19.500 4.900 20.300 2.700Z" fill="var(--color-claude)"></path>',
  '</g></g>',
].join('');

const TORCH: string = [
  pole('M18.600 18.500 18.600 7'),
  solid('M16.300 5.200H20.900L19.900 8H17.300Z'),
  '<g data-fire="" style="transform-box:fill-box;transform-origin:50% 100%">',
  `<path d="M18.600 -1.200C20 1 21.400 2 21.400 3.500A2.800 2.300 0 0 1 15.800 3.500C15.800 2.200 17.600 1.200 18.600 -1.200Z" fill="var(--color-human)" stroke="${INK}" stroke-width=".9" stroke-linejoin="round"></path>`,
  '</g>',
].join('');

const SPEAR: string = [
  pole('M18.600 20 18.600 6'),
  solid('M18.600 -1.400C21.600 1.600 21.600 4 18.600 7.200 15.600 4 15.600 1.600 18.600 -1.400Z'),
  cut('M18.600 1.600V4.600'),
].join('');

const HAMMER: string = [
  pole('M18.600 19.500 18.600 5'),
  solid('M14.400 0 23.200 .8 22.800 6.600 14 5.800Z'),
  cut('M16.400 1.700 16.100 4.500M21.200 2.100 20.900 4.900'),
].join('');

const AXE: string = [
  pole('M18.600 20 18.600 -.6'),
  solid(
    'M18.900 1.200C21.200 1.400 22.800 .4 24 -1 25.200 2.600 24.800 6.400 23 9 21.800 7.400 20.600 6.800 18.900 6.900Z',
  ),
  solid('M18.400 2.400 14.800 4 18.400 5.700Z'),
  cut('M22 2.900C22.500 4 22.400 5.200 21.900 6.200'),
].join('');

const SHIELD: string = [
  solid('M20.300 9.500C20.300 5.600 21.400 2.400 23.800 -.2 25.200 3.200 24.600 6.800 22.800 10Z'),
  `<path d="M19.400 6.200 24.200 8.200C24.400 13.200 23 17.200 19.400 19.600 15.800 17.200 14.400 13.200 14.600 8.200Z" fill="${INK}" stroke="${GLOW}" stroke-width=".9" stroke-linejoin="round"></path>`,
  cut('M17 10.600 19.400 12.800 21.800 10.600M17.400 14 19.400 15.900 21.400 14', 1.2),
].join('');

/** What each of the crew carries, in their order. */
const GEAR: string[] = [BANNER, AXE, TORCH, HAMMER, SPEAR, SHIELD];

/** The nth runner's body, with what he carries. */
function bodyOf({ x, y }: Stage, size: number, i: number): HTMLElement {
  const body: HTMLElement = document.createElement('span');
  body.className = 'tk-blob';
  Object.assign(body.style, {
    position: 'absolute',
    left: `${x - size / 2}px`,
    top: `${y - size / 2}px`,
    width: `${size}px`,
    height: `${size}px`,
    animation: 'orbit-morph 2.8s ease-in-out infinite',
    zIndex: String(CREW.length - i),
  });

  const box: number = size * 2.4;
  const corner: number = (size - box) / 2;
  body.innerHTML = `<svg viewBox="0 0 24 24" width="${box}" height="${box}" style="position:absolute;left:${corner}px;top:${corner}px;overflow:visible"><g data-arm="" style="transform-origin:12px 12px">${GEAR[i]}</g></svg>`;

  return body;
}

/** The agent's double takes over mid-breath, in the very shape he has right now. */
function takeShape(body: HTMLElement, live: HTMLElement): void {
  const was: Animation[] = live.getAnimations();
  body.getAnimations().forEach((animation, n) => {
    animation.currentTime = was[n]?.currentTime ?? animation.currentTime;
  });
}

/** How big what he carries is: the agent draws his own once the crew is called. */
function armScale(t: number, i: number): number {
  if (!isAgent(i)) return 1;

  return Math.max(0, pop(at(t, DRAW_AT, DRAW_MS))) * (1 - soft(at(t, HOME, SHEATHE_MS)));
}

/** Everyone sways theirs a little while running, and a flag and a fire move on their own. */
function waveOf(body: HTMLElement, i: number): Draw {
  const held: SVGElement | null = body.querySelector<SVGElement>('[data-arm]');
  const cloth: SVGElement | null = body.querySelector<SVGElement>('[data-flag]');
  const fire: SVGElement | null = body.querySelector<SVGElement>('[data-fire]');

  return (t) => {
    const sway: number = soft(at(t, GO - 100, 300)) * (1 - soft(at(t, IN + BACK - 200, 300)));
    const turn: string = (Math.sin(t / 95 + i * 0.8) * 5 * sway).toFixed(2);
    held?.style.setProperty('transform', `rotate(${turn}deg) scale(${armScale(t, i).toFixed(3)})`);
    const skew: string = (Math.sin(t / 150) * (3 + 6 * sway) + 5 * sway).toFixed(2);
    cloth?.style.setProperty('transform', `skewX(${skew}deg)`);
    const lick: number = Math.sin(t / 110 + i);
    const size: string = `${(0.96 - lick * 0.08).toFixed(3)},${(1 + lick * 0.1).toFixed(3)}`;
    const lean: string = (Math.sin(t / 150 + i) * 7).toFixed(2);
    fire?.style.setProperty('transform', `scale(${size}) skewX(${lean}deg)`);
  };
}

/** How high his step takes him, on the way out and on the way back. */
function stepOf(t: number, i: number, lag: number): number {
  const run: number = at(t, GO + lag, OUT);
  const back: number = at(t, IN + lag, BACK);
  const isLeaving: boolean = run < 1;
  const steps: number = isLeaving ? run * 7 : back * 6;
  const left: number = isLeaving ? run : 1 - back;

  return Math.pow(Math.sin(steps * Math.PI + i * 0.9), 2) * 2.5 * Math.min(1, left * 6);
}

const breathOf = (live: HTMLElement): number =>
  new DOMMatrix(getComputedStyle(live).transform).a || 1;

/** The agent holds his breath, and takes it back at the end, so the real one returns at this size. */
function agentScale(t: number, live: HTMLElement): number {
  const breath: number =
    (breathOf(live) - 1) * (1 - soft(at(t, 0, HOP_MS)) + soft(at(t, BREATHE_AT, SETTLE_MS)));

  return 1 + breath + Math.sin(at(t, BOUNCE_AT, SETTLE_MS) * Math.PI) * 0.12;
}

/** The others pop up in their own places, one after the other, once the words are gone. */
const crewScale = (t: number, i: number, home: number): number =>
  Math.max(0, Math.max(0, pop(at(t, CREW_AT + i * CREW_EVERY, CREW_MS))) * (1 - home));

function runnerOf(stage: Stage, { ahead, size, lag }: Runner, i: number): Draw {
  const body: HTMLElement = bodyOf(stage, size, i);
  stage.sky.append(body);
  if (isAgent(i)) takeShape(body, stage.live);
  const wave: Draw = waveOf(body, i);

  return (t) => {
    const home: number = isAgent(i) ? 0 : soft(at(t, HOME, 400));
    const hop: number = isAgent(i) ? Math.sin(at(t, 0, HOP_MS) * Math.PI) * 7 : 0;
    const x: string = (ahead * (1 - home) + dash(stage, t, lag)).toFixed(2);
    const y: string = (-stepOf(t, i, lag) - hop).toFixed(2);
    const scale: number = isAgent(i) ? agentScale(t, stage.live) : crewScale(t, i, home);
    wave(t);
    body.style.transform = `translate(${x}px,${y}px) scale(${scale.toFixed(3)})`;
  };
}

/** The parts of the card the show needs, or nothing when it is no card with an agent at work. */
function stageOf(agent: HTMLElement): Stage | undefined {
  const card: HTMLElement | null = agent.closest<HTMLElement>('[data-card]');
  const sky: HTMLElement | null | undefined = card?.querySelector<HTMLElement>('[data-swarm]');
  const [live, word] = [agent.firstElementChild, agent.nextElementSibling];
  if (!card || !sky || !(live instanceof HTMLElement) || !(word instanceof HTMLElement))
    return undefined;

  const [from, home] = [card.getBoundingClientRect(), agent.getBoundingClientRect()];
  const zoom: number = home.width / AGENT_PX || 1;
  const x: number = (home.left - from.left) / zoom + AGENT_PX / 2;
  const y: number = (home.top - from.top) / zoom + AGENT_PX / 2;

  return { sky, live, word, x, y, w: from.width / zoom, zoom };
}

/**
 * Plays the show and tidies up after it. One clock draws everything in the same frame: separate
 * animations, one per puff, body and weapon, start and end a frame apart, which flickers.
 */
function play({ sky, live, word }: Stage, draws: Draw[]): void {
  let from: number = 0;
  const draw: Draw = (t) => {
    draws.forEach((drawOne) => drawOne(t));
    word.style.opacity = (1 - at(t, 0, 200) + at(t, END - 560, 560)).toFixed(3);
  };
  const tick = (now: number): void => {
    from ||= now;
    const t: number = now - from;
    if (t >= END || !sky.isConnected) {
      sky.textContent = '';
      live.style.opacity = '';
      word.style.opacity = '';
      return;
    }

    draw(t);
    requestAnimationFrame(tick);
  };

  live.style.opacity = '0';
  draw(0);
  requestAnimationFrame(tick);
}

/**
 * Poke a working agent and it calls an armed crew: they charge out of the card on the right and come
 * back in on the left. False when nothing may move.
 */
export function swarm(agent: HTMLElement): boolean {
  const stage: Stage | undefined = stageOf(agent);
  if (!stage || typeof agent.animate !== 'function' || isStill()) return false;
  if (stage.sky.firstChild) return true;
  stage.sky.style.zoom = String(stage.zoom);
  const smoke: Draw[] = smokeOf(stage);
  const crew: Draw[] = CREW.map((runner, i) => runnerOf(stage, runner, i));
  play(stage, [...crew, ...smoke]);

  return true;
}
