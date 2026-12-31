// The floor: where everyone sits, stands and hangs, and how to walk between. models/office.py
// writes layout.json together with the model, so the two always agree.
import layout from './layout.json';

export interface Point {
  x: number;
  z: number;
}

/** A spot on the floor. `yaw` 0 looks towards the viewer; `y` is the height of a seat or a screen. */
export interface Place extends Point {
  y: number;
  yaw: number;
  w?: number;
  h?: number;
}

type Solid = [x0: number, z0: number, x1: number, z1: number];

const PLACES: Partial<Record<string, Place[]>> = layout.places;
export const SOLIDS = layout.solids as Solid[];
export const [WIDTH, DEPTH] = layout.size as [number, number];

export const placesOf = (kind: string): Place[] => PLACES[kind] ?? [];

const CELL = 0.2;
/** Half as wide as a person. */
const BODY = 0.2;
const COLS = Math.round(WIDTH / CELL);
const ROWS = Math.round(DEPTH / CELL);

const hits = ({ x, z }: Point, by: number): boolean =>
  Math.abs(x) > WIDTH / 2 - by ||
  Math.abs(z) > DEPTH / 2 - by ||
  SOLIDS.some(([x0, z0, x1, z1]) => x > x0 - by && x < x1 + by && z > z0 - by && z < z1 + by);

const centre = (cell: number): Point => ({
  x: ((cell % COLS) + 0.5) * CELL - WIDTH / 2,
  z: (Math.floor(cell / COLS) + 0.5) * CELL - DEPTH / 2,
});

const FREE: boolean[] = Array.from({ length: COLS * ROWS }, (_, cell) => !hits(centre(cell), BODY));

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z);

/** The free cell nearest to a point: a chair is inside its desk's reach, so a walk ends beside it. */
function nearest(point: Point): number {
  let best = 0;
  let least = Infinity;
  FREE.forEach((isFree, cell) => {
    if (!isFree) return;
    const far: number = distance(centre(cell), point);
    if (far < least) [best, least] = [cell, far];
  });

  return best;
}

function isClear(a: Point, b: Point): boolean {
  const steps: number = Math.ceil(distance(a, b) / 0.1);
  for (let i = 1; i < steps; i += 1) {
    const t: number = i / steps;
    if (hits({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, BODY - 0.02)) return false;
  }

  return true;
}

const AROUND = [-1, 0, 1].flatMap((dz) => [-1, 0, 1].map((dx) => ({ dx, dz })));

/** The cells round one that a person can step to, not cutting the corner of a desk. */
function stepsFrom(cell: number): number[] {
  const col: number = cell % COLS;
  const row: number = Math.floor(cell / COLS);
  const isOpen = (dx: number, dz: number): boolean =>
    col + dx >= 0 &&
    col + dx < COLS &&
    row + dz >= 0 &&
    row + dz < ROWS &&
    !!FREE[cell + dx + dz * COLS];

  return AROUND.filter(
    ({ dx, dz }) => (dx || dz) && isOpen(dx, dz) && isOpen(dx, 0) && isOpen(0, dz),
  ).map(({ dx, dz }) => cell + dx + dz * COLS);
}

/** The way from one spot to another round the furniture, without the start (A*). */
export function pathBetween(from: Point, to: Point): Point[] {
  const start: number = nearest(from);
  const goal: number = nearest(to);
  const end: Point = centre(goal);
  const cost = new Map([[start, 0]]);
  const cameFrom = new Map<number, number>();
  const open = new Map([[start, distance(centre(start), end)]]);
  while (open.size) {
    // ponytail: looks through the whole edge for the nearest; a heap once the floor is far bigger.
    let cell = goal;
    let least = Infinity;
    for (const [each, guess] of open) if (guess < least) [cell, least] = [each, guess];
    if (cell === goal) break;
    open.delete(cell);
    for (const next of stepsFrom(cell)) {
      const sum: number = cost.get(cell)! + distance(centre(cell), centre(next));
      if (sum >= (cost.get(next) ?? Infinity)) continue;
      cost.set(next, sum);
      cameFrom.set(next, cell);
      open.set(next, sum + distance(centre(next), end));
    }
  }
  const cells: Point[] = [];
  for (let cell: number | undefined = goal; cell !== undefined; cell = cameFrom.get(cell))
    cells.unshift(centre(cell));

  // Straight lines wherever nothing is in the way.
  const path: Point[] = [];
  let at = 0;
  while (at < cells.length - 1) {
    let next: number = cells.length - 1;
    while (next > at + 1 && !isClear(cells[at]!, cells[next]!)) next -= 1;
    path.push(cells[next]!);
    at = next;
  }

  return [...path, { x: to.x, z: to.z }];
}

/** Where a step ends for someone who walks into things: they slide along them. */
export function slide(from: Point, by: Point, body = 0.25): Point {
  const x: number = hits({ x: from.x + by.x, z: from.z }, body) ? from.x : from.x + by.x;
  const z: number = hits({ x, z: from.z + by.z }, body) ? from.z : from.z + by.z;

  return { x, z };
}

/** Whether something stands on a point: a pallet, a desk. */
export const isUnder = (point: Point): boolean => hits(point, 0);
export const isFloor = (point: Point): boolean => !hits(point, BODY);
/** The nearest place to `point` where nobody stands inside a desk. */
export const standNear = (point: Point): Point =>
  isFloor(point) ? { x: point.x, z: point.z } : centre(nearest(point));
