/**
 * Leafy trees and shrubs, built from many small leaf cards rather than solid lumps, so their
 * edges look like leaves. Each plant is a couple of meshes with shared materials.
 */
import * as THREE from 'three';
import { std } from './venueKit';

type Rand = () => number;
/** A ball of leaves: centre and radius. */
type Clump = readonly [number, number, number, number];

const leafMaterial = () =>
  std(0xffffff, { vertexColors: true, side: THREE.DoubleSide, flatShading: false, roughness: 0.9 });

/** `n` leaf cards spread through the outer part of the clumps, lit as if each clump were round. */
function leaves(
  rand: Rand,
  clumps: readonly Clump[],
  n: number,
  size: number,
  [dark, light]: readonly [number, number],
): THREE.Mesh {
  const pos = new Float32Array(n * 12);
  const nor = new Float32Array(n * 12);
  const col = new Float32Array(n * 12);
  const idx: number[] = [];
  const a = new THREE.Color(dark);
  const b = new THREE.Color(light);
  const c = new THREE.Color();
  const total = clumps.reduce((t, k) => t + k[3] ** 2, 0);
  const d = new THREE.Vector3();
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    // Bigger clumps get more leaves.
    let pick = rand() * total;
    let k = clumps[0]!;
    for (const m of clumps) {
      k = m;
      pick -= m[3] ** 2;
      if (pick <= 0) break;
    }
    d.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
    const r = k[3] * (0.62 + 0.38 * Math.sqrt(rand()));
    p.set(k[0], k[1], k[2]).addScaledVector(d, r);
    u.set(rand() - 0.5, (rand() - 0.5) * 0.7, rand() - 0.5).normalize();
    v.crossVectors(u, d).normalize();
    const s = size * (0.6 + 0.8 * rand());
    // A pointed leaf shape: two triangles.
    const corners = [
      [-1, 0],
      [0, -0.42],
      [1, 0],
      [0, 0.42],
    ] as const;
    c.copy(a).lerp(b, Math.min(1, Math.max(0, 0.45 + d.y * 0.4 + (rand() - 0.5) * 0.5)));
    d.y += 0.45;
    d.normalize();
    corners.forEach(([x, y], j) => {
      q.copy(p)
        .addScaledVector(u, x * s)
        .addScaledVector(v, y * s);
      const o = (i * 4 + j) * 3;
      pos.set([q.x, q.y, q.z], o);
      nor.set([d.x, d.y, d.z], o);
      col.set([c.r, c.g, c.b], o);
    });
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, leafMaterial());
  m.castShadow = true;
  return m;
}

export type LeafColors = readonly [number, number];
export const LEAF = {
  maple: [0x2f5423, 0x7fa648],
  tropical: [0x24491f, 0x6f9a3e],
  scrub: [0x3a5526, 0x93a552],
  fir: [0x17301f, 0x3f6146],
} as const satisfies Record<string, LeafColors>;

/** A broad-leaved tree, `height` metres tall with a crown about `spread` metres across. */
export function tree(
  rand: Rand,
  height: number,
  spread: number,
  colors: LeafColors,
  detail = 1,
): THREE.Group {
  const g = new THREE.Group();
  const bark = std(0x5a4a3a, { roughness: 1 });
  const crown = height * 0.62;
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(height * 0.018, height * 0.032, crown, 7),
    bark,
  );
  trunk.position.y = crown / 2;
  trunk.castShadow = true;
  g.add(trunk);
  const r = spread / 2;
  const clumps: Clump[] = [[0, crown + r * 0.25, 0, r * 0.62]];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rand();
    const out = r * (0.45 + rand() * 0.2);
    const y = crown + (rand() - 0.45) * height * 0.3;
    clumps.push([Math.cos(a) * out, y, Math.sin(a) * out, r * (0.36 + rand() * 0.16)]);
    if (i % 2) continue;
    // A limb up into the clump.
    const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.1, 1, 5), bark);
    const from = new THREE.Vector3(0, crown * 0.6, 0);
    const to = new THREE.Vector3(Math.cos(a) * out * 0.8, y, Math.sin(a) * out * 0.8);
    limb.scale.y = from.distanceTo(to);
    limb.position.copy(from).lerp(to, 0.5);
    limb.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      to.clone().sub(from).normalize(),
    );
    g.add(limb);
  }
  g.add(
    leaves(rand, clumps, Math.round(1500 * detail), (spread * 0.055) / Math.sqrt(detail), colors),
  );
  return g;
}

/** A loose shrub or low scrub tree. */
export function shrub(rand: Rand, size: number, colors: LeafColors, n = 260): THREE.Mesh {
  const clumps: Clump[] = [];
  for (let i = 0; i < 4; i++)
    clumps.push([
      (rand() - 0.5) * size,
      size * (0.35 + rand() * 0.3),
      (rand() - 0.5) * size,
      size * (0.34 + rand() * 0.14),
    ]);
  return leaves(rand, clumps, n, size * 0.13 * Math.sqrt(260 / n), colors);
}

/** A tall conifer (Douglas fir), layered from top to bottom. */
export function fir(rand: Rand, height: number, n = 420): THREE.Mesh {
  const clumps: Clump[] = [];
  const TIERS = 9;
  for (let i = 0; i < TIERS; i++) {
    const k = i / (TIERS - 1);
    const r = height * (0.15 * (1 - k) + 0.02);
    clumps.push([(rand() - 0.5) * r * 0.4, height * (0.18 + 0.8 * k), (rand() - 0.5) * r * 0.4, r]);
  }
  return leaves(rand, clumps, n, height * 0.045 * Math.sqrt(420 / n), LEAF.fir);
}
