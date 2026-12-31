// The people: a skeleton of plain nodes for each, posed by small functions of time, and all of them
// drawn together, part by part. Nothing here knows what forge is.
import {
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Vector3,
  type Group,
  type Scene,
  type Texture,
} from 'three';
import type { Look } from './looks';

const MOST = 80;
const HIP_Y = 0.62;

/** Angles in radians. Along x, less is forwards; arms open to their own side with more z. */
interface Pose {
  hipsY: number;
  hipsX: number;
  lean: number;
  sway: number;
  twist: number;
  nod: number;
  turn: number;
  tilt: number;
  armL: number;
  armR: number;
  outL: number;
  outR: number;
  elbowL: number;
  elbowR: number;
  inL: number;
  inR: number;
  thighL: number;
  thighR: number;
  kneeL: number;
  kneeR: number;
  footL: number;
  footR: number;
}

const STAND: Pose = {
  hipsY: HIP_Y,
  hipsX: 0,
  lean: 0,
  sway: 0,
  twist: 0,
  nod: 0,
  turn: 0,
  tilt: 0,
  armL: 0.04,
  armR: 0.04,
  outL: 0.13,
  outR: 0.13,
  elbowL: -0.2,
  elbowR: -0.2,
  inL: 0,
  inR: 0,
  thighL: 0,
  thighR: 0,
  kneeL: 0,
  kneeR: 0,
  footL: 0,
  footR: 0,
};
const JOINTS = Object.keys(STAND) as (keyof Pose)[];

export type Gesture =
  | 'stand'
  | 'walk'
  | 'type'
  | 'read'
  | 'search'
  | 'think'
  | 'watch'
  | 'puzzled'
  | 'report'
  | 'hail'
  | 'queue'
  | 'hand'
  | 'coffee'
  | 'sip'
  | 'lounge'
  | 'tablet'
  | 'wave'
  | 'hurry'
  | 'cheer'
  | 'cheerSeated'
  | 'peek'
  | 'flinch'
  | 'flinchSeated'
  | 'sweep';

export type Holding = 'folder' | 'mug' | 'tablet' | 'crate' | 'broom' | undefined;
/** Where a broom's bristles touch the floor, from the bone that holds it. */
const BRISTLES = new Vector3(0, -0.77, 0.245);

const { sin, cos, PI, max, min, abs } = Math;
/** A slow wander between -1 and 1 that never quite repeats. */
const drift = (t: number, seed: number): number =>
  (sin(t * 0.37 + seed) + sin(t * 0.83 + seed * 2.1) * 0.6 + sin(t * 1.71 + seed * 0.7) * 0.25) /
  1.85;
/** 0 most of the time, and up to 1 for a moment every `every` seconds. */
const now = (t: number, seed: number, every: number, lasts: number): number => {
  const at: number = (t + seed * 3.7) % every;

  return at < lasts ? sin((at / lasts) * PI) ** 0.6 : 0;
};

/** At the desk: now and then a sip of coffee. Its seconds, or nothing between two. */
const SIP_EVERY_S = 38;
const SIP_S = 3.6;
export const sipOf = (t: number, seed: number): number | undefined => {
  const at: number = (t + seed * 3.7) % SIP_EVERY_S;

  return at < SIP_S ? at : undefined;
};
/** Up to the mouth, a moment there, and down. */
const lift = (at = 0): number => sin((max(0, min(SIP_S, at)) / SIP_S) * PI) ** 0.7;

const seated = (hipsY: number): Partial<Pose> => ({
  hipsY,
  thighL: -1.5,
  thighR: -1.5,
  kneeL: 1.45,
  kneeR: 1.45,
});

/** Out to the sides, as a raised arm close by would be inside the hair. */
const ARMS_UP = (t: number, s: number): Partial<Pose> => ({
  nod: -0.16,
  sway: sin(t * 6.5 + s) * 0.05,
  armL: -2.75,
  armR: -2.75,
  outL: 0.55 + sin(t * 13 + s) * 0.14,
  outR: 0.55 - sin(t * 13 + s) * 0.14,
  elbowL: -0.25,
  elbowR: -0.25,
});

type Mover = (t: number, seed: number, seat: number, pace: number) => Partial<Pose>;

