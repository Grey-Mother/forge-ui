import { COLUMNS } from './board';

/**
 * Home's picture of the forge: one stream through the board's columns. It is as wide at a column
 * as it has tickets, and squeezed at the gate after a column where tickets wait for a person.
 */
export interface Stream {
  /** Tickets in each column. */
  counts: number[];
  /** Tickets that wait at the gate after each column but the last. */
  stuck: number[];
  /** Half the stream's height at each column. */
  half: number[];
  /** The most a column may be, half its height. */
  top: number;
  middle: number;
  height: number;
  roomy: boolean;
}

interface Swell {
  x: number;
  by: number;
}

const LAST: number = COLUMNS.length - 1;
/** This many waiting at one gate turns the stream hot in front of it. */
const JAMMED: number = 5;
const BEAT_S: number = 5.2;

const clamp = (n: number): number => Math.max(0, Math.min(1, n));
const easeOut = (n: number): number => 1 - Math.pow(1 - clamp(n), 3);
const bell = (d: number, width: number): number => Math.exp(-(d * d) / (width * width));

export function streamOf(counts: number[], stuck: number[], roomy: boolean): Stream {
  const half: number[] = counts.map((n) => (roomy ? 12 : 13) + Math.sqrt(n) * (roomy ? 11 : 5));
  const top: number = Math.max(...half);
  const middle: number = Math.round(Math.max(top * 1.42, roomy ? 48 : 34) + 6);
  const height: number = Math.round(middle + top * 1.42 + 12);

  return { counts, stuck, half, top, middle, height, roomy };
}

/** Half the stream's height at `x`, on a stream `width` wide. */
export function halfAt(stream: Stream, width: number, x: number, swells: Swell[] = []): number {
  const step: number = width / COLUMNS.length;
  const place: number = Math.max(0, Math.min(LAST, x / step - 0.5));
  const from: number = Math.min(LAST - 1, Math.floor(place));
  const f: number = place - from;
  const { half, stuck, top } = stream;
  let h: number = half[from]! + (half[from + 1]! - half[from]!) * f * f * (3 - 2 * f);
  stuck.forEach((waiting, i) => {
    const d: number = x - step * (i + 1);
    const squeeze: number = waiting ? Math.min(0.9, 0.78 + waiting * 0.05) : 0.3;
    h *= 1 - squeeze * bell(d, step * (waiting ? 0.17 : 0.26));
    // NOTE: pressure builds up in front of a gate where tickets wait.
    if (waiting) h *= 1 + Math.min(0.5, 0.16 + waiting * 0.05) * bell(d + step * 0.33, step * 0.16);
  });
  for (const { x: at, by } of swells) h *= 1 + by * bell(x - at, step * 0.3);
  if (h > top) h = top + (1 - Math.exp((top - h) / 9)) * 6;

  return h * (0.35 + 0.65 * clamp(x / (step * 0.4)));
}

const LIGHT = {
  idle: '120,120,132',
  work: '217,119,87',
  done: '58,146,68',
  hot: '232,89,12',
  text: '#c2460a',
  bg: '#fff',
};
const DARK = {
  idle: '150,150,160',
  work: '224,133,102',
  done: '109,191,115',
  hot: '242,139,69',
  text: '#f5a268',
  bg: '#141416',
};

/** Three flat sheets of the stream, each rippling at its own pace: size, ripple, speed, sway, ink. */
const SHEETS = [
  [1.12, 0.021, 0.8, 0.09, 0.1],
  [0.84, 0.027, -1.1, 0.11, 0.13],
  [0.54, 0.034, 1.5, 0.13, 0.18],
] as const;

type Paint = CanvasRenderingContext2D;

