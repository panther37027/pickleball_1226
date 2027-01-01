/**
 * Silly hats for New Year's Day 2027, and no other day: a striped cone, a 2027 sign, a top hat and
 * a pair of bobbles on springs. Each is one mesh, so it's drawn along with whoever wears it.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { extent, skullOf } from './age';
import type { Figure } from './figure';

/** True on January 1, 2027, by the player's own clock and time zone. */
export const isHatDay = (now = new Date()): boolean =>
  now.getFullYear() === 2027 && now.getMonth() === 0 && now.getDate() === 1;

/** Which hat this person wears today (see addPartyHat); undefined on any other day. */
export const hatToday = (n: number): number | undefined => (isHatDay() ? n : undefined);

const GOLD = 0xffc928;
const BLACK = 0x17171f;
const WHITE = 0xfafafa;
const BRIGHT = [0xff3d8b, 0x19c3e6, 0x7ed321, 0x9b4dff, 0xff7a1a];

type Part = readonly [THREE.BufferGeometry, number];

/** Stacked bands, narrowing to a pompom. */
function cone(a: number, b: number): Part[] {
  const [bands, tall, wide] = [6, 0.2, 0.072];
  const at = (i: number) => wide * (1 - (i / bands) * 0.93);
  const parts: Part[] = Array.from({ length: bands }, (_, i) => [
    new THREE.CylinderGeometry(at(i + 1), at(i), tall / bands, 14, 1, true).translate(
      0,
      ((i + 0.5) * tall) / bands,
      0,
    ),
    i % 2 ? WHITE : a,
  ]);
  for (let i = 0; i < 10; i++) {
    const t = (i / 10) * Math.PI * 2;
    parts.push([
      new THREE.SphereGeometry(0.016, 6, 4).translate(Math.cos(t) * wide, 0, Math.sin(t) * wide),
      b,
    ]);
  }
  parts.push([new THREE.SphereGeometry(0.028, 8, 6).translate(0, tall, 0), b]);
  return parts;
}

/** The bars of each digit: across (top, middle, bottom), then upright (upper and lower). */
const BARS: Record<string, readonly (readonly [x: number, y: number, upright: boolean])[]> = {
  2: [
    [0, 1, false],
    [1, 0.5, true],
    [0, 0, false],
    [-1, -0.5, true],
    [0, -1, false],
  ],
  0: [
    [0, 1, false],
    [1, 0.5, true],
    [1, -0.5, true],
    [-1, 0.5, true],
    [-1, -0.5, true],
    [0, -1, false],
  ],
  7: [
    [0, 1, false],
    [1, 0.5, true],
    [1, -0.5, true],
  ],
};

/** The year on a board, to be read from in front and behind. */
function year(a: number): Part[] {
  const up = 0.095;
  const parts: Part[] = [
    [new THREE.BoxGeometry(0.29, 0.126, 0.012).translate(0, up, 0), a],
    [new THREE.BoxGeometry(0.272, 0.108, 0.016).translate(0, up, 0), BLACK],
  ];
  for (const x of [-0.045, 0.045])
    parts.push([new THREE.CylinderGeometry(0.006, 0.006, 0.07, 6).translate(x, 0.01, 0), GOLD]);
  for (const turn of [0, Math.PI])
    [...'2027'].forEach((digit, i) => {
      for (const [x, y, upright] of BARS[digit]!)
        parts.push([
          new THREE.BoxGeometry(upright ? 0.011 : 0.045, upright ? 0.045 : 0.011, 0.008)
            .translate((i - 1.5) * 0.063 + x * 0.017, up + y * 0.036, 0.01)
            .rotateY(turn),
          GOLD,
        ]);
    });
  return parts;
}

