// What the screens on the desks and the walls show, drawn on canvases.
import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { ARTIFACT_LABEL } from '../lib/artifacts';
import { ago } from '../lib/format';
import type { Paper } from './desk';
import type { Place } from './floor';
import { boxOf, type Box, type Sheet } from './library';

const SANS = "'Geist Variable', system-ui, sans-serif";
const MONO = "'Geist Mono Variable', ui-monospace, monospace";
// A screen is dark by day and by night, so its colours do not follow the theme.
const DARK = '#15161a';
const INK = '#f4f2ec';
const DIM = '#8f9099';
const BRASS = '#d8b978';
const ENGRAVED = '#3a2c17';
const NO_TIMES = 'Known once a ticket ships';
export const TONES = {
  work: '#e58a69',
  wait: '#ff9147',
  stuck: '#ff6b6e',
  done: '#7ccb83',
  idle: '#6f707a',
} as const;
export type Tone = keyof typeof TONES;

export interface Row {
  name: string;
  text: string;
  tone: Tone;
}

export interface Board {
  title: string;
  /** How many, at the right. */
  count: number;
  note: string;
  rows: Row[];
}

/** The factory in numbers, for the wall. */
export interface Numbers {
  today: string;
  /** Each day's share of the dearest one, the oldest first. */
  days: number[];
  total: string;
  shipped: string;
  period: string;
  /** The department that takes longest for a ticket, with waiting for people. */
  slowest?: { name: string; time: string; split: string };
  /** Each one's time as a share of the longest: the agents', and the people's. */
  rooms: { name: string; agents: number; people: number }[];
}

/** The whiteboard: paper and ink, by day and by night. */
const WHITE = '#f3f1ea';
const PAPER = '#fffefb';
const PEN = '#2a2b31';
const PENCIL = '#7b7c85';
/** Darker than on a screen, as it is ink on paper. */
const STAMP_INK: Record<Tone, string> = {
  work: '#b4552f',
  wait: '#c2590f',
  stuck: '#c0393d',
  done: '#2f7d3a',
  idle: PENCIL,
};
const SHEET_TONE: Record<Sheet['type'], string> = {
  plan: '#1f8296',
  design: '#c2477f',
  data: '#3f8f4d',
  link: '#3b6fd8',
  image: '#d2653f',
};

/** One screen: a sheet with its own canvas, redrawn only when what it says changes. */
export class Screen {
  readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly canvas = document.createElement('canvas');
  private readonly texture = new CanvasTexture(this.canvas);
  private shown = '';

  private readonly pictures = new Map<string, HTMLImageElement>();

  constructor({ x, y, z, yaw, w = 1, h = 1 }: Place, density: number) {
    this.canvas.width = Math.round(w * density);
    this.canvas.height = Math.round(h * density);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
    const material = new MeshBasicMaterial({ map: this.texture, toneMapped: false });
    this.mesh = new Mesh(new PlaneGeometry(w, h), material);
    this.mesh.position.set(x + Math.sin(yaw) * 0.004, y, z + Math.cos(yaw) * 0.004);
    this.mesh.rotation.y = yaw;
    this.blank();
  }

  blank(): void {
    this.draw('blank', () => {});
  }

  /** The log of a run as it comes in, the newest line last. */
  log(name: string, lines: Row[]): void {
    this.draw(JSON.stringify([name, lines]), (c, w, h) => {
      const size: number = h / 9.2;
      c.fillStyle = '#23252c';
      c.fillRect(0, 0, w, size * 1.5);
      c.font = `600 ${size * 0.86}px ${SANS}`;
      c.fillStyle = INK;
      c.fillText(name, size * 0.6, size * 1.06);
      c.font = `${size * 0.72}px ${MONO}`;
      lines.slice(-7).forEach(({ text, tone }, i) => {
        const y: number = size * (2.5 + i * 1.02);
        c.fillStyle = TONES[tone];
        c.fillRect(size * 0.6, y - size * 0.48, size * 0.3, size * 0.44);
        c.fillStyle = i === Math.min(lines.length, 7) - 1 ? INK : DIM;
        c.fillText(text.slice(0, 60), size * 1.25, y);
      });
    });
  }

