/**
 * Children and older people, made from the adult models: the bind pose is reshaped (shorter or
 * slimmer limbs, a bigger head, a softer torso) and the skeleton moved to match, so every
 * animation, swing and shirt colour still works.
 */
import * as THREE from 'three';
import { firstCopies, smoothNormals } from './assets';
import type { Figure } from './modelCharacter';

export interface Build {
  /** Overall size. */
  scale: number;
  head: number;
  neck: number;
  /** Lengths. */
  legs: number;
  arms: number;
  trunk: number;
  shoulders: number;
  hips: number;
  /** Thickness. */
  thigh: number;
  calf: number;
  upperArm: number;
  foreArm: number;
  hand: number;
  foot: number;
  /** Torso outline, half width and depth in metres at the hips, waist and chest; and how strongly. */
  torso: { hips: [number, number]; waist: [number, number]; chest: [number, number]; k: number };
  /** How much to smooth the torso's muscles and curves away: passes over the surface. */
  smooth: number;
  /** A child's face: bigger eyes, a smaller jaw, gentler eyebrows. 0 = adult. */
  young: number;
  /** Forward lean of the back, radians. */
  stoop: number;
}

type Bind = { pos: THREE.Vector3; to: THREE.Vector3 };
const strip = (n: string) => n.replace(/_\d+$/, (m) => (/^_0\d$/.test(m) ? m : ''));

/** Length factor for the step from a bone's parent to it. */
function step(name: string, b: Build): number {
  if (/^(calf|foot)_/.test(name)) return b.legs;
  if (/^(lowerarm|hand)_/.test(name)) return b.arms;
  if (/^thigh_/.test(name)) return b.hips;
  if (/^(clavicle|upperarm)_/.test(name)) return b.shoulders;
  if (/^spine_/.test(name)) return b.trunk;
  if (name === 'neck_01') return b.trunk;
  if (name === 'Head') return b.neck > 1 ? 1 : 0.92;
  if (/^(thumb|index|middle|ring|pinky)_/.test(name)) return b.hand;
  if (/^ball_/.test(name)) return b.foot;
  return 1;
}
/** Thickness about the bone, and along it. */
function thick(name: string, b: Build): [number, number] {
  if (name === 'Head') return [b.head, b.head];
  if (name === 'neck_01') return [b.neck, 1];
  if (/^thigh_/.test(name)) return [b.thigh, b.legs];
  if (/^calf_/.test(name)) return [b.calf, b.legs];
  if (/^upperarm_/.test(name)) return [b.upperArm, b.arms];
  if (/^lowerarm_/.test(name)) return [b.foreArm, b.arms];
  if (/^(hand|thumb|index|middle|ring|pinky)_/.test(name)) return [b.hand, b.hand];
  if (/^(foot|ball)_/.test(name)) return [b.foot, b.foot];
  if (/^clavicle_/.test(name)) return [Math.min(1, b.upperArm + 0.1), b.shoulders];
  return [1, b.trunk];
}
const CHILD: Record<string, string> = {
  thigh: 'calf',
  calf: 'foot',
  upperarm: 'lowerarm',
  lowerarm: 'hand',
  clavicle: 'upperarm',
};

