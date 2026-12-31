// Where you look from: over the whole floor, or through the office on foot.
import type { Quaternion } from 'three';
import { MathUtils, PerspectiveCamera, Vector2, Vector3 } from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { DEPTH, WIDTH, pathBetween, slide, standNear, type Point } from './floor';

const EYE_Y = 1.42;
/** In your chair: how high your eyes are, and how far down they look, at the desk and who waits. */
const SEAT_Y = 1.2;
const SEAT_PITCH = -0.4;
const WALK_FOV = 64;
const OVER_FOV = 30;
const FLIGHT_S = 1.25;
const STEP_S = 2.5;
const TURN_S = 1.9;
/** How close you stand to slap someone. */
const ARM_M = 1.15;
/** From where the overview starts: a little from the right, and well above. */
const FROM = new Vector3(0.2, 0.72, 0.8).normalize();

/** Towards a wall: lower, so that its board is in view too. */
const FROM_ROOM = new Vector3(0.1, 0.46, 0.88).normalize();
/** Towards the shelf on the left wall. */
const FROM_RIGHT = new Vector3(0.62, 0.5, 0.7).normalize();

const UP = new Vector3(0, 1, 0);
/** How fast a calm camera goes round what it looks at. */
const DRIFT_S = 0.022;

const { sin, cos, min, max, exp, PI } = Math;
const smooth = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

const WALK_KEYS: Partial<Record<string, [forward: number, right: number, turn: number]>> = {
  KeyW: [1, 0, 0],
  ArrowUp: [1, 0, 0],
  KeyS: [-1, 0, 0],
  ArrowDown: [-1, 0, 0],
  KeyA: [0, -1, 0],
  KeyD: [0, 1, 0],
  ArrowLeft: [0, 0, 1],
  ArrowRight: [0, 0, -1],
};

export class Eye {
  readonly camera = new PerspectiveCamera(OVER_FOV, 1, 0.05, 160);
  isWalking = false;
  /** In your chair, which counts as on foot: a step stands you up. */
  isSeated = false;
  /** On a tour or on TV: the camera glides, and never stands quite still. */
  isCalm = false;
  private turns = 1;
  /** Whom the overview follows. */
  follow?: () => Vector3 | undefined;
  private readonly controls: MapControls;
  private readonly over = new PerspectiveCamera(OVER_FOV, 1, 0.05, 160);
  private readonly keys = new Set<string>();
  private readonly at = new Vector3(0, EYE_Y, 2);
  yaw = 0;
  private pitch = 0;
  private path: Point[] = [];
  /** A quick step towards someone, for as long as it lasts. */
  private lunge?: { to: Point; left: number };
  private stride = 0;
  /** You put a foot down since the last frame. */
  hasStepped = false;
  private flight?: { from: Vector3; turn: Quaternion; fov: number; t: number };
  private goal?: { target: Vector3; far: number; from?: Vector3 };
  private readonly covered = { now: new Vector2(), to: new Vector2() };
  private size = { width: 1, height: 1 };

  constructor(
    canvas: HTMLElement,
    private readonly isStill: boolean,
  ) {
    this.controls = new MapControls(this.over, canvas);
    Object.assign(this.controls, {
      enableDamping: !isStill,
      dampingFactor: 0.09,
      minDistance: 4.5,
      minPolarAngle: 0.25,
      maxPolarAngle: 1.32,
      minAzimuthAngle: -0.75,
      maxAzimuthAngle: 0.75,
      zoomToCursor: true,
    });
    this.controls.addEventListener('start', () => {
      this.goal = undefined;
      this.follow = undefined;
    });
  }

  resize(width: number, height: number): void {
    const isFirst: boolean = this.size.width === 1;
    this.size = { width, height };
    for (const camera of [this.camera, this.over]) camera.aspect = width / height;
    this.over.updateProjectionMatrix();
    this.controls.maxDistance = this.fit() * 1.15;
    if (!isFirst) return;
    this.lookOver();
    this.arrive();
  }

  /** What a panel covers, at the right and at the bottom: what you look at is in the middle of the rest. */
  cover(right: number, bottom: number): void {
    this.covered.to.set(right, bottom);
  }

  /** The whole floor; on a narrow screen, your own desk and what is round it. */
  lookOver(): void {
    this.follow = undefined;
    const isTall: boolean = this.size.width < this.size.height;
    const target: Vector3 = isTall ? new Vector3(-1.2, 0, 1.6) : new Vector3(0.1, 0, 0.35);
    this.goal = { target, far: isTall ? min(30, this.fit()) : this.fit(), from: FROM };
  }

  lookAt({ x, y, z }: Point & { y?: number }, far: number, isRoom = false, isLeft = false): void {
    this.turns *= -1;
    const target = new Vector3(x, y ?? (isRoom ? 0.9 : 0.6), z);
    this.goal = { target, far, from: isLeft ? FROM_RIGHT : isRoom ? FROM_ROOM : undefined };
  }

