// A full pallet ships: people cheer, confetti flies, and the truck takes the work out into the world.
import {
  Color,
  DoubleSide,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Vector3,
  type Scene,
} from 'three';
import type { Litter } from './director';
import { isUnder, placesOf, type Place, type Point } from './floor';
import type { Sound } from './sound';

const PAPERS = 220;
/** Swept up long before; this is for when nobody is free to do it. */
const PAPERS_LAST_S = 90;
const COLORS = ['#e8703a', '#2f8599', '#f0c552', '#4f9a5b', '#dc93a4', '#5c86c4', '#fffdf8'];
/** When the truck does what, in seconds after the cheer. */
export const DRIVE = {
  shut: 1.2,
  off: 2.8,
  gone: 6.6,
  back: 11.6,
  there: 16.1,
  open: 17.2,
} as const;
/** From one party to the next, however much ships. */
const REST_S = 45;
const DOOR_S = 0.55;
/** The second door falls shut a little after the first. */
const DOOR_GAP_S = 0.3;
/** How far a door turns from open to shut. */
const DOOR_TURN = Math.PI / 2 + 0.35;
/** How close to the broom the confetti is taken along. */
const BROOM_M = 0.5;
const TOSS_S = 0.55;
/** How far it drives, and from where on it shrinks away. */
const WAY_M = 4.6;
const SHRINK_M = 3.2;
/** The middle of the truck, from where its doors are. */
const MIDDLE_M = 2.6;

const ease = (x: number): number => x * x * (3 - 2 * x);
const share = (t: number, from: number, to: number): number =>
  Math.min(1, Math.max(0, (t - from) / (to - from)));

/** How far the truck is from its place, `t` seconds after the cheer. */
export const wayOf = (t: number): number =>
  WAY_M * (ease(share(t, DRIVE.off, DRIVE.gone)) - ease(share(t, DRIVE.back, DRIVE.there)));

/** How far a door is shut, from 0 to 1, `t` seconds after the cheer. */
export const shutOf = (t: number, door: 0 | 1): number => {
  const at: number = DRIVE.shut + door * DOOR_GAP_S;
  // It falls shut faster and faster, and opens gently.
  return (
    share(t, at, at + DOOR_S) ** 2 -
    ease(share(t, DRIVE.there + door * DOOR_GAP_S * 0.5, DRIVE.open - 0.2))
  );
};

interface Paper {
  state: 'air' | 'down' | 'broom' | 'tossed' | 'gone';
  /** Where it is, once it is down. */
  lies: Vector3;
  at: [x: number, y: number, z: number];
  speed: [x: number, y: number, z: number];
  falls: number;
  spin: number;
}

export class Party implements Litter {
  private readonly papers: InstancedMesh;
  private readonly flights: Paper[] = [];
  private readonly pose = new Object3D();
  private readonly home: Place;
  private readonly bin: Place;
  private readonly hinges: Object3D[] = [];
  private readonly broom = new Vector3();
  private tossedAt = 0;
  /** Since the cheer, and since the truck began its round. */
  private since = Infinity;
  private drive = Infinity;

  constructor(
    scene: Scene,
    private readonly truck: Object3D | undefined,
    /** Rolls up for the truck; only from within does it show. */
    private readonly door: Object3D,
    private readonly sound: Sound,
  ) {
    [this.home] = placesOf('van') as [Place];
    [this.bin] = placesOf('bin') as [Place];
    ['doorL', 'doorR'].forEach((name, i) => {
      const leaf: Object3D | undefined = truck?.getObjectByName(name);
      const hinge: Place | undefined = placesOf('hinge')[i];
      if (!leaf || !hinge) return;
      const pivot = new Object3D();
      pivot.position.set(hinge.x, 0, hinge.z);
      leaf.position.sub(pivot.position);
      pivot.add(leaf);
      truck?.add(pivot);
      this.hinges.push(pivot);
    });
    const paper = new MeshBasicMaterial({ side: DoubleSide, toneMapped: false });
    this.papers = new InstancedMesh(new PlaneGeometry(0.05, 0.085), paper, PAPERS);
    this.papers.frustumCulled = false;
    this.papers.visible = false;
    for (let i = 0; i < PAPERS; i += 1)
      this.papers.setColorAt(i, new Color(COLORS[i % COLORS.length]));
    scene.add(this.papers);
  }

  /** The truck is back, and the last party is long over. */
  get isReady(): boolean {
    return this.since > REST_S && this.drive > DRIVE.open;
  }

  /** With reduced motion there is only the cheer. */
  start(isStill: boolean): void {
    this.sound.cheer(this.home);
    if (isStill) return;
    this.since = 0;
    this.drive = 0;
    const mouths: Point[] = [
      { x: 9.9, z: 7.2 },
      { x: 12.3, z: 2.8 },
    ];
    this.flights.length = 0;
    for (let i = 0; i < PAPERS; i += 1) {
      const { x, z } = mouths[i % 2]!;
      const [way, out] = [Math.random() * Math.PI * 2, Math.random() * 2.6];
      this.flights.push({
        state: 'air',
        lies: new Vector3(),
        at: [x, 0.5, z],
        speed: [Math.cos(way) * out, 4 + Math.random() * 4, Math.sin(way) * out],
        falls: 0.6 + Math.random() * 0.5,
        spin: 3 + Math.random() * 6,
      });
    }
    mouths.forEach((mouth, i) => this.sound.pop(mouth, i * 0.18));
  }

