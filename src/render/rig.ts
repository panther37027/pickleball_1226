/**
 * Turning a figure's joints one after another, reading where they are in between.
 *
 * three.js works out the whole chain of joints from the ground up each time it's asked where one is.
 * This remembers what's still true, so only joints below one that has just moved are done again.
 */
import * as THREE from 'three';

interface Joint {
  o: THREE.Object3D;
  up: Joint | null;
  /** When it was last worked out, and when it was last moved. */
  done: number;
  moved: number;
  /** Its turn in the world. */
  turn: THREE.Quaternion;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _to = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Vector3();
const _h = new THREE.Vector3();
const _line = new THREE.Vector3();
const _bend = new THREE.Vector3();
const _elbow = new THREE.Vector3();

export class Rig {
  private joints = new Map<THREE.Object3D, Joint>();
  private clock = 1;

  /** `top` is the figure's root: nothing above it may be turned or moved. */
  constructor(private top: THREE.Object3D) {}

  /** Everything has moved (a new frame of animation). */
  reset(): void {
    this.clock++;
    for (const j of this.joints.values()) j.moved = this.clock;
  }

  /** One thing has been moved by hand. */
  moved(o: THREE.Object3D): void {
    this.joint(o).moved = ++this.clock;
  }

  /** Where a joint is in the world. */
  at(o: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
    this.fresh(this.joint(o));
    return out.setFromMatrixPosition(o.matrixWorld);
  }

  /** Which way it's turned in the world. */
  turned(o: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
    return out.copy(this.fresh(this.joint(o)).turn);
  }

  /** Turn a joint about a world axis. */
  turn(o: THREE.Object3D | undefined, axis: THREE.Vector3, angle: number): void {
    if (!o?.parent || Math.abs(angle) < 1e-5) return;
    const j = this.fresh(this.joint(o));
    _to.setFromAxisAngle(axis, angle).multiply(j.turn);
    this.orient(o, _to, 1);
  }

  /** Give a joint this turn in the world, blended by `w`. */
  orient(o: THREE.Object3D, world: THREE.Quaternion, w: number): void {
    if (w <= 0) return;
    const j = this.joint(o);
    if (j.up) _q.copy(this.fresh(j.up).turn).invert().multiply(world);
    else _q.copy(world);
    if (w >= 1) o.quaternion.copy(_q);
    else o.quaternion.slerp(_q, w);
    j.moved = ++this.clock;
  }

  /** Turn a joint so it points at its child along `dir` (world), blended by `w`. */
  aim(o: THREE.Object3D, child: THREE.Object3D, dir: THREE.Vector3, w: number): void {
    if (w <= 0) return;
    this.at(child, _b).sub(this.at(o, _a)).normalize();
    _a.copy(dir).normalize();
    _to.setFromUnitVectors(_b, _a).multiply(this.joint(o).turn);
    this.orient(o, _to, w);
  }

  /** Bend a limb of two bones so its end is at a point (or as near as it gets), elbow toward `pole`. */
  reach(
    upper: THREE.Object3D,
    fore: THREE.Object3D,
    end: THREE.Object3D,
    to: THREE.Vector3,
    pole: THREE.Vector3,
    w: number,
  ): void {
    this.at(end, _h);
    this.at(fore, _e);
    this.at(upper, _s);
    const a = _s.distanceTo(_e);
    const b = _e.distanceTo(_h);
    _line.copy(to).sub(_s);
    const d = Math.min(a + b - 0.005, Math.max(_line.length(), Math.abs(a - b) + 0.01));
    _line.normalize();
    const along = (a * a - b * b + d * d) / (2 * d);
    const out = Math.sqrt(Math.max(0, a * a - along * along));
    _bend.copy(pole).addScaledVector(_line, -pole.dot(_line)).normalize();
    _elbow.copy(_line).multiplyScalar(along).addScaledVector(_bend, out);
    this.aim(upper, fore, _elbow, w);
    this.aim(fore, end, _line.multiplyScalar(d).sub(_elbow), w);
  }

  private joint(o: THREE.Object3D): Joint {
    let j = this.joints.get(o);
    if (!j) {
      const up = o === this.top || !o.parent ? null : this.joint(o.parent);
      j = { o, up, done: 0, moved: this.clock, turn: new THREE.Quaternion() };
      this.joints.set(o, j);
    }
    return j;
  }

  private fresh(j: Joint): Joint {
    const { o, up } = j;
    if (up) this.fresh(up);
    if (j.done >= j.moved && (!up || j.done >= up.done)) return j;
    if (o.matrixAutoUpdate) o.updateMatrix();
    if (up) {
      o.matrixWorld.multiplyMatrices(up.o.matrixWorld, o.matrix);
      j.turn.multiplyQuaternions(up.turn, o.quaternion);
    } else {
      if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix);
      else o.matrixWorld.copy(o.matrix);
      j.turn.copy(o.quaternion);
    }
    j.done = ++this.clock;
    return j;
  }
}
