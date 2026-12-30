// The trophies on the cabinet, made here and not in Blender: they come and go with what is earned.
import {
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  Shape,
  TorusGeometry,
  Vector2,
  type BufferGeometry,
  type Texture,
} from 'three';
import { placesOf } from './floor';
import type { Honour } from './honours';

const lathe = (points: [radius: number, y: number][]): BufferGeometry =>
  new LatheGeometry(
    points.map(([x, y]) => new Vector2(x, y)),
    40,
  );

const FOOT: [number, number][] = [
  [0, 0],
  [0.11, 0],
  [0.11, 0.025],
  [0.05, 0.05],
  [0.022, 0.09],
];

/** A cup with two ears: tickets shipped. */
function cup(): BufferGeometry[] {
  const ear = (side: number): BufferGeometry =>
    new TorusGeometry(0.075, 0.014, 10, 24).scale(0.8, 1, 1).translate(side * 0.155, 0.31, 0);

  return [
    lathe([
      ...FOOT,
      [0.022, 0.15],
      [0.05, 0.18],
      [0.12, 0.24],
      [0.155, 0.32],
      [0.165, 0.42],
      [0.15, 0.42],
      [0.135, 0.32],
      [0, 0.22],
    ]),
    ear(-1),
    ear(1),
  ];
}

/** A star: the fastest ticket. */
function star(): BufferGeometry[] {
  const shape = new Shape();
  for (let i = 0; i <= 10; i += 1) {
    const [angle, far] = [(i / 10) * Math.PI * 2 + Math.PI / 2, i % 2 ? 0.075 : 0.165];
    const [x, y] = [Math.cos(angle) * far, Math.sin(angle) * far];
    if (i) shape.lineTo(x, y);
    else shape.moveTo(x, y);
  }
  const bevel = { bevelSize: 0.012, bevelThickness: 0.014, bevelSegments: 3 };

  return [
    lathe([...FOOT, [0.018, 0.2], [0, 0.2]]),
    new ExtrudeGeometry(shape, { depth: 0.03, ...bevel }).translate(0, 0.32, -0.015),
  ];
}

/** A clear stone: a week in which no run failed. */
const stone = (): BufferGeometry[] => [
  lathe([...FOOT, [0.05, 0.12], [0, 0.12]]),
  new OctahedronGeometry(0.15).scale(0.8, 1.15, 0.8).translate(0, 0.29, 0),
];

const COLORS = ['#e8b23a', '#d9dde4', '#7fd0e6'];

export class Cups {
  readonly root = new Group();
  private readonly looks: MeshStandardMaterial[];

  constructor(light: Texture) {
    this.looks = [cup, star, stone].map((make, i) => {
      const material = new MeshStandardMaterial({ envMap: light, transparent: true });
      const place = placesOf('trophy')[i];
      for (const geometry of make()) {
        const mesh = new Mesh(geometry, material);
        if (place) mesh.position.set(place.x, place.y, place.z);
        mesh.castShadow = true;
        this.root.add(mesh);
      }

      return material;
    });
  }

  /** What is not earned yet is only a pale shape of what it will be. */
  set(honours: readonly Honour[]): void {
    honours.forEach(({ isEarned }, i) => {
      const look: MeshStandardMaterial | undefined = this.looks[i];
      look?.color.set(isEarned ? COLORS[i]! : '#cfc6ba');
      if (look)
        Object.assign(look, {
          metalness: isEarned ? 0.85 : 0,
          roughness: isEarned ? 0.2 : 0.9,
          opacity: isEarned ? 1 : 0.35,
        });
    });
  }

  set brightness(value: number) {
    for (const look of this.looks) look.envMapIntensity = value * 1.6;
  }
}