const POSES: Record<Gesture, Mover> = {
  stand: (t, s) => {
    const shift: number = drift(t * 0.6, s);
    return {
      hipsX: shift * 0.022,
      sway: -shift * 0.05,
      turn: drift(t * 0.8, s + 5) * 0.5,
      nod: drift(t, s + 2) * 0.07,
      thighL: -max(0, shift) * 0.12,
      kneeL: max(0, shift) * 0.22,
      thighR: -max(0, -shift) * 0.12,
      kneeR: max(0, -shift) * 0.22,
      lean: sin(t * 1.9 + s) * 0.008,
    };
  },
  walk: (_, s, __, pace) => {
    const swing: number = sin(pace);
    return {
      hipsY: HIP_Y - 0.012 + abs(cos(pace)) * 0.03,
      hipsX: cos(pace) * 0.012,
      lean: 0.07,
      twist: swing * 0.09,
      turn: -swing * 0.06 + sin(s) * 0.03,
      thighL: -swing * 0.5,
      thighR: swing * 0.5,
      kneeL: max(0, cos(pace)) * 0.85 + 0.06,
      kneeR: max(0, -cos(pace)) * 0.85 + 0.06,
      footL: swing * 0.25,
      footR: -swing * 0.25,
      armL: swing * 0.6,
      armR: -swing * 0.6,
      elbowL: -0.5 - max(0, -swing) * 0.3,
      elbowR: -0.5 - max(0, swing) * 0.3,
    };
  },
  type: (t, s, seat) => {
    // In bursts, as people type.
    const burst: number = drift(t * 1.3, s) > -0.35 ? 1 : 0.12;
    return {
      ...seated(seat),
      lean: 0.12 + drift(t * 0.5, s) * 0.03,
      nod: 0.08 + sin(t * 3.1 + s) * 0.012 * burst,
      turn: drift(t * 1.1, s + 1) * 0.14,
      armL: -0.62 + sin(t * 17 + s) * 0.03 * burst,
      armR: -0.62 + sin(t * 19 + s * 2) * 0.03 * burst,
      outL: 0.12,
      outR: 0.12,
      elbowL: -1.02 + sin(t * 21 + s) * 0.07 * burst,
      elbowR: -1.02 + sin(t * 18 + s * 3) * 0.07 * burst,
      inL: 0.25,
      inR: 0.25,
    };
  },
  read: (t, s, seat) => ({
    ...seated(seat),
    lean: 0.2 + drift(t * 0.4, s) * 0.03,
    // Line by line.
    turn: ((t * 0.42 + s) % 1) * 0.26 - 0.13,
    nod: 0.1 + (((t * 0.42 + s) / 7) % 1) * 0.12,
    armL: -0.85,
    outL: 0.2,
    elbowL: -1.95,
    inL: 0.5,
    armR: -0.66,
    outR: 0.2,
    elbowR: -0.95 + now(t, s, 2.4, 0.4) * 0.07,
  }),
  search: (t, s, seat) => ({
    ...seated(seat),
    lean: 0.36 + sin(t * 0.9 + s) * 0.03,
    turn: sin(t * 1.5 + s) * 0.24,
    nod: -0.1 + sin(t * 0.7 + s) * 0.06,
    armL: -0.7,
    elbowL: -1.0,
    inL: 0.2,
    armR: -0.72 + sin(t * 2.2) * 0.03,
    elbowR: -0.9 + sin(t * 3.4) * 0.05,
    outR: 0.24 + sin(t * 1.5) * 0.05,
  }),
  think: (t, s, seat) => ({
    ...seated(seat),
    lean: -0.1 + drift(t * 0.5, s) * 0.03,
    nod: -0.16 + drift(t * 0.7, s) * 0.07,
    turn: 0.22 + drift(t * 0.5, s + 3) * 0.24,
    tilt: 0.1,
    // A hand at the chin, the other under the elbow.
    armR: -0.86,
    elbowR: -2.2 + sin(t * 2.2 + s) * 0.03,
    outR: 0.04,
    inR: 0.42,
    armL: -0.45,
    elbowL: -1.5,
    outL: 0.0,
    inL: 0.75,
    kneeR: 1.25,
  }),
  watch: (t, s, seat) => ({
    ...seated(seat),
    lean: -0.13 + drift(t * 0.4, s) * 0.02,
    nod: 0.03,
    turn: drift(t * 0.7, s) * 0.12,
    // Hands on the knees until the command ends; a foot taps.
    armL: -0.36,
    elbowL: -0.72,
    inL: 0.12,
    outL: 0.16,
    armR: -0.36,
    elbowR: -0.72 + now(t, s, 5, 0.5) * -0.2,
    inR: 0.12,
    outR: 0.16,
    footL: max(0, sin(t * 7 + s)) * -0.22,
  }),
  puzzled: (t, s, seat) => ({
    ...seated(seat),
    lean: 0.26,
    nod: 0.34,
    turn: sin(t * 2.4) * 0.12,
    armL: -1.18,
    elbowL: -2.05,
    inL: 0.45,
    armR: -1.18,
    elbowR: -2.05,
    inR: 0.45,
    sway: sin(t * 0.8 + s) * 0.03,
  }),
  report: (t, s, seat) => ({
    ...seated(seat),
    // Turned to who stands beside the desk.
    lean: -0.02,
    twist: -0.42,
    turn: -0.6 + drift(t, s) * 0.06,
    nod: -0.12 + max(0, sin(t * 4.2)) * 0.12,
    armL: -0.5,
    elbowL: -0.9,
    armR: -0.4,
    elbowR: -1.0 + sin(t * 2) * 0.1,
    outR: 0.3,
  }),
  hail: (t, s, seat) => ({
    ...seated(seat),
    // A hand up: this one is stuck, and needs someone.
    lean: -0.03,
    nod: -0.1,
    turn: drift(t * 0.7, s) * 0.5,
    armR: -2.95 + sin(t * 5) * 0.05,
    // Out to the side: a raised arm close by would be inside the hair.
    outR: 0.52 + sin(t * 5) * 0.16,
    elbowR: -0.18 - (sin(t * 5) + 1) * 0.1,
    armL: -0.7,
    elbowL: -1.1,
    inL: 0.5,
  }),
  queue: (t, s) => {
    const shift: number = drift(t * 0.7, s);
    const look: number = now(t, s, 13, 2.4);
    return {
      hipsX: shift * 0.026,
      sway: -shift * 0.055,
      lean: -0.03,
      turn: drift(t * 0.6, s + 9) * 0.3 * (1 - look),
      nod: look * 0.4 + 0.03,
      thighL: -max(0, shift) * 0.16,
      kneeL: max(0, shift) * 0.3,
      footL: now(t, s + 2, 9, 2.5) * max(0, sin(t * 9)) * -0.25,
      armL: -0.56,
      armR: -0.56,
      outL: 0.02,
      outR: 0.02,
      elbowL: -1.2 - look * 0.2,
      elbowR: -1.2 - look * 0.2,
      inL: 0.4,
      inR: 0.4,
    };
  },
  hand: (t) => ({
    lean: 0.12,
    nod: 0.1 + max(0, sin(t * 3.6)) * 0.08,
    turn: sin(t * 1.3) * 0.08,
    armL: -1.0 + sin(t * 2) * 0.05,
    armR: -1.0 + sin(t * 2) * 0.05,
    outL: 0,
    outR: 0,
    elbowL: -0.7,
    elbowR: -0.7,
    inL: 0.32,
    inR: 0.32,
  }),
  coffee: (t, s) => {
    const sip: number = now(t, s, 7, 1.9);
    const shift: number = drift(t * 0.5, s);
    return {
      hipsX: shift * 0.022,
      sway: -shift * 0.045,
      turn: drift(t * 0.7, s + 4) * 0.55 * (1 - sip),
      nod: -sip * 0.2 + 0.02,
      armR: -0.5 - sip * 0.55,
      elbowR: -1.5 - sip * 0.75,
      outR: 0.1,
      inR: 0.15 + sip * 0.35,
      armL: 0.06,
      elbowL: -0.35,
      thighL: -max(0, shift) * 0.14,
      kneeL: max(0, shift) * 0.26,
    };
  },
  // One hand stays on the keys.
  sip: (t, s, seat) => {
    const up: number = lift(sipOf(t, s));
    return {
      ...seated(seat),
      lean: 0.04 - up * 0.08,
      nod: 0.04 - up * 0.22,
      armL: -0.62,
      outL: 0.12,
      elbowL: -1.02,
      inL: 0.25,
      armR: -0.5 - up * 0.55,
      outR: 0.1,
      elbowR: -1.3 - up * 0.95,
      inR: 0.15 + up * 0.35,
    };
  },
  lounge: (t, s, seat) => ({
    ...seated(seat),
    lean: -0.24,
    nod: 0.22 + drift(t * 0.4, s) * 0.08,
    turn: drift(t * 0.5, s) * 0.3,
    thighR: -1.62,
    kneeR: 1.1 + sin(t * 1.4 + s) * 0.08,
    kneeL: 1.3,
    armL: -0.5,
    armR: -0.5,
    elbowL: -1.35,
    elbowR: -1.35,
    inL: 0.35,
    inR: 0.35,
  }),
  tablet: (t, s, seat) => ({
    ...seated(seat),
    lean: 0.03 + drift(t * 0.4, s) * 0.04,
    nod: 0.24 - now(t, s, 11, 3) * 0.3,
    turn: drift(t * 0.6, s) * 0.12 + now(t, s, 11, 3) * sin(s * 5) * 0.7,
    armL: -0.62,
    elbowL: -1.25,
    inL: 0.45,
    armR: -0.62 + now(t, s + 1, 3.1, 0.5) * 0.06,
    elbowR: -1.25 + now(t, s + 1, 3.1, 0.5) * 0.12,
    inR: 0.45,
  }),
  wave: (t) => ({
    turn: 0,
    nod: -0.08,
    armR: -2.6,
    outR: 0.58 + sin(t * 9) * 0.2,
    elbowR: -0.5,
    armL: 0.05,
    sway: 0.03,
  }),
  hurry: (t, s, seat) => ({
    ...seated(seat),
    // Bent over the keys, and hammering at them.
    hipsY: seat + abs(sin(t * 11)) * 0.012,
    lean: 0.3 + sin(t * 11) * 0.03,
    nod: 0.02 + sin(t * 22) * 0.05,
    turn: sin(t * 5 + s) * 0.12,
    armL: -0.72 + sin(t * 24) * 0.16,
    armR: -0.72 - sin(t * 24) * 0.16,
    outL: 0.16,
    outR: 0.16,
    elbowL: -0.95 + sin(t * 24) * 0.42,
    elbowR: -0.95 - sin(t * 24) * 0.42,
    inL: 0.22,
    inR: 0.22,
    footL: max(0, sin(t * 16)) * -0.25,
    footR: max(0, -sin(t * 16)) * -0.25,
  }),
  cheer: (t, s) => {
    const hop: number = abs(sin(t * 6.5 + s));
    return {
      ...ARMS_UP(t, s),
      hipsY: HIP_Y - 0.03 + hop * 0.1,
      thighL: -(1 - hop) * 0.25,
      thighR: -(1 - hop) * 0.25,
      kneeL: (1 - hop) * 0.45,
      kneeR: (1 - hop) * 0.45,
    };
  },
  cheerSeated: (t, s, seat) => ({ ...seated(seat), ...ARMS_UP(t, s) }),
  sweep: (t) => SWEEP(t),
  // Caught: the hands hang over the keys, and only the head and the shoulders go round (see `over`).
  peek: (_, __, seat) => ({
    ...seated(seat),
    lean: 0.02,
    nod: -0.04,
    armL: -0.5,
    armR: -0.5,
    outL: 0.12,
    outR: 0.12,
    elbowL: -1.15,
    elbowR: -1.15,
    inL: 0.25,
    inR: 0.25,
  }),
  flinch: (t) => ({
    ...GUARD(t),
    thighL: -0.2,
    kneeL: 0.35,
    thighR: -0.2,
    kneeR: 0.35,
    hipsY: 0.585,
  }),
  flinchSeated: (t, _, seat) => ({ ...seated(seat), ...GUARD(t) }),
};

