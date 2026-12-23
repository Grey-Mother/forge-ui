/**
 * The factory round the sign-in, as numbers: one card is planned (top left), built (bottom left),
 * reviewed (bottom right) and shipped (top right), then the next one starts. Drawn by
 * components/SignInScene, moved by lib/signInMotion.
 */

export type Point = readonly [number, number];
type Curve = readonly [Point, Point, Point, Point];
type Four<T> = readonly [T, T, T, T];
/** One of the four stations, or one of the card's four lines. */
export type Quarter = 0 | 1 | 2 | 3;
export const QUARTERS: Four<Quarter> = [0, 1, 2, 3];
/** The stations, in the order the card visits them. */
export const PLAN = 0;
export const BUILD = 1;
export const REVIEW = 2;
export const SHIP = 3;

export function quarter(n: number): Quarter {
  const i: number = Math.floor(n) % 4;

  return i === 1 || i === 2 || i === 3 ? i : 0;
}

export const RAD: number = Math.PI / 180;
export const clamp = (x: number): number => Math.max(0, Math.min(1, x));
/** How far `x` is from `a` to `b`, 0 to 1. */
export const span = (x: number, a: number, b: number): number => clamp((x - a) / (b - a));
export const mix = (a: number, b: number, u: number): number => a + (b - a) * u;
export const easeOut = (x: number): number => 1 - Math.pow(1 - x, 3);
export const ease = (x: number): number =>
  x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
export const cosine = (x: number): number => (1 - Math.cos(x * Math.PI)) / 2;
/** An even pace with soft ends, for the code as it is typed. */
export const flow = (x: number): number => 0.45 * x + 0.55 * cosine(x);
/** Goes a little past 1 and comes back. */
export function spring(u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;

  return 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2);
}

/** Moves toward a target with a soft start and stop, in about `time` seconds: place, then speed. */
export function glide(at: number, speed: number, to: number, time: number, dt: number): Point {
  if (!dt) return [at, speed];
  const w: number = 2 / time;
  const x: number = w * dt;
  const e: number = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const c: number = at - to;
  const t: number = (speed + w * c) * dt;

  return [to + (c + t) * e, (speed - w * t) * e];
}

export const SCENE = { width: 1280, height: 760 } as const;
export const STATIONS: Four<Point> = [
  [205, 205],
  [212, 552],
  [1068, 552],
  [1075, 222],
];
/** Seconds at each station, and the part of them that is work; the rest is the way to the next. */
export const BEAT: number = 4.8;
export const WORK: number = 0.63;
/** Seconds an agent takes to follow its own work. */
export const WORK_PACE: number = 0.13;

/** The card's way: three smooth curves between the stations, then straight up. */
export const ROADS: Four<Curve> = [
  [STATIONS[0], [133, 301], [121, 459.18], STATIONS[1]],
  [STATIONS[1], [394, 737.64], [886, 737.64], STATIONS[2]],
  [STATIONS[2], [1159, 459.18], [1147, 318], STATIONS[3]],
  [STATIONS[3], [1075, 90], [1075, -50], [1075, -190]],
];

export function ride([a, b, c, d]: Curve, u: number): Point {
  const v: number = 1 - u;
  const at = (i: 0 | 1): number =>
    v * v * v * a[i] + 3 * v * v * u * b[i] + 3 * v * u * u * c[i] + u * u * u * d[i];

  return [at(0), at(1)];
}

interface Row {
  w: number;
  y: number;
}
export const ROWS: Four<Row> = [
  { w: 86, y: 24 },
  { w: 68, y: 41 },
  { w: 78, y: 58 },
  { w: 50, y: 75 },
];
export const tickPath = ({ w, y }: Row): string => `M${w + 24} ${y + 3}l2.6 2.8 5-6`;

/** A line of code on the rocket: where it starts, and how long it is. */
export const CODE: Four<{ x: number; y: number; w: number }> = [
  { x: 23, y: 50, w: 18 },
  { x: 23, y: 60, w: 12 },
  { x: 23, y: 70, w: 16 },
  { x: 23, y: 80, w: 9 },
];