  board({ title, count, note, rows }: Board): void {
    this.draw(JSON.stringify([title, count, note, rows]), (c, w, h) => {
      const pad: number = h * 0.12;
      c.fillStyle = INK;
      c.font = `600 ${h * 0.3}px ${SANS}`;
      c.fillText(title, pad, h * 0.4);
      const wide: number = c.measureText(title).width;
      const left: number = rows.length ? Math.max(w * 0.4, pad + wide + h * 0.42) : w - pad;
      c.fillStyle = DIM;
      c.font = `500 ${h * 0.3}px ${SANS}`;
      c.fillText(String(count), pad + wide + h * 0.12, h * 0.4);
      c.font = `${h * 0.115}px ${SANS}`;
      note
        .split('\n')
        .forEach((line, i) => c.fillText(line, pad, h * (0.64 + i * 0.17), left - pad));
      const step: number = (h - pad * 1.6) / 4;
      rows.slice(0, 4).forEach(({ name, text, tone }, i) => {
        const y: number = pad + step * (i + 0.62);
        c.beginPath();
        c.arc(left + step * 0.2, y - step * 0.16, step * 0.13, 0, Math.PI * 2);
        c.fillStyle = TONES[tone];
        c.fill();
        c.font = `500 ${step * 0.46}px ${MONO}`;
        c.fillStyle = INK;
        c.fillText(name, left + step * 0.55, y);
        const from: number = left + step * 0.8 + c.measureText(name).width;
        c.font = `${step * 0.46}px ${SANS}`;
        c.fillStyle = tone === 'work' || tone === 'done' ? DIM : TONES[tone];
        c.fillText(fit(c, text, w - from - pad * 0.6), from, y);
      });
    });
  }

  /** A brass plate on the cabinet: what a trophy is for. */
  plate(title: string, note = ''): void {
    this.draw(JSON.stringify([title, note]), (c, w, h) => {
      c.fillStyle = BRASS;
      c.fillRect(0, 0, w, h);
      c.fillStyle = ENGRAVED;
      c.textAlign = 'center';
      const size: number = note ? h * 0.27 : h * 0.56;
      c.font = `600 ${size}px ${SANS}`;
      const wide: number = c.measureText(title).width;
      const most: number = w * 0.92;
      if (wide > most) c.font = `600 ${(size * most) / wide}px ${SANS}`;
      c.fillText(title, w / 2, note ? h * 0.44 : h * 0.7);
      c.font = `${h * 0.17}px ${SANS}`;
      if (note) c.fillText(fit(c, note, most), w / 2, h * 0.76);
      c.textAlign = 'left';
    });
  }

  wall(numbers: Numbers | string): void {
    this.draw(JSON.stringify(numbers), (c, w, h) => {
      if (typeof numbers === 'string') {
        c.fillStyle = DIM;
        c.font = `${h * 0.16}px ${SANS}`;
        c.fillText(numbers, h * 0.25, h * 0.57);
        return;
      }
      const { today, days, total, shipped, period, slowest, rooms } = numbers;
      const third: number = w / 3;
      const pad: number = h * 0.17;
      const part = (i: number, title: string, big: string, small: string, tone: string): void => {
        const x: number = third * i + pad;
        const wide: number = third - pad * 1.6;
        c.fillStyle = DIM;
        c.font = `500 ${h * 0.115}px ${SANS}`;
        c.fillText(title, x, h * 0.21, wide);
        c.fillText(small, x, h * 0.71, wide);
        c.fillStyle = tone;
        c.font = `600 ${h * 0.34}px ${SANS}`;
        c.fillText(big, x, h * 0.54, wide);
        if (i) {
          c.fillStyle = '#2c2e36';
          c.fillRect(third * i, h * 0.14, 3, h * 0.72);
        }
      };
      part(0, 'Spent today', today, total, INK);
      part(1, 'Shipped', shipped, period, TONES.done);
      part(2, 'Slowest department', slowest?.name ?? '–', slowest?.split ?? NO_TIMES, TONES.wait);
      const foot: number = h * 0.92;
      const bar: number = (third - pad * 1.6) / days.length;
      days.forEach((day, i) => {
        const high: number = Math.max(3, day * h * 0.15);
        c.fillStyle = i === days.length - 1 ? TONES.work : '#4a4c56';
        c.fillRect(pad + bar * i, foot - high, bar * 0.72, high);
      });
      if (!slowest) return;
      c.fillStyle = INK;
      c.font = `600 ${h * 0.14}px ${SANS}`;
      c.textAlign = 'right';
      c.fillText(slowest.time, w - pad * 0.6, h * 0.21);
      c.textAlign = 'left';
      const lane: number = (third - pad * 1.6) / rooms.length;
      rooms.forEach(({ name, agents, people }, i) => {
        const x: number = third * 2 + pad + lane * i;
        const long: number = lane * 0.86;
        c.fillStyle = DIM;
        c.font = `${h * 0.07}px ${SANS}`;
        c.fillText(name, x, h * 0.835);
        c.fillStyle = TONES.work;
        c.fillRect(x, h * 0.86, agents * long, h * 0.055);
        c.fillStyle = TONES.wait;
        c.fillRect(x + agents * long, h * 0.86, people * long, h * 0.055);
      });
    });
  }