/** A top hat with a gold band and big spots. */
function topHat(a: number, b: number): Part[] {
  const parts: Part[] = [
    [new THREE.CylinderGeometry(0.125, 0.125, 0.01, 20), a],
    [new THREE.CylinderGeometry(0.092, 0.076, 0.15, 20).translate(0, 0.078, 0), a],
    [new THREE.CylinderGeometry(0.082, 0.08, 0.03, 20, 1, true).translate(0, 0.022, 0), GOLD],
  ];
  for (let i = 0; i < 10; i++) {
    const t = (i / 10) * Math.PI * 2;
    const y = i % 2 ? 0.07 : 0.118;
    const r = 0.076 + (y / 0.15) * 0.016 - 0.008;
    parts.push([
      new THREE.SphereGeometry(0.015, 8, 6).translate(Math.cos(t) * r, y, Math.sin(t) * r),
      b,
    ]);
  }
  return parts;
}

/** Two balls wobbling on springs. */
function bobbles(a: number, b: number): Part[] {
  const parts: Part[] = [];
  for (const side of [-1, 1]) {
    const lean = -side * 0.42;
    for (let i = 0; i < 7; i++)
      parts.push([
        new THREE.TorusGeometry(0.011, 0.0035, 4, 8)
          .rotateX(Math.PI / 2)
          .translate(0, i * 0.022, 0)
          .rotateZ(lean)
          .translate(side * 0.04, 0, 0),
        GOLD,
      ]);
    parts.push([
      new THREE.SphereGeometry(0.04, 12, 8)
        .translate(0, 0.18, 0)
        .rotateZ(lean)
        .translate(side * 0.04, 0, 0),
      side < 0 ? a : b,
    ]);
  }
  return parts;
}

const HATS = [cone, year, topHat, bobbles] as const;
/** Leaning to one side, in radians: a party hat is never straight. */
const TILT = [0.16, 0.05, -0.2, 0] as const;

/** How wide the head is that the hats above are made for. */
const HEAD_WIDTH = 0.17;

/** Put hat number `n` on top of someone's hair, or of their cap. */
export function addPartyHat(fig: Figure, n: number): void {
  const head = fig.bones.get('Head');
  const skull = skullOf(fig);
  if (!head || !skull) return;
  const middle = skull.getCenter(new THREE.Vector3());
  let top = skull.max.y;
  for (const m of fig.meshes) {
    if (!/hair/i.test(m.name) && !/hair/i.test((m.material as THREE.Material).name)) continue;
    const hair = extent(
      fig,
      m,
      (_, at) => Math.hypot(at.x - middle.x, at.z - middle.z) < 0.05 && at.y > skull.min.y,
    );
    if (!hair.isEmpty()) top = Math.max(top, hair.max.y);
  }
  if (head.getObjectByName('cap')) top = Math.max(top, skull.max.y + 0.02);

  const kind = n % HATS.length;
  const color = Math.floor(n / HATS.length) + kind;
  const parts = HATS[kind]!(BRIGHT[color % BRIGHT.length]!, BRIGHT[(color + 2) % BRIGHT.length]!);
  const c = new THREE.Color();
  for (const [g, tone] of parts) {
    c.set(tone);
    const count = g.attributes.position!.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  const g = mergeGeometries(parts.map(([p]) => p));
  for (const [p] of parts) p.dispose();
  const size = (skull.max.x - skull.min.x) / HEAD_WIDTH;
  g.scale(size, size, size)
    .rotateZ(TILT[kind]!)
    .translate(middle.x, top - 0.012 * size, middle.z);

  // Fixed to the head, like skin with one bone.
  const count = g.attributes.position!.count;
  const weight = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) weight[i * 4] = 1;
  g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(count * 4), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  material.name = 'party-hat';
  const hat = new THREE.SkinnedMesh(g, material);
  hat.name = 'party-hat';
  hat.castShadow = true;
  hat.frustumCulled = false;
  fig.model.updateMatrixWorld(true);
  const inverse = head.matrixWorld.clone().invert().multiply(fig.model.matrixWorld);
  hat.bind(new THREE.Skeleton([head], [inverse]), new THREE.Matrix4());
  fig.model.add(hat);
  fig.meshes.push(hat);
  fig.owned.push(g, material);
}