export function reshape(fig: Figure, b: Build): void {
  // The meshes are packed at different scales: `unpack` takes each to metres in the resting pose.
  fig.model.updateMatrixWorld(true);
  const home = fig.model.matrixWorld.clone().invert();
  const rest = (x: THREE.Bone) => home.clone().multiply(x.matrixWorld);
  const unpack = fig.meshes.map((m) =>
    rest(m.skeleton.bones[0]!).multiply(m.skeleton.boneInverses[0]!).multiply(m.bindMatrix),
  );
  // New joint positions, worked out from the parents down.
  const bind = new Map<string, Bind>();
  for (const [n, x] of fig.bones) {
    const pos = new THREE.Vector3().setFromMatrixPosition(rest(x));
    bind.set(strip(n), { pos, to: pos.clone() });
  }
  const visit = (bone: THREE.Object3D, parent: Bind | null) => {
    const me = bind.get(strip(bone.name)) ?? null;
    if (me && parent) {
      const f = step(strip(bone.name), b);
      me.to.copy(me.pos).sub(parent.pos).multiplyScalar(f).add(parent.to);
      bone.position.multiplyScalar(f);
    }
    for (const c of bone.children) if ((c as THREE.Bone).isBone) visit(c, me ?? parent);
  };
  visit(fig.bones.get('root') ?? fig.bones.get('pelvis')!, null);
  fig.model.updateMatrixWorld(true);

  const at = (n: string) => bind.get(n)!;
  const spine = at('spine_02').pos;
  const yHip = at('pelvis').pos.y;
  const yWaist = at('spine_01').pos.y + 0.04;
  const yChest = at('spine_03').pos.y + 0.08;
  const outline = (y: number): [number, number] => {
    const mix = (p: [number, number], q: [number, number], t: number): [number, number] => {
      const s = THREE.MathUtils.smoothstep(t, 0, 1);
      return [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s];
    };
    return y < yWaist
      ? mix(b.torso.hips, b.torso.waist, (y - yHip) / (yWaist - yHip))
      : mix(b.torso.waist, b.torso.chest, (y - yWaist) / (yChest - yWaist));
  };

  const head = at('Head').pos;
  // The middle of an eye: from the eye mesh, on the +x side.
  const eye = new THREE.Vector3(0.032, head.y + 0.1, 0.09);
  const eyes = fig.meshes.findIndex(
    (m) => /^eyes/i.test(m.name) || /eyes/i.test((m.material as THREE.Material).name),
  );
  if (eyes >= 0) {
    const p = fig.meshes[eyes]!.geometry.attributes.position!;
    const box = new THREE.Box3();
    const q = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      q.fromBufferAttribute(p, i).applyMatrix4(unpack[eyes]!);
      if (q.x > 0) box.expandByPoint(q);
    }
    box.getCenter(eye);
  }
  const youthful = (p: THREE.Vector3, brow: boolean) => {
    const side = p.x < 0 ? -1 : 1;
    // A smaller, softer jaw and chin.
    const low = 1 - THREE.MathUtils.smoothstep(p.y, eye.y - 0.1, eye.y - 0.01);
    p.x *= 1 - 0.2 * low * b.young;
    p.y += (eye.y - 0.02 - p.y) * 0.2 * low * b.young;
    // A small button nose.
    const nose =
      (1 - THREE.MathUtils.smoothstep(Math.abs(p.x), 0.008, 0.024)) *
      THREE.MathUtils.smoothstep(p.y, eye.y - 0.085, eye.y - 0.05) *
      (1 - THREE.MathUtils.smoothstep(p.y, eye.y - 0.015, eye.y + 0.01));
    if (p.z > eye.z) p.z -= (p.z - eye.z) * 0.42 * nose * b.young;
    // Bigger eyes: everything near each eye spreads out from its middle.
    const dx = p.x - side * eye.x;
    const dy = p.y - eye.y;
    const near = 1 - THREE.MathUtils.smoothstep(Math.hypot(dx, dy), 0.012, 0.045);
    if (p.z > eye.z - 0.03) {
      p.x += dx * 0.3 * near * b.young;
      p.y += dy * 0.34 * near * b.young;
    }
    // Eyebrows raised, more at the inner end, so they don't frown.
    if (brow && p.y > eye.y + 0.012) p.y -= (p.y - eye.y - 0.022) * 0.55 * b.young;
    if (brow && p.y > eye.y + 0.012)
      p.y += (0.001 + 0.13 * Math.max(0, 0.045 - Math.abs(p.x))) * b.young;
  };

  const v = new THREE.Vector3();
  const d = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const sum = new THREE.Vector3();
  for (const [mi, m] of fig.meshes.entries()) {
    const src = m.geometry;
    const pos = src.attributes.position!;
    const si = src.attributes.skinIndex!;
    const sw = src.attributes.skinWeight!;
    const names = m.skeleton.bones.map((x) => strip(x.name));
    const out = new Float32Array(pos.count * 3);
    /** How much of each point is torso, for the smoothing. */
    const soft = new Float32Array(pos.count);
    const brow = /brow/i.test(m.name);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(unpack[mi]!);
      let torso = 0;
      let total = 0;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        total += w;
        if (/^(spine_|pelvis|clavicle)/.test(names[si.getComponent(i, k)]!)) torso += w;
      }
      torso /= total || 1;
      const p = v.clone();
      if (torso > 0 && b.torso.k > 0) {
        // Ease the torso toward a plain outline, fading out at the shoulders.
        const fade = 1 - THREE.MathUtils.smoothstep(p.y, yChest + 0.06, yChest + 0.16);
        const [hw, hd] = outline(p.y);
        const x = p.x;
        const z = p.z - spine.z;
        const r = Math.hypot(x, z);
        if (r > 1e-4) {
          const want = 1 / Math.hypot(x / r / hw, z / r / hd);
          const f = 1 + (want / r - 1) * b.torso.k * fade * torso;
          p.x = x * f;
          p.z = spine.z + z * f;
        }
      }
      soft[i] = torso * (1 - THREE.MathUtils.smoothstep(p.y, yChest + 0.1, yChest + 0.2));
      if (b.young && p.y > head.y) youthful(p, brow);
      sum.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k) / (total || 1);
        if (w <= 0) continue;
        const n = names[si.getComponent(i, k)]!;
        const j = bind.get(n)!;
        const [across, along] = thick(n, b);
        const child = CHILD[n.slice(0, -2)];
        d.copy(p).sub(j.pos);
        if (child)
          axis
            .copy(at(`${child}${n.slice(-2)}`).pos)
            .sub(j.pos)
            .normalize();
        else axis.set(0, 1, 0);
        const t = d.dot(axis);
        d.addScaledVector(axis, -t)
          .multiplyScalar(across)
          .addScaledVector(axis, t * along);
        sum.addScaledVector(d.add(j.to), w);
      }
      out.set([sum.x, sum.y, sum.z], i * 3);
    }
    const first = firstCopies(pos);
    if (b.smooth) relax(out, src.index!, first, soft, b.smooth);
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(src.attributes)) g.setAttribute(k, a);
    g.setIndex(src.index);
    const moved = new THREE.BufferAttribute(out, 3);
    g.setAttribute('position', moved);
    g.setAttribute('normal', new THREE.BufferAttribute(smoothNormals(moved, src.index, first), 3));
    m.geometry = g;
    fig.owned.push(g);
    // The bones start from their new places.
    const inv = m.skeleton.bones.map((x) => rest(x).invert());
    m.bind(new THREE.Skeleton(m.skeleton.bones, inv), new THREE.Matrix4());
  }
}

