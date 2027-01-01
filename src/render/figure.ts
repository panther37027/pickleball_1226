/**
 * A posable copy of a character model: body, clothes, skin tone, hair, and the shape of a child or
 * an older person.
 */
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { type BuildId, type Build, BUILDS, addCap, addGlasses, legDrop, reshape } from './age';
import type { BodyId, GameAssets } from './assets';
import { bodyMaterial, clothingColors, isBody, isChild, paintFor, shirtPrint } from './clothes';
import { addPartyHat } from './partyHats';

export interface ModelLook {
  body: BodyId;
  /** A child or an older person, made from the adult body (see age.ts). */
  build?: BuildId;
  glasses?: boolean;
  /** A baseball cap's colour (worn by those with a build of their own). */
  cap?: number;
  /** A silly hat, by number: see partyHats.ts. */
  partyHat?: number;
  /** Skin colour: see SKINS. */
  skin: number;
  /** A hairstyle name from the hair file, or null for none. */
  hair: string | null;
  hairColor: number;
  /** A beard, in the hair's colour. */
  beard?: boolean;
  shirt: number;
  shorts: number;
  shoes: number;
  /** A Hawaiian shirt: the shirt colour, printed all over with flowers. */
  aloha?: boolean;
  /** Long trousers in the shorts' colour. */
  trousers?: boolean;
}

export const HAIRSTYLES = ['Hair_SimpleParted', 'Hair_Buzzed', 'Hair_Long', 'Hair_Buns'] as const;
export const MODEL_HAIR_COLORS = [0x2b1b0e, 0x6b4423, 0xc9a050, 0x141414, 0x8a3a1a];

export interface Figure {
  model: THREE.Object3D;
  bones: Map<string, THREE.Bone>;
  meshes: THREE.SkinnedMesh[];
  /** Materials and geometries this figure owns (not shared with others). */
  owned: { dispose(): void }[];
  /** How a child or older person differs from the adult model. */
  build: Build | null;
}

/**
 * For the shadows of anything with bones. Sharing three's own with things that have none makes it
 * check which shader to use again at every change from one to the other, many times a frame.
 */
export const FIGURE_SHADOW = new THREE.MeshDepthMaterial();

/** A posable copy of a body with clothes, skin tone and hair. */
export function buildFigure(assets: GameAssets, look: ModelLook, lod = false): Figure | null {
  const src = assets.bodies?.[look.body];
  if (!src) return null;
  const model = cloneSkinned((lod ? src.lod : src.full).scene);
  const meshes: THREE.SkinnedMesh[] = [];
  const owned: { dispose(): void }[] = [];
  const bones = new Map<string, THREE.Bone>();
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.set(o.name, o as THREE.Bone);
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    meshes.push(m);
    m.castShadow = !/brow|eye/i.test(m.name); // too small to see in a shadow
    m.customDepthMaterial = FIGURE_SHADOW;
    m.frustumCulled = false; // animated: the bind-pose bounds don't follow the pose
  });
  for (const m of meshes) {
    if (!isBody(m)) continue;
    // Own geometry object (shared attributes) so each player's clothes can differ.
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(m.geometry.attributes)) g.setAttribute(k, a);
    g.setIndex(m.geometry.index);
    g.setAttribute('color', new THREE.BufferAttribute(clothingColors(m, look), 4));
    if (look.aloha) g.setAttribute('uv', new THREE.BufferAttribute(shirtPrint(m), 2));
    m.geometry = g;
    const mat = bodyMaterial(
      assets.skins.get(look.body) ?? null,
      look.skin,
      look.aloha,
      paintFor(look),
    );
    m.material = mat;
    owned.push(g, mat);
  }
  for (const name of [look.hair, look.beard ? 'Hair_Beard' : null]) {
    const hairSrc = name ? assets.hair.get(name) : undefined;
    if (hairSrc) {
      const found: THREE.SkinnedMesh[] = [];
      cloneSkinned(hairSrc).traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) found.push(o as THREE.SkinnedMesh);
      });
      for (const h of found) {
        const sk = h.skeleton;
        // The loader makes names unique across the file ("Head_3"): match on the original name.
        const mapped = sk.bones.map(
          (b) => bones.get(b.name) ?? bones.get(b.name.replace(/_\d+$/, '')),
        );
        if (mapped.some((b) => !b)) continue;
        h.removeFromParent();
        h.bind(new THREE.Skeleton(mapped as THREE.Bone[], sk.boneInverses), h.bindMatrix);
        const mat = (h.material as THREE.MeshStandardMaterial).clone();
        mat.color.set(look.hairColor);
        h.material = mat;
        h.castShadow = false; // the head's shadow does for both
        h.customDepthMaterial = FIGURE_SHADOW;
        h.frustumCulled = false;
        owned.push(mat);
        model.add(h);
        meshes.push(h);
      }
    }
  }
  const fig: Figure = {
    model,
    bones,
    meshes,
    owned,
    build: look.build ? BUILDS[look.build] : null,
  };
  // Eyebrows follow the hair (the file's own are plain white, for tinting).
  for (const m of meshes) {
    if (!/brow/i.test(m.name)) continue;
    const mat = (m.material as THREE.MeshStandardMaterial).clone();
    mat.color.set(look.hairColor);
    // Children's are fainter: closer to their skin.
    if (isChild(look)) mat.color.lerp(new THREE.Color(look.skin), 0.45);
    else mat.color.multiplyScalar(0.8);
    m.material = mat;
    owned.push(mat);
  }
  if (fig.build) {
    reshape(fig, fig.build);
    if (look.glasses && !lod) addGlasses(fig, fig.build);
    if (look.cap !== undefined && !lod) addCap(fig, look.cap);
  }
  if (look.partyHat !== undefined) addPartyHat(fig, look.partyHat);
  if (fig.build) {
    model.scale.multiplyScalar(fig.build.scale);
    model.position.y -= legDrop(fig.build) * fig.build.scale;
  }
  shareSkeletons(meshes);
  return fig;
}