  update(dt: number): void {
    this.flutter(dt);
    this.roll(dt);
  }

  /** The truck is on its way, and there is something to sweep. */
  get isDue(): boolean {
    const isLitter: boolean = this.flights.some(
      ({ state }) => state === 'air' || state === 'down' || state === 'broom',
    );

    return isLitter && this.since > DRIVE.off + 1 && this.since < PAPERS_LAST_S;
  }

  nearest({ x, z }: Point): Point | undefined {
    let best: Vector3 | undefined;
    let least = Infinity;
    for (const { state, lies } of this.flights) {
      const far: number = Math.hypot(lies.x - x, lies.z - z);
      if (state === 'down' && far < least) [best, least] = [lies, far];
    }

    return best;
  }

  gather(broom: Vector3): void {
    this.broom.copy(broom);
    for (const paper of this.flights)
      if (
        paper.state === 'down' &&
        Math.hypot(paper.lies.x - broom.x, paper.lies.z - broom.z) < BROOM_M
      )
        paper.state = 'broom';
  }

  toss(): void {
    this.tossedAt = this.since;
    for (const paper of this.flights) if (paper.state === 'broom') paper.state = 'tossed';
  }

  private flutter(dt: number): void {
    if (this.since > PAPERS_LAST_S || !this.flights.length) return;
    this.since += dt;
    this.papers.visible = this.since < PAPERS_LAST_S;
    this.flights.forEach((paper, i) => {
      this.pose.scale.setScalar(1 - share(this.since, PAPERS_LAST_S - 1.5, PAPERS_LAST_S));
      if (paper.state === 'air') this.fall(paper, i);
      else this.lie(paper, i, dt);
      this.pose.updateMatrix();
      this.papers.setMatrixAt(i, this.pose.matrix);
    });
    this.papers.instanceMatrix.needsUpdate = true;
  }

  private fall(paper: Paper, i: number): void {
    const {
      at: [x, y, z],
      speed: [vx, vy, vz],
      falls,
      spin,
    } = paper;
    const t: number = this.since;
    // The air stops it soon, and then it only sinks.
    const flown: number = (1 - Math.exp(-t * 2.2)) / 2.2;
    const high: number = y + vy * flown - falls * Math.max(0, t - 0.3);
    const drift: number = Math.sin(t * spin * 0.5 + i) * 0.06;
    this.pose.position.set(x + vx * flown + drift, Math.max(0.03, high), z + vz * flown);
    this.pose.rotation.set(t * spin, i, t * spin * 0.6);
    if (high > 0.03) return;
    paper.lies.copy(this.pose.position);
    // Under a pallet or a desk nobody sees it, and no broom gets there.
    paper.state = isUnder(paper.lies) ? 'gone' : 'down';
  }

  private lie({ state, lies }: Paper, i: number, dt: number): void {
    const { pose, broom, bin } = this;
    pose.rotation.set(-Math.PI / 2, 0, i);
    if (state === 'broom') {
      // A small heap before the bristles, each paper with a place of its own.
      const [across, along] = [Math.sin(i * 2.4) * 0.17, Math.cos(i * 1.7) * 0.07];
      const by: number = 1 - Math.exp(-dt * 11);
      lies.x += (broom.x + across - lies.x) * by;
      lies.z += (broom.z + along - lies.z) * by;
      lies.y = 0.03 + ((i * 7) % 10) * 0.006;
      pose.rotation.x += Math.sin(i) * 0.5;
    }
    pose.position.copy(lies);
    if (state === 'gone') pose.scale.setScalar(0);
    if (state !== 'tossed') return;
    const t: number = share(this.since - this.tossedAt - (i % 12) * 0.03, 0, TOSS_S);
    pose.position.set(
      lies.x + (bin.x - lies.x) * t,
      lies.y + (bin.y - 0.1 - lies.y) * t + Math.sin(t * Math.PI) * 0.4,
      lies.z + (bin.z - lies.z) * t,
    );
    pose.rotation.set(t * 9 + i, i, t * 5);
    if (t === 1) pose.scale.setScalar(0);
  }

  private roll(dt: number): void {
    const { truck, home } = this;
    if (!truck || this.drive > DRIVE.open) return;
    const before: number = this.drive;
    this.drive += dt;
    const starts: number = DRIVE.off - 0.6;
    if (before < starts && this.drive >= starts) this.sound.driveOff(home);
    this.hinges.forEach((hinge, i) => {
      const door = i as 0 | 1;
      hinge.rotation.y = (door ? 1 : -1) * DOOR_TURN * shutOf(this.drive, door);
    });
    const way: number = wayOf(this.drive);
    const size: number = 1 - ease(share(way, SHRINK_M, WAY_M));
    truck.visible = size > 0.01;
    truck.scale.setScalar(Math.max(size, 0.01));
    // Round its own middle, so that it shrinks where it is.
    const middle: number = home.z + MIDDLE_M;
    truck.position.set(home.x * (1 - size), 0, middle * (1 - size) + way);
    const open: number =
      ease(share(this.drive, DRIVE.off - 1.4, DRIVE.off)) -
      ease(share(this.drive, DRIVE.there - 1, DRIVE.there));
    this.door.scale.y = Math.max(0.04, 1 - open);
  }
}