/** Smooth a surface by moving each point toward its neighbours' middle, `weight` of the way. */
function relax(
  p: Float32Array,
  index: THREE.BufferAttribute,
  first: Int32Array,
  weight: Float32Array,
  passes: number,
): void {
  const near = new Map<number, Set<number>>();
  for (let t = 0; t < index.count; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = first[index.getX(t + k)]!;
      if (weight[a]! <= 0.01) continue;
      const set = near.get(a) ?? new Set<number>();
      near.set(
        a,
        set.add(first[index.getX(t + ((k + 1) % 3))]!).add(first[index.getX(t + ((k + 2) % 3))]!),
      );
    }
  for (let n = 0; n < passes; n++) {
    const next: [number, number, number, number][] = [];
    for (const [a, set] of near) {
      let [x, y, z] = [0, 0, 0];
      for (const q of set) {
        x += p[q * 3]!;
        y += p[q * 3 + 1]!;
        z += p[q * 3 + 2]!;
      }
      next.push([a, x / set.size, y / set.size, z / set.size]);
    }
    for (const [a, x, y, z] of next) {
      const w = 0.6 * weight[a]!;
      p[a * 3]! += (x - p[a * 3]!) * w;
      p[a * 3 + 1]! += (y - p[a * 3 + 1]!) * w;
      p[a * 3 + 2]! += (z - p[a * 3 + 2]!) * w;
    }
  }
  for (let i = 0; i < first.length; i++)
    for (let k = 0; k < 3; k++) p[i * 3 + k] = p[first[i]! * 3 + k]!;
}

/** How far the hips come down with shorter legs, metres before scaling. */
export const legDrop = (b: Build): number => 0.888 * (1 - b.legs);