/**
 * Body, eyes, brows and hair come with a copy each of the same skeleton, differing only in how that
 * part's points were packed. With the packing moved to the part, one skeleton does for them all: it's
 * worked out and sent to the graphics card once a frame instead of once for each.
 */
function shareSkeletons(meshes: readonly THREE.SkinnedMesh[]): void {
  const kept: THREE.Skeleton[] = [];
  const m4 = new THREE.Matrix4();
  for (const m of meshes) {
    const { bones, boneInverses } = m.skeleton;
    const packing = new THREE.Matrix4();
    const same = kept.find((k) => {
      if (k.bones.length !== bones.length || k.bones.some((b, i) => b !== bones[i])) return false;
      packing.copy(k.boneInverses[0]!).invert().multiply(boneInverses[0]!);
      return k.boneInverses.every((inv, i) => {
        const { elements } = m4.multiplyMatrices(inv, packing);
        return elements.every((v, j) => Math.abs(v - boneInverses[i]!.elements[j]!) < 1e-4);
      });
    });
    if (same) m.bind(same, packing.multiply(m.bindMatrix));
    else kept.push(m.skeleton);
  }
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _bq = new THREE.Quaternion();
const _target = new THREE.Quaternion();

// ------------------------------------------------------------------ posing one once
// For the crowd. Players, posed every frame, use a Rig.

/** Turn a bone (in world space) so it points from itself toward `dir`, blended by `w`. */
export function aimBone(bone: THREE.Bone, child: THREE.Bone, dir: THREE.Vector3, w: number): void {
  if (w <= 0 || !bone.parent) return;
  bone.getWorldPosition(_a);
  child.getWorldPosition(_b);
  const cur = _b.sub(_a).normalize();
  _q.setFromUnitVectors(cur, dir.clone().normalize());
  bone.parent.getWorldQuaternion(_pq);
  bone.getWorldQuaternion(_bq);
  _target.copy(_pq).invert().multiply(_q).multiply(_bq);
  bone.quaternion.slerp(_target, w);
}

/** Rotate a bone about a world axis by `angle`. */
export function turnBone(bone: THREE.Bone | undefined, axis: THREE.Vector3, angle: number): void {
  if (!bone?.parent) return;
  _q.setFromAxisAngle(axis, angle);
  bone.parent.getWorldQuaternion(_pq);
  bone.getWorldQuaternion(_bq);
  bone.quaternion.copy(_pq.invert().multiply(_q).multiply(_bq));
}