/** Both arms up before the face, and shaking a little: this one was slapped before. */
const GUARD = (t: number): Partial<Pose> => ({
  lean: -0.16,
  sway: sin(t * 34) * 0.014,
  nod: 0.1,
  armL: -1.55,
  armR: -1.45,
  outL: 0.2,
  outR: 0.2,
  elbowL: -1.35 + sin(t * 31) * 0.03,
  elbowR: -1.45 - sin(t * 31) * 0.03,
  inL: 0.75,
  inR: 0.75,
});

/** Both hands on the broom, which swings from side to side. */
const SWEEP = (t: number): Partial<Pose> => ({
  lean: 0.1,
  twist: sin(t * 5.5) * 0.26,
  nod: 0.24,
  turn: -sin(t * 5.5) * 0.14,
  armL: -0.72,
  elbowL: -1.0,
  outL: 0,
  inL: 0.95,
  armR: -0.42,
  elbowR: -0.7,
  outR: 0,
  inR: 0.95,
});

/** How arms carry something while their owner walks. */
const CARRY: Partial<Pose> = {
  armL: -0.6,
  armR: -0.6,
  outL: 0.02,
  outR: 0.02,
  elbowL: -1.15,
  elbowR: -1.15,
  inL: 0.4,
  inR: 0.4,
};