export type BuildId = 'boy' | 'girl' | 'older-man' | 'older-woman';
export const BUILDS: Readonly<Record<BuildId, Build>> = {
  boy: {
    scale: 0.72,
    head: 1.36,
    neck: 0.66,
    legs: 0.92,
    arms: 0.92,
    trunk: 0.95,
    shoulders: 0.76,
    hips: 0.86,
    thigh: 0.7,
    calf: 0.72,
    upperArm: 0.62,
    foreArm: 0.68,
    hand: 0.88,
    foot: 1,
    torso: { hips: [0.142, 0.112], waist: [0.13, 0.106], chest: [0.138, 0.108], k: 0.95 },
    smooth: 26,
    young: 1,
    stoop: 0,
  },
  girl: {
    scale: 0.7,
    head: 1.38,
    neck: 0.74,
    legs: 0.93,
    arms: 0.92,
    trunk: 0.95,
    shoulders: 0.86,
    hips: 0.88,
    thigh: 0.78,
    calf: 0.8,
    upperArm: 0.82,
    foreArm: 0.88,
    hand: 0.96,
    foot: 1,
    torso: { hips: [0.142, 0.112], waist: [0.128, 0.104], chest: [0.136, 0.106], k: 0.95 },
    smooth: 26,
    young: 1,
    stoop: 0,
  },
  'older-man': {
    scale: 0.95,
    head: 1.03,
    neck: 0.85,
    legs: 0.97,
    arms: 1,
    trunk: 0.95,
    shoulders: 0.86,
    hips: 0.95,
    thigh: 0.8,
    calf: 0.82,
    upperArm: 0.76,
    foreArm: 0.82,
    hand: 1,
    foot: 1,
    torso: { hips: [0.172, 0.14], waist: [0.172, 0.158], chest: [0.172, 0.13], k: 0.9 },
    smooth: 10,
    young: 0,
    stoop: 0.14,
  },
  'older-woman': {
    scale: 0.93,
    head: 1.05,
    neck: 0.9,
    legs: 0.95,
    arms: 0.98,
    trunk: 0.94,
    shoulders: 0.94,
    hips: 1,
    thigh: 0.88,
    calf: 0.9,
    upperArm: 0.95,
    foreArm: 0.95,
    hand: 1,
    foot: 1,
    torso: { hips: [0.178, 0.145], waist: [0.16, 0.142], chest: [0.158, 0.138], k: 0.85 },
    smooth: 14,
    young: 0,
    stoop: 0.16,
  },
};

/** Round glasses, on the head bone in front of the eyes. */
export function addGlasses(fig: Figure, b: Build): void {
  const head = fig.bones.get('Head');
  const eyes = fig.meshes.find((m) => /eyes/i.test((m.material as THREE.Material).name));
  if (!head || !eyes) return;
  fig.model.updateMatrixWorld(true);
  const home = fig.model.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < eyes.geometry.attributes.position!.count; i++) {
    eyes.getVertexPosition(i, v);
    box.expandByPoint(v.applyMatrix4(eyes.matrixWorld).applyMatrix4(home));
  }
  const frame = new THREE.MeshStandardMaterial({ color: 0x4a2733, roughness: 0.4 });
  const glasses = new THREE.Group();
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(g, frame);
    m.position.set(x, y, z);
    glasses.add(m);
    fig.owned.push(g);
  };
  for (const s of [-1, 1]) {
    add(new THREE.TorusGeometry(0.024, 0.003, 8, 24), s * 0.031, 0, 0);
    add(new THREE.BoxGeometry(0.003, 0.004, 0.09), s * 0.058, 0.004, -0.045);
  }
  add(new THREE.BoxGeometry(0.014, 0.004, 0.004), 0, 0, 0);
  fig.owned.push(frame);
  glasses.name = 'glasses';
  glasses.scale.setScalar(b.head * 1.12);
  glasses.position.set(0, (box.min.y + box.max.y) / 2, box.max.z + 0.02);
  // From the model's space into the head's.
  glasses.updateMatrix();
  glasses.matrix.premultiply(head.matrixWorld.clone().invert().multiply(fig.model.matrixWorld));
  glasses.matrixAutoUpdate = false;
  head.add(glasses);
}