// NOTE: the same outline twice, as a card and as a rocket, so one can bend into the other.
const CARD: number[] = [
  32, 4, 90, 4, 94.4, 4, 98, 7.6, 98, 12, 98, 92, 98, 96.4, 94.4, 100, 90, 100, -26, 100, -30.4,
  100, -34, 96.4, -34, 92, -34, 12, -34, 7.6, -30.4, 4, -26, 4,
];
const ROCKET: number[] = [
  32, 4, 32, 4, 44, 14, 50, 30, 50, 50, 50, 84, 50, 92, 46, 97, 40, 97, 24, 97, 18, 97, 14, 92, 14,
  84, 14, 50, 14, 30, 20, 14, 32, 4,
];

/** The outline between card (0) and rocket (1), folded `u` sideways and `v` upward. */
export function hull(u: number, v: number): string {
  const n: string[] = CARD.map((c, i) => mix(c, ROCKET[i] ?? c, i % 2 ? v : u).toFixed(2));
  const p = (i: number): string => `${n[i * 2]} ${n[i * 2 + 1]}`;
  const c = (i: number): string => `C${p(i)} ${p(i + 1)} ${p(i + 2)}`;

  return `M${p(0)}L${p(1)}${c(2)}L${p(5)}${c(6)}L${p(9)}${c(10)}L${p(13)}${c(14)}Z`;
}

interface RocketPlace {
  /** How far it has flown, 0 to 1. */
  flown: number;
  at: Point;
  /** Its tilt, in radians. */
  angle: number;
}

/**
 * The last stop, by how much of its time has passed: the card folds into a rocket (.08 to .36),
 * waits for the button (.5), lifts off (.62) and is gone by .98.
 */
export function rocketAt(x: number): RocketPlace {
  const flown: number = Math.pow(span(x, 0.62, 0.98), 2.2);
  const a: Point = ride(ROADS[3], Math.max(0, flown - 0.01));
  const b: Point = ride(ROADS[3], flown + 0.01);
  const turn: number = spring(span(x, 0.3, 0.43));

  return {
    flown,
    at: ride(ROADS[3], flown),
    angle: Math.atan2(b[0] - a[0], a[1] - b[1]) * turn,
  };
}

interface Key {
  x: number;
  y: number;
  w: number;
  h: number;
}

// NOTE: the builder sits behind the keyboard, so it faces them: the space bar is on their side.
// Rows grow toward us. Each is its top, its height, half its width, and its keys' widths.
const KEY_ROWS: [number, number, number, number[]][] = [
  [18.6, 5, 24.6, [1.5, 1, 4.6, 1, 1.5]],
  [25.7, 5.4, 26.5, [1.9, 1, 1, 1, 1, 1, 1, 1]],
  [33.2, 5.8, 28.6, [1, 1, 1, 1, 1, 1, 1, 1, 1]],
];
const KEY_GAP: number = 1.3;
export const KEYS: Key[] = KEY_ROWS.flatMap(([y, h, half, units]) => {
  const total: number = units.reduce((a, b) => a + b, 0);
  const unit: number = (half * 2 - KEY_GAP * (units.length - 1)) / total;
  let x: number = -half;

  return units.map((n) => {
    const key: Key = { x: +x.toFixed(2), y, w: +(unit * n).toFixed(2), h };
    x += unit * n + KEY_GAP;

    return key;
  });
});

/** Which key goes down on this beat: a hand on each side, in turn. */
export function keyAt(beat: number): number {
  const side: number = beat % 2;
  const row: number = (beat * 5) % 3;
  if (row === 2) return beat % 4 ? 2 : 1 + side * 2;
  if (row === 1) return 6 + side * 3 + ((beat * 3) % 4);

  return 13 + side * 4 + ((beat * 7) % 5);
}

interface Star {
  x: number;
  y: number;
  opacity: number;
  duration: number;
  delay: number;
  path: string;
}

/** Halton's sequence: scattered, but never in clumps, and the same every time. */
function halton(n: number, base: number): number {
  let f: number = 1;
  let v: number = 0;
  for (let i = n; i > 0; i = Math.floor(i / base)) {
    f /= base;
    v += f * (i % base);
  }

  return v;
}