type Bone =
  | 'hips'
  | 'torso'
  | 'head'
  | 'eyes'
  | 'brows'
  | 'upperArmL'
  | 'upperArmR'
  | 'foreArmL'
  | 'foreArmR'
  | 'handL'
  | 'handR'
  | 'thighL'
  | 'thighR'
  | 'shinL'
  | 'shinR'
  | 'footL'
  | 'footR'
  | 'glasses'
  | 'mouth'
  /** Under a hat, where hair lies flat. */
  | 'scalp'
  | 'hat'
  | 'held';

const SKELETON: [bone: Bone, parent: Bone | undefined, x: number, y: number, z: number][] = [
  ['hips', undefined, 0, HIP_Y, 0],
  ['torso', 'hips', 0, 0.08, 0],
  ['head', 'torso', 0, 0.4, 0],
  ['eyes', 'head', 0, 0.2, 0.012],
  ['brows', 'head', 0, 0.258, 0.008],
  ['glasses', 'head', 0, 0.2, 0.006],
  ['mouth', 'head', 0, 0.098, 0.004],
  ['scalp', 'head', 0, 0.022, 0],
  ['hat', 'head', 0, 0, 0],
  ['upperArmL', 'torso', 0.186, 0.315, 0],
  ['upperArmR', 'torso', -0.186, 0.315, 0],
  ['foreArmL', 'upperArmL', 0, -0.19, 0],
  ['foreArmR', 'upperArmR', 0, -0.19, 0],
  ['handL', 'foreArmL', 0, -0.17, 0],
  ['handR', 'foreArmR', 0, -0.17, 0],
  ['thighL', 'hips', 0.076, 0, 0],
  ['thighR', 'hips', -0.076, 0, 0],
  ['shinL', 'thighL', 0, -0.265, 0],
  ['shinR', 'thighR', 0, -0.265, 0],
  ['footL', 'shinL', 0, -0.255, 0],
  ['footR', 'shinR', 0, -0.255, 0],
  ['held', 'torso', 0, 0.12, 0.3],
];

