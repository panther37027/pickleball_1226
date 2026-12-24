/**
 * The end of a match: who goes where (winners dance on their side of the net, losers sit or lie
 * down and cry on theirs), and the tears.
 */
import * as THREE from 'three';
import { type Vec3, lerp, vec } from '../sim/vec';
import type { FinaleMood, FinalePose, PlayerView } from './character';

/** Jogging to their places, m/s, and how long settling into the pose takes, seconds. */
const PACE = 3.4;
const SETTLE = 0.9;

export interface FinalePart {
  from: Vec3;
  to: Vec3;
  mood: FinaleMood;
}

/** Everyone's part. `won` says who won; `end` is +1 for the near end of the court, -1 for the far. */
export function castFinale(
  players: readonly { pos: Vec3; won: boolean; end: number }[],
  pick: number,
): FinalePart[] {
  let loser = 0;
  return players.map((p) => {
    const mates = players.filter((q) => q.won === p.won);
    const across = mates.length === 1 ? 0 : (mates.indexOf(p) === 0 ? -1 : 1) * p.end;
    return {
      from: { ...p.pos },
      to: p.won ? vec(across * 1.1, 0, p.end * 1.9) : vec(across * 1.3, 0, p.end * 2.3),
      // A pair of losers does one of each.
      mood: p.won ? 'dance' : (pick + loser++) % 2 ? 'lie' : 'sit',
    };
  });
}

/** Where someone is, `t` seconds in, and how far into their pose. */
export function finaleAt(p: FinalePart, t: number): { feet: Vec3; settled: number } {
  const d = Math.hypot(p.to.x - p.from.x, p.to.z - p.from.z);
  const arrive = d / PACE;
  const k = arrive > 0 ? Math.min(1, t / arrive) : 1;
  return {
    feet: k < 1 ? lerp(p.from, p.to, k) : { ...p.to },
    settled: Math.min(1, Math.max(0, (t - arrive) / SETTLE)),
  };
}

/** The pose to give a player's figure. */
export const finalePose = (p: FinalePart, t: number, still: boolean): FinalePose => ({
  mood: p.mood,
  settled: finaleAt(p, t).settled,
  t: t + p.to.x, // each in their own time
  still,
});

const DROPS = 30;
const LIFE = 0.95;

/** Cartoon tears: two fountains of drops from the eyes, and a puddle that slowly grows. */
export class Tears {
  readonly group = new THREE.Group();
  private drops: THREE.InstancedMesh;
  private puddles: THREE.Mesh[] = [];
  private tmp = new THREE.Object3D();

  constructor(private criers: number) {
    this.group.name = 'tears';
    this.drops = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.022, 1),
      new THREE.MeshStandardMaterial({
        color: 0x6cc4ff,
        emissive: 0x1d6fa8,
        emissiveIntensity: 0.5,
        roughness: 0.15,
      }),
      DROPS * criers,
    );
    this.drops.frustumCulled = false;
    this.group.add(this.drops);
    const water = new THREE.MeshStandardMaterial({
      color: 0x5fb4ea,
      roughness: 0.1,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    for (let i = 0; i < criers; i++) {
      const p = new THREE.Mesh(new THREE.CircleGeometry(1, 28), water);
      p.rotation.x = -Math.PI / 2;
      this.puddles.push(p);
      this.group.add(p);
    }
  }

  /** `views`: the figures that are crying; `poses`: how far each has settled. */
  update(views: readonly PlayerView[], poses: readonly FinalePose[]): void {
    for (let c = 0; c < this.criers; c++) {
      const { settled, t } = poses[c]!;
      const eyes = views[c]!.eyes();
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(views[c]!.root.quaternion);
      const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(views[c]!.root.quaternion);
      // Sobs come and go.
      const flow = 0.75 + 0.25 * Math.sin(t * 1.7);
      for (let i = 0; i < DROPS; i++) {
        const side = i % 2 ? 1 : -1;
        const age = ((((t / LIFE + i / DROPS) % 1) + 1) % 1) * LIFE;
        const vary = 0.8 + ((i * 7) % 10) * 0.04;
        const at = this.tmp.position
          .copy(eyes)
          .addScaledVector(right, side * (0.035 + 1.15 * vary * flow * age))
          .addScaledVector(ahead, 0.25 * age);
        at.y += 1.75 * vary * flow * age - 4.9 * age * age;
        this.tmp.scale.setScalar(settled < 1 || at.y < 0.02 ? 0 : 0.7 + ((i * 3) % 5) * 0.16);
        this.tmp.updateMatrix();
        this.drops.setMatrixAt(c * DROPS + i, this.tmp.matrix);
      }
      const p = this.puddles[c]!;
      p.visible = settled >= 1;
      p.position.set(eyes.x, 0.012, eyes.z);
      p.scale.setScalar(0.12 + 0.6 * (1 - Math.exp(-Math.max(0, t) / 9)));
    }
    this.drops.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.drops.geometry.dispose();
    (this.drops.material as THREE.Material).dispose();
    this.drops.dispose();
    for (const p of this.puddles) p.geometry.dispose();
    (this.puddles[0]?.material as THREE.Material | undefined)?.dispose();
  }
}
