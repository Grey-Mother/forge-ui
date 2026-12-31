// Your desk: what waits for your decision lies on it as papers. The one you point at, or have open,
// comes up to your eyes; a decided one is stamped and goes to the tray.
import {
  Euler,
  Group,
  MathUtils,
  Mesh,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type PerspectiveCamera,
  type Raycaster,
} from 'three';
import type { GateDecision } from '../api/types';
import { placesOf } from './floor';
import { Screen, type Tone } from './screens';

/** One decision that waits for you. */
export interface Paper {
  /** The gate's: a ticket can come back with another. */
  id: string;
  ticketId: string;
  key: string;
  title: string;
  /** What is asked, such as "Plan approval". */
  asks: string;
  since: string;
}

/** Where a paper can lie, from the middle of the desk: the oldest gets the first. */
const SPOTS: { x: number; z: number; turn: number }[] = [
  { x: -0.33, z: 0.2, turn: 0.06 },
  { x: -0.06, z: 0.21, turn: -0.03 },
  { x: -0.6, z: 0.19, turn: 0.14 },
  { x: -0.3, z: -0.18, turn: -0.05 },
  { x: -0.57, z: -0.19, turn: 0.08 },
];
export const PLACES: number = SPOTS.length;
const DESK = { x: -1.25, y: 0.655, z: 6.7 };
const PAPER = { w: 0.22, h: 0.3 };
const DENSITY = 2200;
/** How far from your eyes you hold one, and how much above the middle of your view. */
const HELD = { far: 0.52, up: 0.075 };
/** A stamped one stays for a look, and then goes. */
const LOOK_S = 0.9;
const LEAVE_S = 0.6;

const STAMPS: Record<GateDecision, { word: string; tone: Tone }> = {
  approved: { word: 'APPROVED', tone: 'done' },
  changes_requested: { word: 'SENT BACK', tone: 'wait' },
  rejected: { word: 'REJECTED', tone: 'stuck' },
};

/** Each paper keeps its place for as long as it waits; the next in line gets the first free one. */
export function placed<T extends { id: string }>(
  before: readonly (string | undefined)[],
  papers: readonly T[],
): (T | undefined)[] {
  const next = before.map((id) => papers.find((paper) => paper.id === id));
  for (const paper of papers) {
    if (next.includes(paper)) continue;
    const free: number = next.indexOf(undefined);
    if (free < 0) break;
    next[free] = paper;
  }

  return next;
}

interface Lying {
  paper: Paper;
  screen: Screen;
  /** Where it lies when nobody holds it: also what the mouse is tried against. */
  rest: Mesh;
  /** How far it is up: 0 on the desk, 1 before your eyes. */
  up: number;
  /** Seconds since it was decided. */
  gone?: number;
}

export class Desk {
  readonly root = new Group();
  private readonly spots: (Lying | undefined)[] = SPOTS.map(() => undefined);
  private readonly decided = new Set<string>();
  private readonly tray = new Vector3();

  constructor() {
    const [inbox] = placesOf('inbox');
    if (inbox) this.tray.set(inbox.x, inbox.y + 0.01, inbox.z);
  }

  /** The oldest first. */
  set(papers: readonly Paper[]): void {
    const open: Paper[] = papers.filter(({ id }) => !this.decided.has(id));
    // One on its way to the tray keeps its place until it is gone.
    for (const lying of this.spots)
      if (lying && !open.some(({ id }) => id === lying.paper.id)) lying.gone ??= LOOK_S;
    const leaving: Paper[] = this.spots.flatMap((l) => (l?.gone === undefined ? [] : [l.paper]));
    const before = this.spots.map((lying) => lying?.paper.id);
    placed(before, [...leaving, ...open]).forEach((paper, i) => {
      if (!paper) return;
      const lying: Lying = this.spots[i] ?? this.lay(paper, i);
      if (lying.gone !== undefined) return;
      lying.paper = paper;
      lying.screen.paper(paper);
    });
  }