type Tint = [part: string, bone: Bone, color: string];

const WORN_ON: Partial<Record<string, Bone>> = {
  glasses: 'glasses',
  headphones: 'head',
  cap: 'hat',
  helmet: 'hat',
  beard: 'head',
};

function partsOf(look: Look): Tint[] {
  const sleeve: string = look.isRolled ? look.skin : look.shirt;
  const dark = `#${new Color(look.skin).multiplyScalar(0.42).getHexString()}`;

  return [
    ['head', 'head', look.skin],
    [look.hairStyle, look.isHatted ? 'scalp' : 'head', look.hair],
    ['eyes', 'eyes', '#26272c'],
    ['glints', 'eyes', '#ffffff'],
    ['brows', 'brows', look.hair],
    ['smile', 'mouth', dark],
    ['hips', 'hips', look.trousers],
    ['torso', 'torso', look.shirt],
    ['upperArm', 'upperArmL', look.shirt],
    ['upperArm', 'upperArmR', look.shirt],
    ['foreArm', 'foreArmL', sleeve],
    ['foreArm', 'foreArmR', sleeve],
    ['hand', 'handL', look.skin],
    ['hand', 'handR', look.skin],
    ['thigh', 'thighL', look.trousers],
    ['thigh', 'thighR', look.trousers],
    ['shin', 'shinL', look.trousers],
    ['shin', 'shinR', look.trousers],
    ['shoe', 'footL', look.shoes],
    ['shoe', 'footR', look.shoes],
    ['sole', 'footL', '#ffffff'],
    ['sole', 'footR', '#ffffff'],
    ...look.wears.map(([part, color]): Tint => [part, WORN_ON[part] ?? 'torso', color]),
  ];
}