const dot = (r: number): string =>
  `M-${r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 -${2 * r} 0Z`;
const SPARKLE: string = 'M0 -4.6Q.5 -.5 4.6 0Q.5 .5 0 4.6Q-.5 .5 -4.6 0Q-.5 -.5 0 -4.6Z';
const DOTS: Four<{ r: number; opacity: number }> = [
  { r: 1.8, opacity: 0.6 },
  { r: 2.3, opacity: 0.75 },
  { r: 1.6, opacity: 0.55 },
  { r: 2, opacity: 0.7 },
];
/** Where no star goes: the planner, the shipper and the button. */
const BUSY: Point[] = [STATIONS[PLAN], STATIONS[SHIP], [983, 258]];

/** Clear of the sign-in, the theme button, the busy spots and the other stars. In %. */
function isFree(x: number, y: number, stars: Star[]): boolean {
  const near = (px: number, py: number, d: number): boolean =>
    Math.hypot(x * 12.8 - px, y * 7.6 - py) < d;
  const overSignIn: boolean = Math.abs(x - 50) < 13 && y > 11;
  const overButton: boolean = x > 92 && y < 10;
  if (overSignIn || overButton) return false;

  return (
    !BUSY.some(([px, py]) => near(px, py, 105)) &&
    !stars.some((s) => near(s.x * 12.8, s.y * 7.6, 62))
  );
}

/** One star for every ticket shipped, over the top of the page, in %. */
function scatter(): Star[] {
  const stars: Star[] = [];
  for (let n = 1; stars.length < 25 && n < 400; n++) {
    const x: number = 3 + halton(n, 2) * 92;
    const y: number = 4 + halton(n, 3) * (Math.abs(x - 50) > 26 ? 46 : 22);
    if (!isFree(x, y, stars)) continue;

    const i: number = stars.length;
    const big: boolean = i % 5 === 2;
    const { r, opacity } = DOTS[quarter(i)];
    stars.push({
      x: +x.toFixed(1),
      y: +y.toFixed(1),
      opacity: big ? 0.85 : opacity,
      duration: 4 + ((i * 7) % 5),
      delay: -(i * 1.3).toFixed(1),
      path: big ? SPARKLE : dot(r),
    });
  }

  return stars;
}
export const STARS: Star[] = scatter();

/** How far the lids are down as the eyes doze off: they droop, fight back open, and close. */
const LIDS: Point[] = [
  [0, 0],
  [0.24, 0.5],
  [0.36, 0.22],
  [0.62, 0.74],
  [0.74, 0.56],
  [1, 1],
];
export function lids(doze: number): number {
  let [from, low]: Point = [0, 0];
  for (const [to, high] of LIDS) {
    if (doze <= to) return to > from ? mix(low, high, cosine((doze - from) / (to - from))) : high;
    [from, low] = [to, high];
  }

  return 1;
}

/** The reviewer's turn: when each of the card's lines is looked at. The third one has the bug. */
const LOOKS: Four<Point> = [
  [0, 0.12],
  [0.12, 0.24],
  [0.24, 0.66],
  [0.66, 0.78],
];

export interface Review {
  /** Where the glass is on the card, and how much it enlarges. */
  at: Point;
  zoom: number;
  bug: Point;
  scared: boolean;
  /** The swat: the glass's angle, the jolt of the card, and how long ago it hit, 0 to 1. */
  swing: number;
  jolt: number;
  hit: number;
  ticks: Four<number>;
  /** How far the glass is up at the reviewer's face, for a look at us through it. */
  eye: number;
  wink: number;
  pace: number;
}

/** The bug on line three: it strolls, runs, and shakes once the glass goes up. `w` is 0 to 1. */
function bugAt(w: number, t: number): Point {
  const calm: number = 1 - ease(span(w, 0, 0.16));
  const run: number = Math.sin(span(w, 0.3, 0.5) * Math.PI * 3) * 6.5;
  const fear: number = w > 0.5 && w < 0.73 ? Math.sin(t * 60) * 0.5 : 0;

  return [48 + Math.sin(t * 1.3) * 11 * calm + run + fear, ROWS[2].y - 2.4];
}