/** The gate's dot, with how many wait there once it is more than one. */
function drawGate(
  ctx: Paint,
  stream: Stream,
  waiting: number,
  x: number,
  show: number,
  c: typeof LIGHT,
) {
  const { roomy } = stream;
  const y: number = stream.middle;
  const many: boolean = waiting > 1;
  const label: string = waiting > 99 ? '99+' : String(waiting);
  const size: number = many ? (roomy ? 12 : 9.5) : roomy ? 6 : 4.5;
  const half: number = many ? (label.length - 1) * 4.5 * show : 0;
  ctx.beginPath();
  ctx.arc(x - half, y, size * show, Math.PI / 2, Math.PI * 1.5);
  ctx.arc(x + half, y, size * show, -Math.PI / 2, Math.PI / 2);
  ctx.closePath();
  ctx.fillStyle = c.bg;
  ctx.fill();
  ctx.strokeStyle = `rgb(${c.hot})`;
  ctx.lineWidth = 2;
  ctx.stroke();
  if (!many) return;
  ctx.globalAlpha = show;
  ctx.fillStyle = c.text;
  ctx.font = `600 ${roomy ? 13 : 11}px "Geist Variable", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + 0.5);
  ctx.globalAlpha = 1;
}

/** Draws the stream `t` seconds after it appeared. `still`: as it ends up, with nothing moving. */
export function drawStream(
  canvas: HTMLCanvasElement,
  stream: Stream,
  t: number,
  { dark, still }: { dark: boolean; still: boolean },
): void {
  const ctx: Paint | null = canvas.getContext('2d');
  const width: number = canvas.clientWidth;
  if (!ctx || !width) return;
  const ratio: number = Math.min(2, window.devicePixelRatio || 1);
  const { height, middle, stuck } = stream;
  const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const c = dark ? DARK : LIGHT;
  const step: number = width / COLUMNS.length;
  const swells: Swell[] = still
    ? []
    : [0, 0.5].map((k) => ({ x: ((t / BEAT_S + k) % 1) * (width + step) - step / 2, by: 0.16 }));
  const points: number = Math.max(40, Math.round(width / 7));
  const edge: [number, number][] = Array.from({ length: points + 1 }, (_, i) => {
    const x: number = (i / points) * width;
    const poured: number = easeOut(easeOut(t / 1.5) * 2.2 - (x / width) * 1.2);
    const ends: number = easeOut(x / (step * 0.42)) * easeOut((width - x) / (step * 0.42));
    return [x, halfAt(stream, width, x, swells) * poured * ends];
  });

  for (const [size, ripple, speed, sway, light] of SHEETS) {
    const ink: number = dark ? light * 1.25 : light;
    const at = ([x, half]: [number, number], side: 1 | -1): number =>
      middle -
      side *
        half *
        size *
        (1 +
          Math.sin(x * ripple - t * speed + side * 1.7) * sway +
          Math.sin(x * ripple * 0.53 + t * speed * 0.7 + side * 2.2) * sway * 0.7);
    ctx.beginPath();
    edge.forEach((p) => ctx.lineTo(p[0], at(p, 1)));
    edge.toReversed().forEach((p) => ctx.lineTo(p[0], at(p, -1)));
    ctx.closePath();
    const hue = ctx.createLinearGradient(0, 0, width, 0);
    const stops: [number, string][] = [
      [0.2, c.idle],
      [0.31, c.work],
      [0.76, c.work],
      [0.85, c.done],
    ];
    stops.forEach(([place, rgb]) => hue.addColorStop(place, `rgba(${rgb},${ink})`));
    ctx.fillStyle = hue;
    ctx.fill();
    stuck.forEach((waiting, i) => {
      if (waiting < JAMMED) return;
      const end: number = step * (i + 1);
      const heat = ctx.createLinearGradient(end - step, 0, end + step * 0.08, 0);
      const glow: [number, number][] = [
        [0, 0],
        [0.5, 0.3],
        [0.84, 1.4],
        [1, 0],
      ];
      glow.forEach(([place, by]) => heat.addColorStop(place, `rgba(${c.hot},${ink * by})`));
      ctx.fillStyle = heat;
      ctx.fill();
    });
  }
  stuck.forEach((waiting, i) => {
    const show: number = easeOut((t - 1 - i * 0.2) / 0.6);
    if (waiting && show) drawGate(ctx, stream, waiting, step * (i + 1), show, c);
  });
}