/** How long someone cries out after a slap, and how long it takes until they smile again. */
const OUCH_S = 0.9;
export const SULK_S = 20;

export class Person {
  readonly root = new Object3D();
  readonly bones = {} as Record<Bone, Object3D>;
  readonly parts: Tint[];
  gesture: Gesture = 'stand';
  holding: Holding;
  folder = '#4f86c6';
  /** The height of the hips when it sits. */
  seat = HIP_Y;
  /** A point it looks at instead of where its gesture does. */
  lookAt?: { x: number; y: number; z: number };
  /** How far round it looks over its shoulder in `peek`. */
  over = 0;
  isWalking = false;
  /** A foot came down since the last frame. */
  hasStepped = false;
  /** The broom began another stroke since the last frame. */
  hasSwept = false;
  /** The mug came to the mouth since the last frame. */
  hasSipped = false;
  private sips = 0;
  /** When a slap lands. */
  struck = -100;
  /** Which way it pushes: to its own left, and forward. */
  blow = { left: 0, ahead: 1 };
  private pose: Pose = { ...STAND };
  private pace: number;
  private stroke = 0;

  constructor(
    look: Look,
    readonly seed: number,
  ) {
    this.parts = partsOf(look);
    this.pace = seed;
    for (const [name, parent, x, y, z] of SKELETON) {
      const bone = new Object3D();
      bone.position.set(x, y, z);
      (parent ? this.bones[parent] : this.root).add(bone);
      this.bones[name] = bone;
    }
    this.bones.scalp.scale.set(0.97, 0.79, 0.97);
    // Nobody is quite as tall as the next.
    this.root.scale.setScalar(0.96 + ((seed * 7.3) % 1) * 0.09);
  }

  /** `walked` is how far it went since the last frame. */
  /** `clock` goes on even where `t` stands still: the face also tells without motion. */
  update(t: number, dt: number, walked: number, clock = t): void {
    const before: number = Math.floor(this.pace / PI);
    this.pace += (walked / 0.5) * PI;
    const isWalking: boolean = walked > 0.0004;
    this.isWalking = isWalking;
    this.hasStepped = isWalking && Math.floor(this.pace / PI) !== before;
    const stroke: number = Math.floor((t * 5.5) / (2 * PI));
    this.hasSwept = this.holding === 'broom' && stroke !== this.stroke;
    this.stroke = stroke;
    const isSipping: boolean = !isWalking && (this.gesture === 'coffee' || this.gesture === 'sip');
    const [every, late] = this.gesture === 'sip' ? [SIP_EVERY_S, 1] : [7, 0.4];
    const sips: number = isSipping ? Math.floor((t + this.seed * 3.7 - late) / every) : -1;
    this.hasSipped = isSipping && this.sips >= 0 && sips !== this.sips;
    this.sips = sips;
    const move: Mover = POSES[isWalking ? 'walk' : this.gesture];
    const isLaden: boolean = isWalking && !!this.holding && this.holding !== 'mug';
    const goal: Pose = {
      ...STAND,
      ...move(t, this.seed, this.seat, this.pace),
      ...(isLaden && (this.holding === 'broom' ? SWEEP(t) : CARRY)),
    };
    this.aim(goal, isWalking);
    const ease: number = 1 - Math.exp(-dt * (isWalking || this.gesture === 'hurry' ? 16 : 8));
    for (const joint of JOINTS) this.pose[joint] += (goal[joint] - this.pose[joint]) * ease;
    this.apply(t, clock);
  }

  private aim(goal: Pose, isWalking: boolean): void {
    if (this.gesture === 'peek') {
      goal.twist = max(-1.1, min(1.1, this.over * 0.42));
      goal.turn = max(-1.45, min(1.45, this.over - goal.twist));
      return;
    }
    if (!this.lookAt || isWalking) return;
    const { x, z } = this.root.position;
    const yaw: number = Math.atan2(this.lookAt.x - x, this.lookAt.z - z) - this.root.rotation.y;
    const turn: number = Math.atan2(sin(yaw), cos(yaw));
    // Further than this a neck does not go.
    if (abs(turn) > 1.9) return;
    goal.turn = max(-1.05, min(1.05, turn - goal.twist));
    goal.nod = -0.06;
  }

