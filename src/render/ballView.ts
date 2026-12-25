import * as THREE from 'three';
import type { Vec3 } from '../sim/vec';

/** Drawn larger than the regulation 74 mm ball so it reads at gameplay distance. Physics is unchanged. */
export const BALL_VISUAL_SCALE = 1.8;
const TRAIL_LENGTH = 14;

/** The ball, its ground shadow, a short fading trail, and the landing marker. */
/** How long a bounce mark lasts, seconds. */
const RING_TIME = 0.45;

export class BallView {
  readonly root = new THREE.Group();
  private readonly drawRadius: number;
  private ball: THREE.Mesh;
  private blob: THREE.Mesh;
  private marker: THREE.Mesh;
  private trail: THREE.InstancedMesh;
  private history: THREE.Vector3[] = [];
  private rings: {
    mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    born: number;
  }[] = [];
  private tmp = new THREE.Object3D();

  constructor(private physicsRadius: number) {
    this.drawRadius = physicsRadius * BALL_VISUAL_SCALE;

    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(this.drawRadius, 24, 16),
      new THREE.MeshStandardMaterial({ color: 0xd8f03a, roughness: 0.6 }),
    );
    this.ball.castShadow = true;

    // A dark blob straight under the ball: the main depth cue for judging the ball.
    this.blob = new THREE.Mesh(
      new THREE.CircleGeometry(this.drawRadius * 1.3, 24),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      }),
    );
    this.blob.rotation.x = -Math.PI / 2;

    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.17, 32),
      new THREE.MeshBasicMaterial({
        color: 0xffe14d,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
    );
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.position.y = 0.006;

    this.trail = new THREE.InstancedMesh(
      new THREE.SphereGeometry(this.drawRadius * 0.7, 10, 8),
      new THREE.MeshBasicMaterial({
        color: 0xeaff7a,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
      TRAIL_LENGTH,
    );
    this.trail.count = 0;
    this.trail.frustumCulled = false;

    this.root.add(this.ball, this.blob, this.marker, this.trail);
    const shape = new THREE.RingGeometry(0.06, 0.1, 24).rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(
        shape,
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }),
      );
      mesh.name = 'bounce-mark';
      mesh.visible = false;
      this.rings.push({ mesh, born: -Infinity });
      this.root.add(mesh);
    }
  }

  /** A quick expanding ring where the ball touched the court. `now`: seconds, as in update. */
  bounceMark(x: number, z: number, now: number): void {
    // Reuse the oldest: a few are plenty, each lasts under half a second.
    const ring = this.rings.reduce((a, b) => (b.born < a.born ? b : a));
    ring.born = now;
    ring.mesh.position.set(x, 0.007, z);
    ring.mesh.visible = true;
  }

  private updateRings(now: number): void {
    for (const { mesh, born } of this.rings) {
      if (!mesh.visible) continue;
      const age = (now - born) / RING_TIME;
      mesh.visible = age >= 0 && age < 1;
      mesh.scale.setScalar(1 + age * 3);
      mesh.material.opacity = 0.7 * (1 - age);
    }
  }

  /** `p` is the interpolated physics position of the ball centre. */
  update(p: Vec3, landing: Vec3 | null, live: boolean, now: number): void {
    this.updateRings(now);
    // Keep the enlarged ball sitting on the court rather than sinking into it.
    this.ball.position.set(p.x, p.y + this.drawRadius - this.physicsRadius, p.z);
    this.blob.position.set(p.x, 0.005, p.z);
    (this.blob.material as THREE.MeshBasicMaterial).opacity = 0.45 / (1 + p.y * 0.6);

    this.marker.visible = landing !== null;
    if (landing) this.marker.position.set(landing.x, 0.006, landing.z);

    // Trail: recent positions, shrinking with age. A jump (new serve) clears it.
    const last = this.history[0];
    const cur = this.ball.position.clone();
    if (!live || (last && last.distanceTo(cur) > 2)) this.history = [];
    if (live) this.history.unshift(cur);
    if (this.history.length > TRAIL_LENGTH) this.history.length = TRAIL_LENGTH;
    this.trail.count = Math.max(0, this.history.length - 1);
    for (let i = 1; i < this.history.length; i++) {
      const s = 1 - i / TRAIL_LENGTH;
      this.tmp.position.copy(this.history[i]!);
      this.tmp.scale.setScalar(s);
      this.tmp.updateMatrix();
      this.trail.setMatrixAt(i - 1, this.tmp.matrix);
    }
    this.trail.instanceMatrix.needsUpdate = true;
  }
}
