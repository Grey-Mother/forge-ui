// The slap: your own arm on foot, a big glove from above, a few stars and the sound of it. All of it
// is only for show.
import {
  CapsuleGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  Vector2,
  Vector3,
  type Camera,
  type Scene,
} from 'three';
import type { Person } from './people';
import type { Sound } from './sound';

/** From the first move of the hand until it lands. */
export const SWING_S = 0.24;
const LASTS_S = 1.1;
const STARS = 7;

function glove(): Group {
  const hand = new Group();
  // A little light of its own, so that it shows at night.
  const cloth = (color: string) =>
    new MeshStandardMaterial({ color, roughness: 0.7, emissive: color, emissiveIntensity: 0.35 });
  const [white, cuff] = [cloth('#ffffff'), cloth('#d9593a')];
  const add = (mesh: Mesh, x: number, y: number, tilt = 0): Mesh => {
    mesh.position.set(x, y, 0);
    mesh.rotation.z = tilt;
    hand.add(mesh);

    return mesh;
  };
  add(new Mesh(new SphereGeometry(0.13, 20, 14), white), 0, 0.17).scale.set(1, 1.05, 0.5);
  const finger = new CapsuleGeometry(0.034, 0.13, 6, 12);
  [-0.09, -0.03, 0.03, 0.09].forEach((x) => add(new Mesh(finger, white), x, 0.33, -x * 1.6));
  add(new Mesh(finger, white), 0.15, 0.2, -0.95);
  add(new Mesh(new CapsuleGeometry(0.062, 0.05, 6, 14), cuff), 0, 0.02);

  return hand;
}

type Spot = [x: number, y: number, z: number];
/** Where your hand is, as you see it (right, up, back), and when. It lands between the second and third. */
const DOWN: Spot = [0.55, -0.75, -0.3];
const BACK: Spot = [0.62, 0.02, -0.72];
const BACK_S = 0.1;
const PAST_S = 0.4;
const DOWN_S = 0.75;
const ELBOW = new Vector3(0.5, -0.62, 0.1);
/** How far your arm goes. Who is further away is behind the hand all the same. */
const ARM_M = 1.05;

/** Your right arm, from the elbow, with the fingers along +y. */
function arm(): { rig: Group; fore: Group } {
  const [rig, fore] = [new Group(), new Group()];
  const cloth = new MeshStandardMaterial({
    color: '#d9593a',
    roughness: 0.8,
    emissive: '#d9593a',
    emissiveIntensity: 0.25,
  });
  const sleeve = new Mesh(new CylinderGeometry(0.066, 0.1, 0.9, 20), cloth);
  sleeve.position.y = -0.47;
  const hand: Group = glove();
  // The wrist is bent, so that the open hand shows.
  hand.rotation.z = -0.55;
  fore.add(sleeve, hand);
  rig.add(fore);

  return { rig, fore };
}

function star(): ShapeGeometry {
  const points: Vector2[] = Array.from({ length: 10 }, (_, i) => {
    const far: number = i % 2 ? 0.026 : 0.06;
    const at: number = (i / 10) * Math.PI * 2 + Math.PI / 2;

    return new Vector2(Math.cos(at) * far, Math.sin(at) * far);
  });

  return new ShapeGeometry(new Shape(points));
}

export class Slap {
  private readonly hand: Group = glove();
  private readonly stars: Mesh[];
  private now = LASTS_S;
  private readonly arm = arm();
  private who?: Person;
  private isByHand = false;
  private isStill = false;
  /** Where the hand lands, as you see it. */
  private readonly lands = new Vector3();
  private readonly head = new Vector3();

  constructor(
    scene: Scene,
    private readonly sound: Sound,
  ) {
    const shape: ShapeGeometry = star();
    const yellow = new MeshBasicMaterial({ color: '#ffc53d', side: DoubleSide, toneMapped: false });
    this.stars = Array.from({ length: STARS }, () => new Mesh(shape, yellow));
    const nodes = [this.hand, this.arm.rig, ...this.stars];
    for (const node of nodes) node.visible = false;
    scene.add(...nodes);
  }