  private apply(t: number, clock: number): void {
    const { bones: b, pose: p } = this;
    b.hips.position.set(p.hipsX, p.hipsY, 0);
    b.torso.rotation.set(p.lean, p.twist, p.sway);
    b.head.rotation.set(p.nod - p.lean * 0.6, p.turn, p.tilt - p.sway * 0.6, 'YXZ');
    b.upperArmL.rotation.set(p.armL, 0, p.outL);
    b.upperArmR.rotation.set(p.armR, 0, -p.outR);
    // Turned about its own length first, so that a bent arm comes in front of the body.
    b.foreArmL.rotation.set(p.elbowL, 0, -p.inL, 'ZXY');
    b.foreArmR.rotation.set(p.elbowR, 0, p.inR, 'ZXY');
    b.thighL.rotation.set(p.thighL, 0, 0.04);
    b.thighR.rotation.set(p.thighR, 0, -0.04);
    b.shinL.rotation.x = p.kneeL;
    b.shinR.rotation.x = p.kneeR;
    b.footL.rotation.x = p.footL - (p.thighL + p.kneeL) * 0.9;
    b.footR.rotation.x = p.footR - (p.thighR + p.kneeR) * 0.9;
    const blink: number = now(t, this.seed, 3.4 + (this.seed % 2), 0.16);
    // Big eyes over the shoulder.
    const wide: number = this.gesture === 'peek' ? 1.28 : 1;
    b.eyes.scale.y = (1 - blink * 0.92) * wide;
    b.brows.position.y =
      0.258 +
      (this.gesture === 'puzzled' ? -0.012 : this.gesture === 'peek' ? 0.014 : 0) +
      drift(t, this.seed) * 0.003;
    this.sulk(clock - this.struck);
    this.jolt(t - this.struck);
    this.root.updateMatrixWorld(true);
  }

  /** First an open mouth, then the smile upside down. */
  private sulk(since: number): void {
    const { mouth, brows } = this.bones;
    const isOuch: boolean = since >= 0 && since < OUCH_S;
    const isSulking: boolean = since >= OUCH_S && since < SULK_S;
    const part: Tint | undefined = this.parts.find(([, bone]) => bone === 'mouth');
    if (part) part[0] = isOuch ? 'ouch' : 'smile';
    // Caught, and not amused: the smile goes flat.
    mouth.scale.y = /^(peek|flinch)/.test(this.gesture) ? 0.18 : 1;
    mouth.rotation.z = isSulking ? PI : 0;
    mouth.position.y = 0.098 + (isSulking ? 0.012 : 0);
    if (isOuch) brows.position.y += 0.014;
    else if (isSulking) brows.position.y -= 0.014;
  }

  /** The head goes with the blow and swings back, and a hat flies up. */
  private jolt(since: number): void {
    const { bones: b } = this;
    const isHit: boolean = since >= 0 && since < 1;
    const by: number = isHit ? Math.exp(-since * 5) * cos(since * 15) : 0;
    const { left, ahead } = this.blow;
    b.head.rotation.x += by * 0.6 * ahead;
    b.head.rotation.y += by * 0.7 * left;
    b.head.rotation.z -= by * 0.45 * left;
    b.torso.rotation.x += by * 0.26 * ahead;
    b.torso.rotation.z -= by * 0.16 * left;
    b.hips.position.y += max(0, by) * 0.05;
    b.hat.position.y = isHit ? max(0, sin((since / 0.45) * PI)) * (since < 0.45 ? 0.17 : 0) : 0;
    if (isHit && since < 0.4) b.eyes.scale.y = 0.12;
  }

  /** Where its broom touches the floor. */
  bristles(): Vector3 {
    return BRISTLES.clone().applyMatrix4(this.bones.held.matrixWorld);
  }