  /** False when it is not on the desk. */
  stamp(ticketId: string, decision: GateDecision): boolean {
    const lying = this.spots.find((l) => l?.paper.ticketId === ticketId);
    if (!lying || this.decided.has(lying.paper.id)) return false;
    this.decided.add(lying.paper.id);
    lying.gone = 0;
    lying.screen.paper(lying.paper, STAMPS[decision]);

    return true;
  }

  update(dt: number, camera: PerspectiveCamera, held: string | undefined, isStill: boolean): void {
    const ease: number = isStill ? 1 : 1 - Math.exp(-dt * 9);
    this.spots.forEach((lying, i) => {
      if (!lying) return;
      const { screen, rest, paper } = lying;
      const isLooked: boolean = lying.gone === undefined ? paper.ticketId === held : false;
      if (lying.gone !== undefined) lying.gone += dt;
      const leaves: number = MathUtils.clamp(((lying.gone ?? 0) - LOOK_S) / LEAVE_S, 0, 1);
      // Stamped in your hand, so it stays up for that.
      if (lying.gone === undefined || leaves) lying.up += ((isLooked ? 1 : 0) - lying.up) * ease;
      const { mesh } = screen;
      mesh.position.copy(rest.position).lerp(this.eyes(rest.position, camera), lying.up);
      mesh.quaternion.copy(rest.quaternion).slerp(camera.quaternion, lying.up);
      if (leaves) mesh.position.lerp(this.tray, MathUtils.smoothstep(leaves, 0, 1));
      if (leaves === 1) this.clear(i);
    });
  }

  /** Paper does not shine at night, as a screen does. */
  set brightness(share: number) {
    for (const lying of this.spots) lying?.screen.mesh.material.color.setScalar(share);
  }

  /** The paper under the mouse. A raised one also counts where it lay, or it would shake at its edge. */
  hit(raycaster: Raycaster): { ticketId: string; far: number } | undefined {
    const there: Lying[] = this.spots.filter(
      (l) => l !== undefined && l.gone === undefined,
    ) as Lying[];
    const raised = there.find(({ up }) => up > 0.3);
    for (const some of [raised ? [raised] : [], there]) {
      const meshes: Mesh[] = some.flatMap(({ screen, rest }) => [screen.mesh, rest]);
      const [first] = raycaster.intersectObjects(meshes, false);
      const found = some.find(({ screen, rest }) =>
        [screen.mesh as Mesh, rest].includes(first?.object as Mesh),
      );
      if (first && found) return { ticketId: found.paper.ticketId, far: first.distance };
    }

    return undefined;
  }

  /** Before your eyes, and towards the side where it lay. */
  private eyes(rest: Vector3, camera: PerspectiveCamera): Vector3 {
    const { x } = camera.worldToLocal(rest.clone());
    const side: number = MathUtils.clamp(x * 0.4, -0.2, 0.2);

    return camera.localToWorld(new Vector3(side, HELD.up, -HELD.far));
  }

  private lay(paper: Paper, i: number): Lying {
    const { x, z, turn } = SPOTS[i]!;
    const screen = new Screen({ x: 0, y: 0, z: 0, yaw: 0, ...PAPER }, DENSITY);
    const rest = new Mesh(new PlaneGeometry(PAPER.w, PAPER.h));
    rest.position.set(DESK.x + x, DESK.y + i * 0.002, DESK.z + z);
    rest.quaternion.copy(new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, turn)));
    rest.updateMatrixWorld();
    const lying: Lying = { paper, screen, rest, up: 0 };
    this.spots[i] = lying;
    this.root.add(screen.mesh);

    return lying;
  }

  private clear(i: number): void {
    const lying = this.spots[i];
    if (!lying) return;
    this.root.remove(lying.screen.mesh);
    lying.screen.dispose();
    lying.rest.geometry.dispose();
    this.spots[i] = undefined;
  }
}