  /** By your own hand when you are close, else by a glove at the back of the head. No one: a miss. */
  play(who: Person | undefined, isByHand: boolean, isStill: boolean): void {
    if (who) this.sound.smack(isStill ? 0 : SWING_S);
    else this.sound.whoosh();
    // Without motion it is shown as it lands.
    this.now = isStill ? SWING_S : 0;
    this.who = who;
    this.isByHand = isByHand;
    this.isStill = isStill;
    this.lands.set(0, -0.05, -0.9);
  }

  update(dt: number, camera: Camera): void {
    if (this.now >= LASTS_S) return;
    this.now += dt;
    const isOver: boolean = this.now >= LASTS_S;
    const at: number = this.isStill ? SWING_S : this.now;
    const after: number = Math.max(0, at - SWING_S) / (LASTS_S - SWING_S);
    this.arm.rig.visible = this.isByHand && !isOver && at < DOWN_S;
    this.hand.visible = !this.isByHand && !isOver && after < 0.45;
    if (this.who) {
      this.who.bones.head.getWorldPosition(this.head);
      this.head.y += 0.2;
    }
    if (this.isByHand) this.reach(at, camera);
    else if (this.who) this.fall(at, after, this.who.root.rotation.y);
    const isHit: boolean = !!this.who && !isOver && at >= SWING_S;
    this.stars.forEach((mesh, i) => {
      const turn: number = (i / STARS) * Math.PI * 2 + after * 2.5;
      const far: number = 0.24 + (1 - (1 - after) ** 3) * 0.3;
      mesh.visible = isHit;
      mesh.position.copy(this.head);
      mesh.position.x += Math.cos(turn) * far;
      mesh.position.y += 0.2 + Math.sin(i * 2.4) * 0.1 + after * 0.15;
      mesh.position.z += Math.sin(turn) * far;
      mesh.quaternion.copy(camera.quaternion);
      mesh.rotateZ(after * 5 + i);
      mesh.scale.setScalar(1.25 * (1 - after ** 2));
    });
  }

  /** Back, across, and down again, in front of your eyes. */
  private reach(at: number, camera: Camera): void {
    const { rig, fore } = this.arm;
    rig.position.copy(camera.position);
    rig.quaternion.copy(camera.quaternion);
    rig.updateMatrixWorld();
    if (this.who && at <= SWING_S) {
      // The right side of the face, from where you stand.
      const head: Vector3 = rig.worldToLocal(this.head.clone());
      this.lands.copy(head).multiplyScalar(Math.min(1, ARM_M / Math.max(0.1, -head.z)));
      this.lands.x += 0.25;
      this.lands.y -= 0.12;
    }
    const { x, y, z } = this.lands;
    const past: Spot = [x - 0.75, y - 0.12, z * 0.75];
    const between = (from: Spot, to: Spot, share: number): Vector3 =>
      new Vector3(...from).lerp(new Vector3(...to), share);
    const share = (from: number, to: number): number => (at - from) / (to - from);
    let hand: Vector3;
    if (at < BACK_S) hand = between(DOWN, BACK, 1 - (1 - share(0, BACK_S)) ** 2);
    else if (at <= SWING_S) hand = between(BACK, [x, y, z], share(BACK_S, SWING_S) ** 2);
    else if (at < PAST_S) hand = between([x, y, z], past, 1 - (1 - share(SWING_S, PAST_S)) ** 2);
    else hand = between(past, [-0.2, -1.1, -0.35], share(PAST_S, DOWN_S) ** 2);
    const along: Vector3 = hand.clone().sub(ELBOW).normalize();
    // The palm looks where it goes, to the left, with the thumb up.
    const palm: Vector3 = new Vector3(-1, 0, 0).addScaledVector(along, along.x).normalize();
    const thumb: Vector3 = along.clone().cross(palm);
    fore.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(thumb, along, palm));
    // `hand` is the middle of the palm, and the arm starts at the wrist.
    fore.position.copy(hand).addScaledVector(along, -0.17);
  }

  private fall(at: number, after: number, yaw: number): void {
    const { head, hand } = this;
    const swing: number = Math.min(1, at / SWING_S);
    hand.position.set(head.x - Math.sin(yaw) * 0.27, head.y - 0.26, head.z - Math.cos(yaw) * 0.27);
    hand.rotation.set(-1.7 + swing ** 2 * 1.75 - after * 0.8, yaw, 0, 'YXZ');
    hand.scale.setScalar(1.25 * Math.min(1, swing * 3) * (1 - Math.max(0, after - 0.2) * 3.5));
  }
}