  /** Goes down to the floor, close to `near` or to what the overview looks at. */
  walk(near?: Point): void {
    const { x, z }: Point = near ?? this.controls.target;
    const start: Point = near ? standNear({ x, z: z + 1.6 }) : standNear({ x, z: z + 1.2 });
    this.at.set(start.x, EYE_Y, start.z);
    this.yaw = near ? Math.atan2(start.x - x, start.z - z) : 0;
    this.pitch = near ? -0.12 : -0.05;
    this.fly();
    this.isWalking = true;
    this.controls.enabled = false;
  }

  sit({ x, z }: Point): void {
    this.fly();
    this.at.set(x, SEAT_Y, z);
    this.yaw = 0;
    this.pitch = SEAT_PITCH;
    this.path = [];
    this.keys.clear();
    this.isWalking = true;
    this.isSeated = true;
    this.controls.enabled = false;
  }

  /** Up, and beside the chair. */
  stand(): void {
    if (!this.isSeated) return;
    this.fly();
    const { x, z }: Point = standNear({ x: this.at.x + 0.8, z: this.at.z + 0.2 });
    this.at.set(x, EYE_Y, z);
    this.pitch = -0.05;
    this.isSeated = false;
  }

  /** Back up, over where you stood. */
  rise(): void {
    this.fly();
    this.isSeated = false;
    this.isWalking = false;
    this.controls.enabled = true;
    this.keys.clear();
    this.path = [];
    this.lookOver();
    this.arrive();
  }

  walkTo(point: Point): void {
    this.path = pathBetween(this.at, standNear(point)).slice(0, -1);
    if (!this.path.length) this.path = [standNear(point)];
  }

  turn(dx: number, dy: number): void {
    this.yaw -= dx * 0.0032;
    this.pitch = MathUtils.clamp(this.pitch - dy * 0.0032, -1.1, 0.8);
  }

  press(code: string, isDown: boolean): boolean {
    if (!this.isWalking || (!WALK_KEYS[code] && !code.startsWith('Shift'))) return false;
    if (isDown) this.keys.add(code);
    else this.keys.delete(code);
    if (isDown && WALK_KEYS[code]) this.path = [];
    const [forward, right] = WALK_KEYS[code] ?? [0, 0];
    if (isDown && (forward || right)) this.stand();

    return true;
  }

  /** Closes in on someone within `seconds`, as far as an arm. */
  lungeAt(to: Point, seconds: number): void {
    if (this.isWalking && !this.isSeated && !this.isStill) this.lunge = { to, left: seconds };
  }

  release(): void {
    this.keys.clear();
  }

  get feet(): Point | undefined {
    return this.isWalking ? this.at : undefined;
  }

  update(dt: number): void {
    if (this.isWalking) this.stepOn(dt);
    else this.hover(dt);
    this.offset(dt);
  }

  dispose(): void {
    this.controls.dispose();
  }

  private hover(dt: number): void {
    const followed: Vector3 | undefined = this.follow?.();
    if (followed && this.goal) this.goal.target.set(followed.x, 0.7, followed.z);
    else if (followed)
      this.goal = { target: followed.clone(), far: this.over.position.distanceTo(followed) };
    const { target } = this.controls;
    if (this.goal) {
      const ease: number = this.isStill ? 1 : 1 - exp(-dt * (this.isCalm ? 1.5 : 3.4));
      const offset: Vector3 = this.over.position.clone().sub(target);
      const far: number = MathUtils.lerp(offset.length(), this.goal.far, ease);
      const from: Vector3 = offset.normalize();
      if (this.goal.from) from.lerp(this.goal.from, ease).normalize();
      target.lerp(this.goal.target, ease);
      this.over.position.copy(target).addScaledVector(from, far);
      if (
        !followed &&
        target.distanceTo(this.goal.target) < 0.01 &&
        Math.abs(far - this.goal.far) < 0.02
      )
        this.goal = undefined;
    }
    if (this.isCalm && !this.isStill) {
      const offset: Vector3 = this.over.position.clone().sub(target);
      this.over.position.copy(target).add(offset.applyAxisAngle(UP, this.turns * DRIFT_S * dt));
    }
    const { x, z } = target;
    target.x = MathUtils.clamp(x, -WIDTH / 2, WIDTH / 2);
    target.z = MathUtils.clamp(z, -DEPTH / 2, DEPTH / 2);
    this.over.position.x += target.x - x;
    this.over.position.z += target.z - z;
    this.controls.update(dt);
    this.camera.position.copy(this.over.position);
    this.camera.quaternion.copy(this.over.quaternion);
    this.camera.fov = OVER_FOV;
    this.blend(dt);
  }

