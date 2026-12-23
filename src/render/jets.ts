/**
 * Jets over Jones Farm: Hillsboro's airport is next door, so now and then a business jet climbs
 * out across the sky. The venue says when one starts, so its sound can follow it.
 */
import * as THREE from 'three';
import { std } from './venueKit';

/** Seconds a jet takes to cross. */
export const JET_TIME = 15;
/** Seconds between jets. */
const GAP = [75, 170] as const;
/** How far off it passes, and how far it flies to each side of the middle (metres). */
const AWAY = 360;
const SPAN = 470;

/** A small twin-engined jet, 20 m long, nose toward +x. */
function buildJet(): THREE.Group {
  const jet = new THREE.Group();
  const white = std(0xf4f6f8, { roughness: 0.35, flatShading: false });
  const blue = std(0x2a5ea8, { roughness: 0.4 });
  const dark = std(0x39424c, { roughness: 0.5 });
  const body = new THREE.Mesh(
    new THREE.LatheGeometry(
      (
        [
          [0.02, -10],
          [0.35, -8.6],
          [0.85, -6],
          [1.1, -3],
          [1.1, 5],
          [0.95, 7.2],
          [0.55, 9],
          [0.02, 10],
        ] as const
      ).map(([r, y]) => new THREE.Vector2(r, y)),
      16,
    ),
    white,
  );
  body.rotation.z = -Math.PI / 2;
  jet.add(body);
  /** A flat swept wing: root chord, tip chord, span, sweep. */
  const wing = (root: number, tip: number, span: number, sweep: number, m: THREE.Material) => {
    const s = new THREE.Shape();
    s.moveTo(root / 2, 0);
    s.lineTo(tip / 2 - sweep, span);
    s.lineTo(-tip / 2 - sweep, span);
    s.lineTo(-root / 2, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: false });
    return new THREE.Mesh(g, m);
  };
  for (const side of [1, -1]) {
    const main = wing(4, 1.3, 9, 3.4, white);
    main.rotation.x = (side * Math.PI) / 2;
    main.position.set(0.2, -0.5, 0);
    const tail = wing(2, 1, 3.4, 1.4, white);
    tail.rotation.x = (side * Math.PI) / 2;
    tail.position.set(-9.6, 3.1, 0);
    const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.45, 3, 12), dark);
    engine.rotation.z = -Math.PI / 2;
    engine.position.set(-5.4, 0.7, side * 1.6);
    jet.add(main, tail, engine);
  }
  const fin = wing(3.2, 1.8, 3.2, 1.9, blue);
  fin.position.set(-7.9, 0.4, -0.08);
  jet.add(fin);
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(1.115, 1.115, 8, 16, 1, true), blue);
  stripe.rotation.z = -Math.PI / 2;
  stripe.scale.y = 1;
  stripe.scale.z = 1;
  stripe.position.x = 1;
  stripe.geometry.scale(0.22, 1, 1.002);
  jet.add(stripe);
  return jet;
}

export class Jets {
  readonly group = new THREE.Group();
  /** Called when a jet starts across: seconds it takes, and which way (1 = left to right). */
  onStart: ((seconds: number, direction: 1 | -1) => void) | null = null;
  private jet = buildJet();
  private clock = 0;
  private last: number | null = null;
  private next: number;
  private began: number | null = null;
  private heading = 0;
  private looking = 0;
  private direction: 1 | -1 = 1;

  constructor(private rand: () => number) {
    this.group.name = 'jets';
    this.group.userData.dynamic = true;
    this.jet.scale.setScalar(1.8);
    this.jet.visible = false;
    this.jet.position.set(0, 200, -AWAY);
    this.group.add(this.jet);
    this.next = 20 + rand() * 25;
  }

  get flying(): boolean {
    return this.began !== null;
  }

  /** Send one now, across the way the camera is looking. */
  launch(): void {
    this.began = this.clock;
    this.heading = this.looking;
    this.direction = this.rand() < 0.5 ? 1 : -1;
    this.group.rotation.y = -this.heading;
    this.onStart?.(JET_TIME, this.direction);
  }

  update(t: number, heading = 0): void {
    // Our own clock, so a pause doesn't bring a rush of jets.
    this.clock += this.last === null ? 0 : Math.min(0.1, Math.max(0, t - this.last));
    this.last = t;
    this.looking = heading;
    if (this.began === null && this.clock >= this.next) this.launch();
    if (this.began === null) return;
    const k = (this.clock - this.began) / JET_TIME;
    if (k >= 1) {
      this.began = null;
      this.jet.visible = false;
      this.next = this.clock + GAP[0] + this.rand() * (GAP[1] - GAP[0]);
      return;
    }
    this.jet.visible = true;
    // Climbing gently, banked a little.
    this.jet.position.set(this.direction * SPAN * (2 * k - 1), 43 + 14 * k, -AWAY);
    this.jet.rotation.set(0.12, this.direction > 0 ? 0 : Math.PI, 0.07, 'YXZ');
  }
}