  /** The newest artifacts as sheets of paper, each with the start of what it says. */
  library(sheets: Sheet[], note: string): void {
    const { width: wide, height: high } = this.mesh.geometry.parameters;
    const loaded: string[] = sheets.flatMap(({ id }) =>
      this.pictures.get(id)?.complete ? [id] : [],
    );
    // A picture is big, and `loaded` tells when it changed.
    const brief = sheets.map((sheet) => ({ ...sheet, picture: undefined }));
    this.draw(JSON.stringify([brief, note, loaded]), (c, w) => {
      const m: number = w / wide;
      c.fillStyle = WHITE;
      c.fillRect(0, 0, w, high * m);
      c.fillStyle = PEN;
      c.font = `600 ${0.095 * m}px ${SANS}`;
      c.fillText('Plans and designs', 0.06 * m, 0.13 * m);
      const from: number = 0.1 * m + c.measureText('Plans and designs').width;
      c.fillStyle = PENCIL;
      c.font = `${0.06 * m}px ${SANS}`;
      c.fillText(note, from, 0.127 * m);
      sheets.forEach((sheet, i) => this.sheet(c, m, sheet, boxOf(i, wide, high)));
    });
    for (const { id, picture } of sheets) {
      if (!picture || this.pictures.get(id)?.src === picture) continue;
      const image = new Image();
      this.pictures.set(id, image);
      image.onload = () => this.library(sheets, note);
      image.src = picture;
    }
  }

  private sheet(c: CanvasRenderingContext2D, m: number, sheet: Sheet, box: Box): void {
    const [x, y, w, h] = [box.x * m, box.y * m, box.w * m, box.h * m];
    const pad: number = 0.03 * m;
    c.save();
    c.shadowColor = 'rgb(40 36 28 / 0.28)';
    c.shadowBlur = 0.018 * m;
    c.shadowOffsetY = 0.006 * m;
    c.fillStyle = PAPER;
    c.fillRect(x, y, w, h);
    c.restore();
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.fillStyle = SHEET_TONE[sheet.type];
    c.fillRect(x, y, w, 0.014 * m);
    c.font = `600 ${0.027 * m}px ${MONO}`;
    c.fillText(ARTIFACT_LABEL[sheet.type], x + pad, y + 0.06 * m);
    if (sheet.key) {
      c.fillStyle = PENCIL;
      c.textAlign = 'right';
      c.fillText(sheet.key, x + w - pad, y + 0.06 * m);
      c.textAlign = 'left';
    }
    let line: number = y + 0.108 * m;
    const write = (text: string, size: number, most: number): void => {
      for (const part of wrap(c, text, w - pad * 2, most)) {
        c.fillText(part, x + pad, line);
        line += size * m * 1.32;
      }
    };
    c.fillStyle = PEN;
    c.font = `600 ${0.036 * m}px ${SANS}`;
    write(sheet.name, 0.036, 3);
    line += 0.006 * m;
    const picture: HTMLImageElement | undefined = this.pictures.get(sheet.id);
    if (picture?.complete && picture.naturalWidth) {
      const room: number = y + h - pad - line;
      const { naturalWidth: pw, naturalHeight: ph } = picture;
      const scale: number = Math.min((w - pad * 2) / pw, room / ph);
      c.drawImage(picture, x + (w - pw * scale) / 2, line - 0.015 * m, pw * scale, ph * scale);
    }
    for (const { text, isHead } of sheet.lines) {
      if (line > y + h) break;
      if (isHead) line += 0.008 * m;
      c.fillStyle = isHead ? SHEET_TONE[sheet.type] : PENCIL;
      c.font = `${isHead ? 600 : 400} ${0.021 * m}px ${SANS}`;
      write(text, 0.021, 4);
    }
    c.restore();
    // The magnet that holds it.
    c.fillStyle = SHEET_TONE[sheet.type];
    c.beginPath();
    c.arc(x + w / 2, y + 0.004 * m, 0.013 * m, 0, Math.PI * 2);
    c.fill();
  }

