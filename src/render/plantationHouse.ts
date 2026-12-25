/**
 * Hawaiian plantation-style houses: board-and-batten walls raised on posts, a broad double-pitched
 * "Dickey" roof, louvred windows, and a deep lānai across the front, with the things you'd see in
 * the yard: surfboards, plumeria, hibiscus, red ti plants, and an outrigger canoe.
 */
import * as THREE from 'three';
import { LEAF, shrub, tree } from './foliage';
import { box, castShadows, std } from './venueKit';

export interface HouseStyle {
  wall: number;
  roof: number;
  /** Width along the road, metres. */
  width: number;
  door: number;
  yard: 'surfboards' | 'canoe' | 'plumeria';
}

const FLOOR = 0.75;
const WALL = 2.7;
const DEPTH = 6.5;
const LANAI = 2.6;

/** A hipped roof with a shallow skirt over the lānai and a steeper crown. Centred on the origin. */
function dickeyRoof(hx: number, hz: number, color: number): THREE.Mesh {
  type P = [number, number, number];
  const ring = (x: number, z: number, y: number): P[] => [
    [x, y, z],
    [x, y, -z],
    [-x, y, -z],
    [-x, y, z],
  ];
  const eave = ring(hx, hz, 0);
  const brk = ring(hx - 2.1, hz - 2.1, 0.75);
  const ridge = Math.max(0.6, hz - hx - 0.4);
  const a: P = [0, 2.75, ridge];
  const b: P = [0, 2.75, -ridge];
  const pos: number[] = [];
  const tri = (...p: P[]) => p.forEach((q) => pos.push(...q));
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    tri(eave[i]!, eave[j]!, brk[j]!);
    tri(eave[i]!, brk[j]!, brk[i]!);
  }
  tri(brk[0]!, brk[1]!, b);
  tri(brk[0]!, b, a);
  tri(brk[1]!, brk[2]!, b);
  tri(brk[2]!, brk[3]!, a);
  tri(brk[2]!, a, b);
  tri(brk[3]!, brk[0]!, a);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return new THREE.Mesh(g, std(color, { side: THREE.DoubleSide }));
}

/** Little five-petal-ish blossoms scattered over a ball of leaves. */
function blossoms(
  rand: () => number,
  n: number,
  colors: readonly number[],
  [x, y, z]: readonly [number, number, number],
  r: number,
  size: number,
): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const d = new THREE.Vector3(rand() - 0.5, rand() * 0.8 - 0.15, rand() - 0.5).normalize();
    const f = new THREE.Mesh(
      new THREE.OctahedronGeometry(size, 0),
      std(colors[i % colors.length]!),
    );
    f.position.set(x, y, z).addScaledVector(d, r * (0.92 + rand() * 0.14));
    f.scale.y = 0.6;
    g.add(f);
  }
  return g;
}

/** A hibiscus bush in flower. `leaves`: fewer will do far off. */
export function hibiscus(
  rand: () => number,
  size: number,
  color: number,
  leaves = 150,
): THREE.Group {
  return new THREE.Group().add(
    shrub(rand, size, LEAF.tropical, leaves),
    blossoms(rand, 12, [color], [0, size * 0.5, 0], size * 0.62, 0.11),
  );
}

/** Red ti plants: a clump of upright strappy leaves. */
function ti(rand: () => number): THREE.Group {
  const g = new THREE.Group();
  const leaf = std(0x9c2347, { side: THREE.DoubleSide });
  for (let i = 0; i < 12; i++) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.75, 4), leaf);
    const a = i * 2.4;
    m.position.set(Math.cos(a) * 0.2, 0.75 + rand() * 0.35, Math.sin(a) * 0.2);
    m.rotation.set(Math.sin(a) * 0.65, 0, -Math.cos(a) * 0.65);
    m.scale.z = 0.25;
    g.add(m);
  }
  return g;
}

/** An outrigger canoe on two trestles, along z. */
function canoe(): THREE.Group {
  const g = new THREE.Group();
  const hull = std(0xb3261e, { flatShading: false });
  const wood = std(0xd9b36a);
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), hull);
  body.scale.set(0.3, 0.34, 3.6);
  body.position.y = 0.95;
  const float = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), std(0xf4ead0));
  float.scale.set(0.11, 0.12, 1.7);
  float.position.set(1.5, 0.7, 0);
  g.add(body, float, box(0.2, 0.08, 5.6, wood, 0, 1.24, 0));
  for (const z of [-1, 1]) {
    const arm = box(1.7, 0.07, 0.09, wood, 0.75, 1.1, z);
    arm.rotation.z = -0.18;
    g.add(
      arm,
      box(0.9, 0.08, 0.1, wood, 0, 0.6, z * 1.9),
      box(0.1, 0.6, 0.1, wood, 0, 0.3, z * 1.9),
    );
  }
  return g;
}

