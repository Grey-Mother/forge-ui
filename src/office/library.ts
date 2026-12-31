// The whiteboard by the sofas: the newest plans, designs and other artifacts, each as a sheet of paper.
import type { Artifact, ArtifactType, ListedArtifact } from '../api/types';

/** One sheet on the board. */
export interface Sheet {
  id: string;
  type: ArtifactType;
  name: string;
  /** The ticket it was made for. */
  key?: string;
  lines: { text: string; isHead: boolean }[];
  /** An image's own picture, as a data URL. */
  picture?: string;
}

/** In metres: the board has a line of words on top, and then rows of sheets. */
export const GRID = { cols: 6, rows: 2, top: 0.2, side: 0.05, gap: 0.05 } as const;
export const SHEETS: number = GRID.cols * GRID.rows;
const MOST_LINES = 30;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where a sheet hangs, from the board's top left corner. */
export function boxOf(index: number, w: number, h: number): Box {
  const { cols, rows, top, side, gap } = GRID;
  const wide: number = (w - side * 2 + gap) / cols;
  const high: number = (h - top - side + gap) / rows;

  return {
    x: side + (index % cols) * wide,
    y: top + Math.floor(index / cols) * high,
    w: wide - gap,
    h: high - gap,
  };
}

/** Which sheet a point of the board is on. */
export function sheetAt(x: number, y: number, w: number, h: number): number | undefined {
  for (let i = 0; i < SHEETS; i += 1) {
    const box: Box = boxOf(i, w, h);
    if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return i;
  }

  return undefined;
}

/** Markdown as plain lines, for a sheet too small for more. */
export const linesOf = (content: string): Sheet['lines'] =>
  content
    .slice(0, 6000)
    .split('\n')
    .map((line) => ({
      isHead: /^\s*#{1,6}\s/.test(line),
      text: line
        .replace(/^\s*#{1,6}\s+/, '')
        .replace(/^\s*[-*]\s+/, '• ')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[*`]|<[^>]+>/g, '')
        .trim(),
    }))
    .filter(({ text }) => /[\p{L}\p{N}]/u.test(text))
    .slice(0, MOST_LINES);

/** `full` has the contents that were read so far. */
export function sheetsOf(listed: ListedArtifact[], full: Artifact[]): Sheet[] {
  const contents = new Map(full.map(({ id, content }) => [id, content]));

  return listed.slice(0, SHEETS).map(({ id, type, name, tickets }) => {
    const content: string = contents.get(id) ?? '';
    const isPicture: boolean = type === 'image';

    return {
      id,
      type,
      name,
      key: tickets.at(-1)?.key,
      lines: isPicture ? [] : linesOf(content),
      ...(isPicture && content && { picture: content }),
    };
  });
}