  /** What it holds, and the bone that carries it. */
  held(): Tint[] {
    if (this.holding === 'mug') return [['mug', 'handR', '#fbfaf7']];
    if (this.holding === 'tablet') return [['tablet', 'held', '#bcd7ea']];
    if (this.holding === 'broom')
      return THING_PARTS.broom.map(([part, color]): Tint => [part, 'held', color ?? '#ffffff']);
    if (this.holding === 'crate')
      return [
        ['crate', 'held', '#c99a66'],
        ['tape', 'held', '#efd9b0'],
      ];
    if (this.holding)
      return [
        ['folder', 'held', this.folder],
        ['paper', 'held', '#ffffff'],
      ];

    return [];
  }
}

const HELD_AT: Partial<Record<string, Matrix4>> = {
  mug: new Matrix4().makeRotationX(1.75).setPosition(0, -0.045, 0.075),
  folder: new Matrix4().makeRotationX(-0.5),
  paper: new Matrix4().makeRotationX(-0.5).setPosition(0, 0.008, 0.012),
  tablet: new Matrix4().makeRotationX(-0.75).setPosition(0, 0.03, 0.02),
  crate: new Matrix4().makeTranslation(0, -0.16, 0.1),
  tape: new Matrix4().makeTranslation(0, -0.16, 0.1),
};

export interface Thing {
  /** `folder` is a folder and its paper, `crate` a crate and its tape. */
  kind: 'folder' | 'crate' | 'broom';
  color: string;
  matrix: Matrix4;
}

const THING_PARTS: Record<Thing['kind'], [part: string, color?: string][]> = {
  folder: [['folder'], ['paper', '#ffffff']],
  crate: [['crate'], ['tape', '#efd9b0']],
  broom: [
    ['broom', '#d9a86c'],
    ['bristles', '#4f9a5b'],
  ],
};

/** Draws every person at once: a mesh for each part, with as many instances as are worn. */
export class Crowd {
  readonly people = new Set<Person>();
  /** What lies about: folders and crates, each a list of parts at one spot. */
  readonly things = new Map<string, Thing>();
  private readonly parts = new Map<string, InstancedMesh[]>();
  private readonly color = new Color();
  private readonly matrix = new Matrix4();
  private readonly held = new Matrix4();

  constructor(model: Group, scene: Scene, light: Texture) {
    for (const part of model.children) {
      part.updateMatrix();
      const meshes: InstancedMesh[] = [];
      part.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        const source = node.material as MeshStandardMaterial;
        const material = new MeshStandardMaterial({
          color: source.color,
          roughness: source.roughness,
          metalness: source.metalness,
          envMap: light,
        });
        const mesh = new InstancedMesh(node.geometry, material, MOST * 2);
        // The packed model keeps whole numbers, and their scale on the node.
        node.updateMatrix();
        mesh.userData.unpack =
          node === part ? node.matrix : part.matrix.clone().multiply(node.matrix);
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.count = 0;
        // Only what is modelled white takes a colour: lenses and straps keep their own.
        mesh.userData.isTinted = source.name === 'white';
        meshes.push(mesh);
        scene.add(mesh);
      });
      this.parts.set(part.name, meshes);
    }
  }

  set brightness(value: number) {
    for (const mesh of [...this.parts.values()].flat())
      (mesh.material as MeshStandardMaterial).envMapIntensity = value;
  }

  draw(): void {
    const meshes: InstancedMesh[] = [...this.parts.values()].flat();
    for (const mesh of meshes) mesh.count = 0;
    for (const person of this.people)
      for (const [part, bone, color] of [...person.parts, ...person.held()]) {
        const at: Matrix4 | undefined = HELD_AT[part];
        const { matrixWorld } = person.bones[bone];
        this.put(part, at ? this.held.multiplyMatrices(matrixWorld, at) : matrixWorld, color);
      }
    for (const { kind, matrix, color } of this.things.values())
      for (const [part, own] of THING_PARTS[kind]) this.put(part, matrix, own ?? color);
    for (const mesh of meshes) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private put(part: string, matrix: Matrix4, color: string): void {
    for (const mesh of this.parts.get(part) ?? []) {
      if (mesh.count >= MOST * 2) continue;
      const unpack = mesh.userData.unpack as Matrix4;
      mesh.setMatrixAt(mesh.count, this.matrix.multiplyMatrices(matrix, unpack));
      mesh.setColorAt(mesh.count, this.color.set(mesh.userData.isTinted ? color : '#ffffff'));
      mesh.count += 1;
    }
  }
}