interface Swat {
  /** How far the glass is up, 0 to 1. */
  up: number;
  swing: number;
  jolt: number;
}

/** Up over the shoulder, held for a beat, slam, a small bounce, a peek underneath. */
function swatAt(w: number, t: number): Swat {
  const up: number = ease(span(w, 0.5, 0.62)) * (1 - Math.pow(span(w, 0.7, 0.73), 2));
  const held: number = w > 0.62 && w < 0.7 ? Math.sin(t * 34) * 1.6 : 0;
  const bounce: number = 8 * Math.sin(span(w, 0.757, 0.8) * Math.PI);
  const peek: number = 34 * Math.sin(span(w, 0.81, 0.9) * Math.PI);
  const jolt: number = Math.sin(span(w, 0.727, 0.78) * Math.PI);

  return { up, swing: 82 * up + held + bounce + peek, jolt };
}

/** How much the reviewer's glass enlarges, when it is not on the bug. */
const GLASS_ZOOM: number = 1.75;
type Glass = Pick<Review, 'at' | 'zoom' | 'pace'>;

/** The glass along a line without a bug: there, and once back and forth. */
function readLine(u: number, from: Point, to: Point): Glass {
  const k: number = ease(span(u, 0, 0.16));
  const scan: number = Math.sin(span(u, 0.05, 0.74) * Math.PI);

  return {
    at: [mix(from[0], to[0], k) - scan * 40, mix(from[1], to[1], k)],
    zoom: GLASS_ZOOM,
    pace: WORK_PACE,
  };
}

/** The glass on the bug: it starts, closes in, swats, and goes on to the line's end. */
function hunt(u: number, from: Point, to: Point, bug: Point, { up, jolt }: Swat): Glass {
  const a: number = ease(span(u, 0, 0.17));
  const b: number = ease(span(u, 0.89, 0.955));
  const start: number = Math.sin(span(u, 0.18, 0.28) * Math.PI);
  const chasing: boolean = u >= 0.25 && u <= 0.9;
  const chase: number = u < 0.5 ? 0.07 : 0.045;

  return {
    at: [
      mix(mix(from[0], bug[0], a), to[0], b) + start * 8 + up * 5 - jolt * 2,
      mix(mix(from[1], bug[1], a), to[1], b) - start * 4 + 2 * span(u, 0.5, 0.7) + jolt * 7,
    ],
    zoom: GLASS_ZOOM + 0.45 * ease(span(u, 0.28, 0.38)) * (1 - ease(span(u, 0.8, 0.9))),
    pace: chasing ? chase : WORK_PACE,
  };
}

/** Two lines, a line with a bug in it, a last line, then a look at us. `g` is 0 to 1. */
export function review(g: number, t: number): Review {
  const i: Quarter = quarter(LOOKS.filter(([start]) => g >= start).length - 1);
  const u: number = span(g, ...LOOKS[i]);
  const end = (line: Quarter): Point => [ROWS[line].w + 28, ROWS[line].y + 3];
  const from: Point = i ? end(quarter(i - 1)) : [120, 27];

  const w: number = span(g, ...LOOKS[2]);
  const bug: Point = bugAt(w, t);
  const swat: Swat = swatAt(w, t);
  const glass: Glass = i === 2 ? hunt(u, from, end(i), bug, swat) : readLine(u, from, end(i));
  const tick = (line: Quarter): number =>
    easeOut(line === 2 ? span(w, 0.955, 0.995) : span(span(g, ...LOOKS[line]), 0.84, 0.99));

  return {
    ...glass,
    bug,
    scared: w > 0.3,
    swing: swat.swing,
    jolt: swat.jolt,
    hit: span(w, 0.73, 0.95),
    ticks: [tick(0), tick(1), tick(2), tick(3)],
    eye: ease(span(g, 0.795, 0.86)),
    wink: Math.sin(span(g, 0.915, 0.943) * Math.PI),
  };
}
