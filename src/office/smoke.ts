// Smoke out of the test machine while checks have failed: a few round puffs that rise, grow and fade.
import {
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
  SphereGeometry,
  type Scene,
  type Texture,
} from 'three';
import { placesOf } from './floor';

const PUFFS = 45;
const LASTS_S = 3.4;
const RISE_M = 1.9;
/** Three pipes stand on the machine, this far apart. */
const PIPES_M = 0.25;

export class Smoke {
  private readonly puffs: InstancedMesh;
  private readonly pose = new Object3D();
  private t = 0;
  /** 0 is none and 1 is all of it, so that it starts and stops slowly. */
  private strength = 0;

  constructor(scene: Scene, light: Texture) {
    const look = new MeshStandardMaterial({ color: '#858189', roughness: 1, envMap: light });
    this.puffs = new InstancedMesh(new SphereGeometry(0.13, 14, 10), look, PUFFS);
    this.puffs.frustumCulled = false;
    this.puffs.visible = false;
    scene.add(this.puffs);
  }

  update(dt: number, isOn: boolean, isStill: boolean): void {
    this.strength += ((isOn ? 1 : 0) - this.strength) * (isStill ? 1 : 1 - Math.exp(-dt * 1.4));
    this.puffs.visible = this.strength > 0.02;
    const [at] = placesOf('beacon');
    if (!this.puffs.visible || !at) return;
    if (!isStill) this.t += dt;
    for (let i = 0; i < PUFFS; i += 1) {
      const age: number = (this.t / LASTS_S + i / PUFFS) % 1;
      const drift: number = Math.sin(age * 5 + i * 1.9);
      this.pose.position.set(
        at.x + ((i % 3) - 1) * PIPES_M + (0.3 + (i % 4) * 0.08) * age * age + drift * 0.07,
        at.y - 0.06 + age * RISE_M,
        at.z + Math.cos(age * 4 + i * 2.7) * 0.1 * age,
      );
      // Grows as it rises, and is gone before the top.
      const size: number = (0.35 + age * 1.5) * Math.min(1, (1 - age) * 2.4);
      this.pose.scale.setScalar(Math.max(0.001, size * this.strength));
      this.pose.updateMatrix();
      this.puffs.setMatrixAt(i, this.pose.matrix);
    }
    this.puffs.instanceMatrix.needsUpdate = true;
  }
}