  /** What you are asked to decide, on paper. */
  paper({ key, title, asks, since }: Paper, stamp?: { word: string; tone: Tone }): void {
    const waits: string = ago(since).replace(/ ago$/, '');
    this.draw(JSON.stringify([key, title, asks, waits, stamp]), (c, w, h) => {
      const pad: number = w * 0.09;
      const wide: number = w - pad * 2;
      c.fillStyle = PAPER;
      c.fillRect(0, 0, w, h);
      c.fillStyle = TONES.wait;
      c.fillRect(0, 0, w, h * 0.022);
      c.fillStyle = PENCIL;
      c.font = `500 ${w * 0.062}px ${MONO}`;
      c.fillText(key, pad, h * 0.105);
      c.fillStyle = PEN;
      c.font = `600 ${w * 0.105}px ${SANS}`;
      c.fillText(asks, pad, h * 0.2, wide);
      c.fillStyle = '#dcd8cd';
      c.fillRect(pad, h * 0.235, wide, 2);
      c.fillStyle = PEN;
      c.font = `500 ${w * 0.082}px ${SANS}`;
      wrap(c, title, wide, 5).forEach((line, i) => c.fillText(line, pad, h * (0.315 + i * 0.075)));
      c.fillStyle = PENCIL;
      c.font = `${w * 0.056}px ${SANS}`;
      c.fillText(waits === 'just now' ? 'Just came in' : `Waiting ${waits}`, pad, h * 0.94);
      if (!stamp) return;
      c.save();
      c.translate(w * 0.52, h * 0.7);
      c.rotate(-0.2);
      c.globalAlpha = 0.88;
      c.font = `700 ${w * 0.13}px ${SANS}`;
      c.textAlign = 'center';
      const half: number = c.measureText(stamp.word).width / 2 + w * 0.05;
      c.strokeStyle = c.fillStyle = STAMP_INK[stamp.tone];
      c.lineWidth = w * 0.016;
      c.strokeRect(-half, -w * 0.115, half * 2, w * 0.19);
      c.fillText(stamp.word, 0, w * 0.027);
      c.restore();
    });
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.texture.dispose();
  }

  /** A few big words, as on your own screen. */
  say(big: string, small: string, tone: Tone): void {
    this.draw(JSON.stringify([big, small, tone]), (c, w, h) => {
      c.textAlign = 'center';
      c.fillStyle = TONES[tone];
      c.font = `600 ${h * 0.4}px ${SANS}`;
      c.fillText(big, w / 2, h * 0.55, w * 0.9);
      c.fillStyle = INK;
      c.font = `${h * 0.14}px ${SANS}`;
      c.fillText(small, w / 2, h * 0.8, w * 0.9);
      c.textAlign = 'left';
    });
  }

  private draw(
    shown: string,
    paint: (c: CanvasRenderingContext2D, w: number, h: number) => void,
  ): void {
    if (shown === this.shown) return;
    this.shown = shown;
    const { width, height } = this.canvas;
    const context: CanvasRenderingContext2D | null = this.canvas.getContext('2d');
    if (!context) return;
    context.fillStyle = DARK;
    context.fillRect(0, 0, width, height);
    paint(context, width, height);
    this.texture.needsUpdate = true;
  }
}

/** A text as lines of a width, the last one cut short when there are more than `most`. */
function wrap(c: CanvasRenderingContext2D, text: string, width: number, most: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const longer: string = line ? `${line} ${word}` : word;
    if (line && c.measureText(longer).width > width) {
      lines.push(line);
      line = word;
    } else line = longer;
  }
  lines.push(line);
  const shown: string[] = lines.slice(0, most);
  if (lines.length > most) shown[most - 1] += '…';

  return shown.map((each) => fit(c, each, width));
}

function fit(c: CanvasRenderingContext2D, text: string, width: number): string {
  if (c.measureText(text).width <= width) return text;
  let end: number = text.length;
  while (end > 1 && c.measureText(`${text.slice(0, end)}…`).width > width) end -= 1;

  return `${text.slice(0, end).trimEnd()}…`;
}
