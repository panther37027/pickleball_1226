/**
 * Children and older people, made from the adult models: the bind pose is reshaped (shorter or
 * slimmer limbs, a bigger head, a softer torso) and the skeleton moved to match, so every
 * animation, swing and shirt colour still works.
 */
import * as THREE from 'three';
import { firstCopies, smoothNormals } from './assets';
import { isBody } from './clothes';
import type { Figure } from './figure';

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

export type BuildId = 'boy' | 'girl' | 'older-man' | 'older-woman' | 'bob';
const OLDER_MAN: Build = {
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
  stoop: 0.14,
};

export const BUILDS: Readonly<Record<BuildId, Build>> = {
  boy: {
    scale: 0.72,
    head: 1.3,
    neck: 0.85,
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
    stoop: 0,
  },
  girl: {
    scale: 0.7,
    head: 1.3,
    neck: 0.85,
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
    stoop: 0,
  },
  'older-man': OLDER_MAN,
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
    stoop: 0.16,
  },
  // Bob of the Hillside gym: the older man, a little shorter and stouter.
  bob: {
    ...OLDER_MAN,
    scale: 0.92,
    legs: 0.95,
    neck: 0.92,
    shoulders: 0.9,
    hips: 0.99,
    thigh: 0.9,
    calf: 0.88,
    upperArm: 0.84,
    foreArm: 0.87,
    torso: { hips: [0.185, 0.154], waist: [0.192, 0.18], chest: [0.182, 0.143], k: 0.9 },
  },
};

/** The room a mesh takes up, in the model's space. `keep` picks which points count. */
export function extent(
  fig: Figure,
  m: THREE.SkinnedMesh,
  keep: (i: number, at: THREE.Vector3) => boolean = () => true,
): THREE.Box3 {
  fig.model.updateMatrixWorld(true);
  const home = fig.model.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < m.geometry.attributes.position!.count; i++) {
    m.getVertexPosition(i, v);
    v.applyMatrix4(m.matrixWorld).applyMatrix4(home);
    if (keep(i, v)) box.expandByPoint(v);
  }
  return box;
}

/** Things worn on the head, by name: ModelCharacter draws them with the player. */
export const HEADWEAR = ['glasses', 'cap'] as const;

/** Fix something placed in the model's space to the head, to move with it. */
function wear(fig: Figure, head: THREE.Bone, o: THREE.Group): void {
  o.updateMatrix();
  o.matrix.premultiply(head.matrixWorld.clone().invert().multiply(fig.model.matrixWorld));
  o.matrixAutoUpdate = false;
  head.add(o);
}

const eyesOf = (fig: Figure) =>
  fig.meshes.find((m) => /eyes/i.test((m.material as THREE.Material).name));

/** Round glasses, on the head bone in front of the eyes. */
export function addGlasses(fig: Figure, b: Build): void {
  const head = fig.bones.get('Head');
  const eyes = eyesOf(fig);
  if (!head || !eyes) return;
  const box = extent(fig, eyes);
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
  wear(fig, head, glasses);
}

/** The skull above the eyes, without ears or nose, in the model's space. */
export function skullOf(fig: Figure): THREE.Box3 | null {
  const head = fig.bones.get('Head');
  const eyes = eyesOf(fig);
  const body = fig.meshes.find(isBody);
  if (!head || !eyes || !body) return null;
  const eyeLine = extent(fig, eyes).max.y;
  const { skinIndex, skinWeight } = body.geometry.attributes as Record<
    string,
    THREE.BufferAttribute
  >;
  const bone = body.skeleton.bones.indexOf(head);
  const skull = extent(fig, body, (i, at) => {
    if (at.y < eyeLine + 0.025) return false;
    for (let k = 0; k < 4; k++)
      if (skinIndex!.getComponent(i, k) === bone && skinWeight!.getComponent(i, k) > 0.5)
        return true;
    return false;
  });
  return skull.isEmpty() ? null : skull;
}

/** A baseball cap, fitted to the head: a dome, a button on top, and a curved peak over the eyes. */
export function addCap(fig: Figure, color: number): void {
  const head = fig.bones.get('Head');
  const skull = skullOf(fig);
  if (!head || !skull) return;
  const size = skull.getSize(new THREE.Vector3());
  const middle = skull.getCenter(new THREE.Vector3());
  /** Room for the hair. */
  const GAP = 0.016;
  const wide = size.x / 2 + GAP;
  const deep = size.z / 2 + GAP;
  const tall = size.y + GAP;

  const cloth = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
  const cap = new THREE.Group();
  cap.name = 'cap';
  const add = (g: THREE.BufferGeometry) => {
    cap.add(new THREE.Mesh(g, cloth));
    fig.owned.push(g);
  };
  add(new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(wide, tall, deep));
  add(
    new THREE.CylinderGeometry(1, 1, 0.022, 24, 1, true)
      .scale(wide, 1, deep)
      .translate(0, -0.011, 0),
  );
  add(new THREE.SphereGeometry(0.009, 8, 6).translate(0, tall, 0));
  // The peak: from round the front of the dome out over the eyes, its sides curving down.
  const peak = new THREE.CylinderGeometry(1, 1, 0.006, 32, 6);
  const p = peak.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [p.getX(i), p.getZ(i)];
    p.setXYZ(
      i,
      x * wide * 0.93,
      p.getY(i) - 0.006 - 0.03 * x * x - Math.max(0, z) * 0.014,
      z > 0 ? z * (deep + 0.075) : z * deep * 0.5,
    );
  }
  peak.computeVertexNormals();
  add(peak);
  fig.owned.push(cloth);
  cap.position.set(middle.x, skull.min.y, middle.z);
  cap.rotation.x = -0.06; // sitting back a little
  wear(fig, head, cap);
}