  private stepOn(dt: number): void {
    const isFast: boolean = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    let [forward, right, turn] = [0, 0, 0];
    for (const key of this.keys) {
      const [f, r, t] = WALK_KEYS[key] ?? [0, 0, 0];
      forward += f;
      right += r;
      turn += t;
    }
    this.yaw += turn * TURN_S * dt;
    if (this.isSeated) {
      this.hasStepped = false;
      this.camera.position.copy(this.at);
      this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      this.camera.fov = WALK_FOV;
      this.blend(dt);
      return;
    }
    const { x, z } = this.at;
    const by: number = STEP_S * (isFast ? 1.9 : 1) * dt;
    let next: Point = { x, z };
    if (forward || right) {
      const share: number = by / Math.hypot(forward, right);
      next = slide(this.at, {
        x: (-sin(this.yaw) * forward + cos(this.yaw) * right) * share,
        z: (-cos(this.yaw) * forward - sin(this.yaw) * right) * share,
      });
    } else if (this.path.length) {
      const [to] = this.path as [Point];
      const far: number = Math.hypot(to.x - x, to.z - z);
      if (far <= by || this.isStill) {
        this.path.shift();
        next = to;
      } else next = { x: x + ((to.x - x) / far) * by, z: z + ((to.z - z) / far) * by };
    }
    if (this.lunge) {
      const { to, left } = this.lunge;
      const [dx, dz] = [to.x - next.x, to.z - next.z];
      const far: number = Math.hypot(dx, dz);
      const share: number = (Math.max(0, far - ARM_M) / (far || 1)) * Math.min(1, dt / left);
      next = slide(next, { x: dx * share, z: dz * share });
      this.lunge.left -= dt;
      if (this.lunge.left <= 0) this.lunge = undefined;
    }
    const steps: number = Math.floor(this.stride / 0.62);
    this.stride += Math.hypot(next.x - x, next.z - z);
    this.hasStepped = Math.floor(this.stride / 0.62) !== steps;
    this.at.set(next.x, EYE_Y, next.z);
    const bob: number = this.isStill ? 0 : sin((this.stride / 0.62) * PI) * 0.014;
    this.camera.position.set(next.x, EYE_Y + bob, next.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.fov = WALK_FOV;
    this.blend(dt);
  }

  private fly(): void {
    if (this.isStill) return;
    const { position, quaternion, fov } = this.camera;
    this.flight = { from: position.clone(), turn: quaternion.clone(), fov, t: 0 };
  }

  private blend(dt: number): void {
    const { flight, camera } = this;
    if (!flight) return;
    flight.t += dt / FLIGHT_S;
    if (flight.t >= 1) {
      this.flight = undefined;
      return;
    }
    const share: number = smooth(flight.t);
    camera.position.lerpVectors(flight.from, camera.position.clone(), share);
    camera.quaternion.slerpQuaternions(flight.turn, camera.quaternion.clone(), share);
    camera.fov = MathUtils.lerp(flight.fov, camera.fov, share);
  }

  private offset(dt: number): void {
    // NOTE: the nearer it starts to draw, the worse it tells apart what lies flat on something else,
    // and that flickers. From above nothing is near.
    this.camera.near = this.isWalking || this.flight ? 0.08 : 1;
    const { width, height } = this.size;
    const { now, to } = this.covered;
    now.lerp(to, this.isStill ? 1 : 1 - exp(-dt * 7));
    this.camera.setViewOffset(width, height, now.x / 2, now.y / 2, width, height);
  }

  /** At its goal at once. */
  private arrive(): void {
    if (!this.goal) return;
    const { target, far } = this.goal;
    this.controls.target.copy(target);
    this.over.position.copy(target).addScaledVector(FROM, far);
    this.goal = undefined;
  }

  /** How far away the whole floor just fits. */
  private fit(): number {
    const camera = new PerspectiveCamera(OVER_FOV, this.size.width / this.size.height, 0.1, 400);
    const corners: Vector3[] = [-1, 1].flatMap((x) =>
      [-1, 1].flatMap((z) =>
        [-0.4, z < 0 ? 3 : 0.3].map(
          (y) => new Vector3((x * (WIDTH + 1)) / 2, y, (z * (DEPTH + 1)) / 2),
        ),
      ),
    );
    // The wall of numbers, and the end of the drive.
    for (const x of [-4.5, 4.5]) corners.push(new Vector3(x, 4.8, -DEPTH / 2));
    corners.push(new Vector3(WIDTH / 2, -0.6, DEPTH / 2 + 3.6));
    let [near, far] = [5, 300];
    for (let i = 0; i < 24; i += 1) {
      const middle: number = (near + far) / 2;
      camera.position.copy(FROM).multiplyScalar(middle);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      const isIn: boolean = corners.every((corner) => {
        const { x, y } = corner.clone().project(camera);
        return max(Math.abs(x) / 0.97, y / 0.8, -y / 0.9) < 1;
      });
      if (isIn) far = middle;
      else near = middle;
    }

    return far;
  }
}