/** A house facing +x, its lānai toward the road, standing on y = 0. */
export function plantationHouse(rand: () => number, o: HouseStyle): THREE.Group {
  const g = new THREE.Group();
  g.name = 'plantation-house';
  const w = o.width;
  const wall = std(o.wall);
  const trim = std(0xf7f3e6);
  const wood = std(0x7a5a3e);
  const glass = std(0x33424d, { roughness: 0.3 });
  const front = DEPTH / 2;
  const top = FLOOR + WALL;

  // Raised on posts, with lattice between them.
  g.add(box(DEPTH, WALL, w, wall, 0, FLOOR + WALL / 2, 0));
  g.add(box(DEPTH + LANAI, 0.16, w, wood, LANAI / 2, FLOOR - 0.08, 0));
  g.add(box(DEPTH - 0.4, FLOOR, w - 0.4, std(0x3a332c), 0, FLOOR / 2, 0));
  g.add(
    box(
      LANAI - 0.3,
      FLOOR - 0.1,
      w - 0.3,
      std(0x4a4036),
      front + LANAI / 2 - 0.1,
      FLOOR / 2 - 0.05,
      0,
    ),
  );
  const out = front + LANAI - 0.12;
  const bays = Math.round(w / 2.6);
  for (let i = 0; i <= bays; i++) {
    const z = -w / 2 + 0.1 + (i / bays) * (w - 0.2);
    g.add(box(0.16, top + 0.15, 0.16, trim, out, (top + 0.15) / 2, z));
    // Curved-looking brackets under the eaves.
    for (const s of [-1, 1]) {
      if ((i === 0 && s < 0) || (i === bays && s > 0)) continue;
      const brace = box(0.08, 0.55, 0.08, trim, out, top - 0.18, z + s * 0.2);
      brace.rotation.x = s * 0.8;
      g.add(brace);
    }
  }
  // Battens up the front wall.
  for (let z = -w / 2 + 0.3; z < w / 2; z += 0.6)
    g.add(box(0.05, WALL, 0.07, wall, front + 0.02, FLOOR + WALL / 2, z));

  // The door in the middle bay, steps down, and railings either side.
  g.add(box(0.1, 2.15, 1.15, trim, front + 0.03, FLOOR + 1.08, 0));
  g.add(box(0.12, 2, 0.95, std(o.door), front + 0.05, FLOOR + 1, 0));
  for (let i = 0; i < 4; i++)
    g.add(box(0.34, 0.18, 1.9, wood, out + 0.25 + i * 0.32, FLOOR - 0.2 - i * 0.18, 0));
  for (const s of [-1, 1]) {
    const len = w / 2 - 1.1;
    const mid = s * (1 + len / 2);
    for (const y of [0.18, 0.95]) g.add(box(0.07, 0.08, len, trim, out, FLOOR + y, mid));
    for (let k = 0; k < len / 0.24; k++)
      g.add(box(0.04, 0.75, 0.05, trim, out, FLOOR + 0.56, s * (1.05 + k * 0.24)));
    // Louvred windows.
    for (const at of w > 13 ? [0.24, 0.4] : [0.31]) {
      const z = s * at * w;
      g.add(box(0.07, 1.4, 1.75, trim, front + 0.05, FLOOR + 1.45, z));
      g.add(box(0.08, 1.24, 1.58, glass, front + 0.06, FLOOR + 1.45, z));
      for (let k = 0; k < 7; k++) {
        const slat = box(0.11, 0.025, 1.58, trim, front + 0.1, FLOOR + 0.93 + k * 0.175, z);
        slat.rotation.z = -0.6;
        g.add(slat);
      }
    }
  }

  const roof = dickeyRoof((DEPTH + LANAI) / 2 + 0.9, w / 2 + 1, o.roof);
  roof.position.set(LANAI / 2, top - 0.1, 0);
  g.add(roof);

  // The yard.
  const road = out + 2.4;
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const h = hibiscus(rand, 1 + rand() * 0.35, k % 2 ? 0xffc53d : 0xe8274b, 60);
      h.position.set(out + 0.75, -0.05, s * (2.2 + k * 1.7));
      g.add(h);
    }
    const t = ti(rand);
    t.position.set(out + 1.6, -0.15, s * 1.5);
    g.add(t);
  }
  if (o.yard === 'surfboards') {
    [0x2fb5b0, 0xffc53d, 0xf0704a].forEach((color, i) => {
      const board = new THREE.Mesh(
        new THREE.SphereGeometry(1, 14, 10),
        std(color, { flatShading: false }),
      );
      board.scale.set(0.05, 1.3, 0.3);
      board.position.set(out + 0.32, 1.25, w * 0.5 - 0.6 - i * 0.75);
      board.rotation.z = 0.22;
      g.add(board);
    });
  } else if (o.yard === 'canoe') {
    const c = canoe();
    c.position.set(road + 0.3, 0, -w * 0.28);
    g.add(c);
  }
  if (o.yard !== 'canoe') {
    // Plumeria: a low, spreading tree covered in cream and pink flowers.
    const z = -w * 0.36;
    const p = tree(rand, 3.4, 3.8, LEAF.tropical, 0.35);
    p.add(blossoms(rand, 70, [0xfff6d8, 0xffd5de, 0xffe07a], [0, 2.6, 0], 1.55, 0.13));
    p.position.set(road, 0, z);
    g.add(p);
  }
  castShadows(g, false);
  return g;
}
