/** A small helicopter that comes low past the Jones Farm court, over the volleyball sand. */
import * as THREE from 'three';
import { RareEvent } from './rareEvent';
import { box, castShadows, std } from './venueKit';

/** Seconds to cross, and how far to either side it starts and ends, metres. */
export const HELICOPTER_TIME = 15;
const REACH = 170;

/**
 * Along the length of the court, over the volleyball sand between the benches and the maples,
 * where every camera can see it: down low and slow in the middle, up over the roofs at each end.
 */
export function flightPath(k: number, direction: 1 | -1, out: THREE.Vector3): THREE.Vector3 {
  const u = 2 * k - 1;
  const z = REACH * (0.4 * u + 0.6 * u ** 3) * direction;
  const climb = Math.min(1, Math.max(0, (Math.abs(z) - 18) / 45));
  return out.set(-21.3, 5.3 + 20 * climb * climb * (3 - 2 * climb), z);
}

function build(): { group: THREE.Group; rotor: THREE.Group; tail: THREE.Group } {
  const g = new THREE.Group(); // flies toward +x
  const red = std(0xc8322b, { flatShading: false, roughness: 0.4 });
  const white = std(0xf2f2ee, { flatShading: false, roughness: 0.4 });
  const dark = std(0x23282d);
  const ball = (m: THREE.Material, x: number, y: number, sx: number, sy: number, sz: number) => {
    const s = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), m);
    s.position.set(x, y, 0);
    s.scale.set(sx, sy, sz);
    g.add(s);
  };
  ball(red, 0, 0, 2.3, 1.15, 1.05);
  ball(std(0x1b2c3a, { flatShading: false, roughness: 0.15 }), 0.85, 0.2, 1.6, 0.92, 0.97);
  ball(white, -0.6, 0.75, 1.3, 0.55, 0.6);
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.13, 5.2, 10), red);
  boom.rotation.z = Math.PI / 2;
  boom.rotation.y = Math.PI;
  boom.position.set(-4.3, 0.35, 0);
  g.add(boom);
  const fin = box(0.8, 1.7, 0.1, white, -6.9, 0.95, 0);
  fin.rotation.z = 0.35;
  g.add(fin, box(0.6, 0.08, 1.9, white, -6, 0.4, 0));
  // Skids.
  for (const z of [-0.95, 0.95]) {
    g.add(box(3.6, 0.09, 0.09, dark, 0.1, -1.65, z));
    for (const x of [-0.9, 1]) {
      const leg = box(0.07, 0.75, 0.07, dark, x, -1.3, z * 0.85);
      leg.rotation.x = z * -0.35;
      g.add(leg);
    }
  }
  g.add(box(0.14, 0.7, 0.14, dark, -0.2, 1.45, 0));
  const blur = new THREE.MeshBasicMaterial({
    color: 0x30363b,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
  });
  const rotor = new THREE.Group();
  rotor.position.set(-0.2, 1.82, 0);
  rotor.add(box(9.4, 0.05, 0.24, dark, 0, 0, 0), box(0.24, 0.05, 9.4, dark, 0, 0, 0));
  const disc = new THREE.Mesh(new THREE.CircleGeometry(4.7, 40), blur);
  disc.rotation.x = Math.PI / 2;
  rotor.add(disc);
  const tail = new THREE.Group();
  tail.position.set(-7, 0.75, 0.16);
  tail.add(
    box(1.5, 0.11, 0.04, dark, 0, 0, 0),
    new THREE.Mesh(new THREE.CircleGeometry(0.75, 24), blur),
  );
  g.add(rotor, tail);
  g.scale.setScalar(1.15);
  castShadows(g, false);
  return { group: g, rotor, tail };
}

export function buildHelicopter(rand: () => number): RareEvent {
  const { group, rotor, tail } = build();
  // Tip it for the turn inside a group that points it along its way.
  const craft = new THREE.Group().add(group);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const event = new RareEvent('helicopter', rand, HELICOPTER_TIME, ({ k, s, dt, direction }) => {
    flightPath(k, direction, a);
    flightPath(k + 0.004, direction, b).sub(a);
    craft.position.copy(a);
    craft.position.y += Math.sin(s * 1.3) * 0.25;
    craft.rotation.y = Math.atan2(-b.z, b.x);
    // Nose up as it slows and down as it leaves, rocking a little.
    group.rotation.z = 0.1 - 0.26 * k;
    group.rotation.x = Math.sin(s * 0.9) * 0.07;
    rotor.rotation.y += dt * 31;
    tail.rotation.z += dt * 47;
  });
  flightPath(0, 1, craft.position);
  event.group.add(craft);
  return event;
}
