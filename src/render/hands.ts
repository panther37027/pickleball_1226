/**
 * Players' fingers never move: every clip they use holds them in one pose. Yet they're 40 of the 66
 * joints in the skeleton, each worked out and sent to the graphics card every frame for every player.
 * So the fingers are put in that pose once and joined to the hand, and their joints left out.
 */
import * as THREE from 'three';
import type { Figure } from './modelCharacter';

const FINGER = /^(thumb|index|middle|ring|pinky)_/;
/** Kept as places to aim by (which way the palm faces), though no longer moving anything. */
const LANDMARK = /^(middle|thumb)_01_/;

const trimmed = new WeakMap<THREE.AnimationClip, THREE.AnimationClip>();
/** The clip without its finger tracks, for a figure with still hands. */
export function withoutFingers(clip: THREE.AnimationClip): THREE.AnimationClip {
  let c = trimmed.get(clip);
  if (!c) {
    c = new THREE.AnimationClip(
      clip.name,
      clip.duration,
      clip.tracks.filter((t) => !FINGER.test(t.name)),
    );
    trimmed.set(clip, c);
  }
  return c;
}

/** Fix the fingers as they are at the start of `pose`, and take their joints out of the skeleton. */
export function stillHands(fig: Figure, pose: THREE.AnimationClip | undefined): void {
  for (const t of pose?.tracks ?? []) {
    const [name, property] = t.name.split('.');
    if (FINGER.test(t.name) && property === 'quaternion')
      fig.bones.get(name!)?.quaternion.fromArray(t.values);
  }
  fig.model.updateMatrixWorld(true);
  // Adults' hair comes with a skeleton of its own, made in another resting pose.
  for (const skeleton of new Set(fig.meshes.map((m) => m.skeleton)))
    joinFingers(
      fig,
      skeleton,
      fig.meshes.filter((m) => m.skeleton === skeleton),
    );
  for (const [name, b] of [...fig.bones]) {
    if (!FINGER.test(name) || LANDMARK.test(name)) continue;
    b.removeFromParent();
    fig.bones.delete(name);
  }
}

function joinFingers(
  fig: Figure,
  skeleton: THREE.Skeleton,
  meshes: readonly THREE.SkinnedMesh[],
): void {
  const { bones, boneInverses } = skeleton;
  const handOf = (name: string) => bones.findIndex((b) => b.name === `hand_${name.slice(-1)}`);

  /** For each finger joint: its hand, and where it takes a point, as if the hand alone moved it. */
  const joined = bones.map((b, i) => {
    if (!FINGER.test(b.name)) return null;
    const hand = handOf(b.name);
    if (hand < 0) return null;
    const to = boneInverses[hand]!.clone()
      .invert()
      .multiply(bones[hand]!.matrixWorld.clone().invert())
      .multiply(b.matrixWorld)
      .multiply(boneInverses[i]!);
    return { hand, to };
  });
  const kept = bones.map((_, i) => i).filter((i) => !joined[i]);
  const place = new Map(kept.map((from, i) => [from, i]));
  const smaller = new THREE.Skeleton(
    kept.map((i) => bones[i]!),
    kept.map((i) => boneInverses[i]!),
  );

  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (const m of meshes) {
    const src = m.geometry;
    const { position, normal, skinIndex, skinWeight } = src.attributes as Record<
      string,
      THREE.BufferAttribute
    >;
    const count = position!.count;
    const index = new Uint16Array(count * 4);
    const weight = new Float32Array(count * 4);
    const pos = new Float32Array(count * 3);
    const nor = new Float32Array(count * 3);
    const back = m.bindMatrix.clone().invert();
    let moved = false;
    for (let i = 0; i < count; i++) {
      p.fromBufferAttribute(position!, i);
      n.fromBufferAttribute(normal!, i);
      const at = p.clone().applyMatrix4(m.bindMatrix);
      const faces = n.clone().transformDirection(m.bindMatrix);
      const sum = new THREE.Vector3();
      const turn = new THREE.Vector3();
      let share = 0;
      let finger = false;
      let slot = -1;
      for (let k = 0; k < 4; k++) {
        const w = skinWeight!.getComponent(i, k);
        const from = skinIndex!.getComponent(i, k);
        const j = joined[from];
        const hand = j?.hand ?? from;
        const isHand = bones[hand]!.name.startsWith('hand_');
        if (w > 0 && isHand) {
          share += w;
          sum.addScaledVector(j ? v.copy(at).applyMatrix4(j.to) : at, w);
          turn.addScaledVector(j ? v.copy(faces).transformDirection(j.to) : faces, w);
          finger ||= j !== null;
          if (slot >= 0) {
            weight[i * 4 + slot]! += w; // the hand has a place already
            continue;
          }
          slot = k;
        }
        index[i * 4 + k] = w > 0 ? place.get(hand)! : 0;
        weight[i * 4 + k] = w;
      }
      if (finger) {
        p.copy(sum.divideScalar(share)).applyMatrix4(back);
        n.copy(turn).transformDirection(back);
        moved = true;
      }
      pos.set([p.x, p.y, p.z], i * 3);
      nor.set([n.x, n.y, n.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(src.attributes)) g.setAttribute(name, a);
    g.setIndex(src.index);
    g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    if (moved) {
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    }
    m.geometry = g;
    fig.owned.push(g);
    m.bind(smaller, m.bindMatrix);
  }
  skeleton.dispose();
}
