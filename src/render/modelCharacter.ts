/**
 * A player drawn with the Quaternius character models and animation library.
 *
 * Body movement (idle, jog, sprint, celebrations) comes from the animation clips. Two things are
 * done in code on top of them, because the free pack doesn't have them:
 *  - sideways shuffles and backpedals: the hips turn toward the direction of travel while the
 *    chest keeps facing the ball, and the jog plays backwards when moving away;
 *  - paddle swings: the whole body is posed frame by frame (strokes.ts), so the paddle meets the
 *    ball where and when the game says it does.
 * Clothes are painted per vertex from the skeleton (shirt, shorts, socks, shoes), so team
 * colours need no extra textures.
 */
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Vec3 } from '../sim/vec';
import { type BuildId, type Build, BUILDS, addGlasses, legDrop, reshape } from './age';
import type { BodyId, GameAssets } from './assets';
import { type FinalePose, type PlayerView, type ServePose, holdWeight } from './character';
import { stillHands, withoutFingers } from './hands';
import { PADDLE, buildPaddle } from './paddle';
import { PAINTED_SKIN } from './skin';
import { Rig } from './rig';
import type { SquadMember } from './squad';
import {
  P,
  READY_POSE,
  READY_TAU,
  SERVE_READY_POSE,
  type Stroke,
  bodyPose,
  ease,
  strokePose,
} from './strokes';

export interface ModelLook {
  body: BodyId;
  /** A child or an older person, made from the adult body (see age.ts). */
  build?: BuildId;
  glasses?: boolean;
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

/** The models face +z; our players face -z (see Character). */
const FACE_FIX = Math.PI;
const CELEBRATE_TIME = 1.2;
/** Speeds at which the walk and jog clips' feet don't slide (m/s). */
const WALK_SPEED = 1.4;
const JOG_SPEED = 3.2;
const SPRINT_SPEED = 5.2;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

// ------------------------------------------------------------------ clothes

type Cloth = 'skin' | 'shirt' | 'shorts' | 'sock' | 'shoe';

/** Where on a bone (0 = its start, 1 = its child) a vertex sits, in the bind pose. */
function along(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const ab = b.clone().sub(a);
  return ab.lengthSq() > 0 ? p.clone().sub(a).dot(ab) / ab.lengthSq() : 0;
}

/**
 * Per-vertex colour (rgb) and coverage (a): a=0 shows the skin texture, a=1 the clothing colour.
 * Decided by the bone that moves each vertex most, and how far along that bone it sits.
 */
export function clothingColors(mesh: THREE.SkinnedMesh, look: ModelLook): Float32Array {
  const g = mesh.geometry;
  const pos = g.attributes.position!;
  const idx = g.attributes.skinIndex!;
  const wt = g.attributes.skinWeight!;
  const bones = mesh.skeleton.bones;
  const bindPos = mesh.skeleton.boneInverses.map((inv) =>
    new THREE.Vector3().setFromMatrixPosition(inv.clone().invert()),
  );
  const at = (name: string) => {
    const i = bones.findIndex((b) => b.name === name);
    return i >= 0 ? bindPos[i]! : new THREE.Vector3();
  };
  const colors: Record<Exclude<Cloth, 'skin'>, THREE.Color> = {
    shirt: new THREE.Color(look.shirt),
    shorts: new THREE.Color(look.shorts),
    sock: new THREE.Color(0xf4f4f4),
    shoe: new THREE.Color(look.shoes),
  };
  const out = new Float32Array(pos.count * 4);
  const p = new THREE.Vector3();
  for (let v = 0; v < pos.count; v++) {
    let best = 0;
    let bw = -1;
    for (let k = 0; k < 4; k++) {
      const w = wt.getComponent(v, k);
      if (w > bw) {
        bw = w;
        best = idx.getComponent(v, k);
      }
    }
    const name = bones[best]?.name ?? '';
    p.fromBufferAttribute(pos, v).applyMatrix4(mesh.bindMatrix);
    const side = name.endsWith('_r') ? 'r' : 'l';
    let cloth: Cloth = 'skin';
    if (look.trousers && /^thigh_|^calf_/.test(name)) cloth = 'shorts';
    else if (/^spine_|^clavicle_/.test(name)) cloth = 'shirt';
    else if (name === 'pelvis') cloth = 'shorts';
    else if (name.startsWith('upperarm_'))
      cloth = along(p, at(`upperarm_${side}`), at(`lowerarm_${side}`)) < 0.42 ? 'shirt' : 'skin';
    else if (name.startsWith('thigh_'))
      cloth = along(p, at(`thigh_${side}`), at(`calf_${side}`)) < 0.62 ? 'shorts' : 'skin';
    else if (name.startsWith('calf_'))
      cloth = along(p, at(`calf_${side}`), at(`foot_${side}`)) > 0.82 ? 'sock' : 'skin';
    else if (/^foot_|^ball_/.test(name)) cloth = 'shoe';
    if (cloth !== 'skin') {
      const c = colors[cloth];
      // On a figure in a Hawaiian shirt, slightly less than full cover marks what isn't shirt.
      out.set([c.r, c.g, c.b, look.aloha && cloth !== 'shirt' ? 0.96 : 1], v * 4);
    }
  }
  return out;
}

/** Flowers and leaves over the shirt, laid out in metres by shirtPrint. */
const ALOHA_PRINT = `
  if ( vColor.a > 0.985 ) {
    vec2 grid = vUv * 9.0;
    vec3 ground = cloth;
    for ( int i = -1; i <= 1; i ++ ) for ( int j = -1; j <= 1; j ++ ) {
      vec2 cell = floor( grid ) + vec2( float( i ), float( j ) );
      float h = fract( sin( dot( cell, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
      float h2 = fract( h * 57.31 );
      vec2 d = grid - cell - vec2( 0.25 + 0.5 * h, 0.25 + 0.5 * h2 );
      float r = length( d );
      float a = atan( d.y, d.x ) + h * 6.2832;
      // Leaves behind, then five petals, then the middle.
      float leaf = 1.0 - smoothstep( 0.5, 0.58, r / ( 0.35 + 0.65 * pow( abs( cos( a ) ), 6.0 ) ) );
      cloth = mix( cloth, mix( ground * 0.45, vec3( 0.05, 0.22, 0.09 ), 0.5 ), leaf * 0.85 );
      float petal = 1.0 - smoothstep( 0.0, 0.05, r - 0.36 * ( 0.55 + 0.45 * abs( cos( a * 2.5 ) ) ) );
      vec3 bloom = h2 < 0.45 ? vec3( 0.95, 0.9, 0.8 ) : h2 < 0.72 ? vec3( 0.95, 0.62, 0.05 ) : vec3( 0.9, 0.2, 0.3 );
      cloth = mix( cloth, bloom, petal );
      cloth = mix( cloth, vec3( 0.95, 0.55, 0.02 ), 1.0 - smoothstep( 0.06, 0.09, r ) );
    }
  }`;

/** Where each point of the body falls on a flat piece of shirt cloth, metres: round it, and up. */
function shirtPrint(mesh: THREE.SkinnedMesh): Float32Array {
  const pos = mesh.geometry.attributes.position!;
  mesh.skeleton.bones[0]!.updateWorldMatrix(true, false);
  const unpack = new THREE.Matrix4()
    .copy(mesh.skeleton.bones[0]!.matrixWorld)
    .multiply(mesh.skeleton.boneInverses[0]!)
    .multiply(mesh.bindMatrix);
  const out = new Float32Array(pos.count * 2);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(unpack);
    // Sleeves lie flat along the arm; the rest wraps round.
    const sleeve = Math.abs(p.x) > 0.2;
    out.set(
      sleeve ? [p.x * 1.2, p.y * 0.7 + p.z] : [(Math.atan2(p.x, p.z) || 0) * 0.17, p.y],
      i * 2,
    );
  }
  return out;
}

/** A body's skin colour, and how strongly its painting shows. */
export interface BodyLook {
  skin: THREE.Color;
  paint: number;
}
/** What bodyMaterial was given, or null for any other material. */
export const bodyLookOf = (m: THREE.Material): BodyLook | null =>
  (m.userData.look as BodyLook | undefined) ?? null;

/**
 * The painted skin moved to another skin colour, keeping (and softening) its shading, mixed with
 * the clothing colours from the vertex colours.
 */
export function bodyMaterial(
  map: THREE.Texture | null,
  skin: number,
  aloha = false,
  /** How strongly the painting shows: 0 = plain skin. */
  paint = 0.75,
): THREE.MeshStandardMaterial {
  // The print has the texture coordinates, so a figure wearing it has plain skin.
  const m = new THREE.MeshStandardMaterial({
    map: aloha ? null : map,
    vertexColors: true,
    roughness: 0.72,
  });
  if (aloha) m.defines = { ...m.defines, USE_UV: '' };
  m.name = BODY_MATERIAL;
  const uniforms = {
    skinColor: { value: new THREE.Color(skin) },
    paintedSkin: { value: new THREE.Color(PAINTED_SKIN) },
    paint: { value: paint },
  };
  m.userData.skin = skin;
  m.userData.look = { skin: uniforms.skinColor.value, paint } satisfies BodyLook;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${SKIN_UNIFORMS}`)
      .replace(
        '#include <color_fragment>',
        `#ifdef USE_MAP
          vec3 stroke = pow( diffuseColor.rgb / paintedSkin, vec3( paint ) );
          // Keep the reds (lips, cheeks, nose) and the shading, but not the painting's yellow.
          stroke.b = mix( stroke.b, max( stroke.b, min( stroke.r, stroke.g ) ), 0.8 );
          diffuseColor.rgb = skinColor * stroke;
        #else
          diffuseColor.rgb = skinColor;
        #endif
        #if defined( USE_COLOR_ALPHA )
          vec3 cloth = vColor.rgb;
          ${aloha ? ALOHA_PRINT : ''}
          diffuseColor.rgb = mix( diffuseColor.rgb, cloth, vColor.a );
        #endif`,
      );
  };
  m.customProgramCacheKey = () => `pickleball-cloth${aloha ? '-aloha' : ''}`;
  return m;
}

const isChild = (look: ModelLook) => look.build === 'boy' || look.build === 'girl';
/** The faces are painted as adults, so children get a fainter version. */
const paintFor = (look: ModelLook) => (isChild(look) ? 0.35 : 0.75);

const BODY_MATERIAL = 'pickleball-body';
/** The body mesh (skin and clothes), as loaded or after buildFigure has repainted it. */
const isBody = (m: THREE.Mesh) =>
  !Array.isArray(m.material) && /Superhero|pickleball-body/.test(m.material.name);

// ------------------------------------------------------------------ building a figure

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

// ------------------------------------------------------------------ bone helpers

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _bq = new THREE.Quaternion();
const _target = new THREE.Quaternion();

// For figures posed once (the crowd). Players, posed every frame, use a Rig.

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
function turnBone(bone: THREE.Bone | undefined, axis: THREE.Vector3, angle: number): void {
  if (!bone?.parent) return;
  _q.setFromAxisAngle(axis, angle);
  bone.parent.getWorldQuaternion(_pq);
  bone.getWorldQuaternion(_bq);
  bone.quaternion.copy(_pq.invert().multiply(_q).multiply(_bq));
}

const UP = new THREE.Vector3(0, 1, 0);

// ------------------------------------------------------------------ the player

/** How many reactions there are to a point, won or lost (picked at random each point). */
export const CELEBRATE_STYLES = 3;

/** A direction in the player's own frame: x = right, y = up, z = forward. */
type Dir = [number, number, number];

const _axis = new THREE.Vector3();
const _side = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _hq = new THREE.Quaternion();
const _hw = new THREE.Quaternion();
const _foot = new THREE.Vector3();
const _wrist = new THREE.Vector3();
const BACK = ['spine_01', 'spine_02', 'spine_03'] as const;

/** The first mesh in a group. */
function meshIn(o: THREE.Object3D): THREE.Mesh | null {
  let found: THREE.Mesh | null = null;
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) found ??= c as THREE.Mesh;
  });
  return found;
}

export class ModelCharacter implements PlayerView, SquadMember {
  readonly root = new THREE.Group();
  private fig: Figure;
  private rig = new Rig(this.root);
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private bone: (n: string) => THREE.Bone | undefined;

  private lastFeet: Vec3 | null = null;
  private lastT = 0;
  private vel = new THREE.Vector3();
  private stroke: Stroke | null = null;
  /** The pose being shown, the one it's easing from, and what it's easing to. */
  private pose = bodyPose();
  private poseFrom = bodyPose();
  private poseTo = bodyPose();
  private showing: number | null = null;
  private easeStart = -Infinity;
  private easeTime = 0.3;
  /** How the paddle sits in the hand: its turn, and the middle of its face. */
  private grip = new THREE.Quaternion();
  private gripFace = new THREE.Vector3();
  /** Where the feet were before the body moved over them. */
  private stance = (['l', 'r'] as const).map((side) => ({
    side,
    at: new THREE.Vector3(),
    turn: new THREE.Quaternion(),
  }));
  private celebrateStart = -Infinity;
  private celebrateWin = true;
  /** Which reaction: see CelebrateStyle. */
  private celebrateStyle = 0;
  private hipYaw = 0;
  /** Each bone as the clips left it, before the turns and aiming done in code. */
  private clipPose = new Map<THREE.Bone, THREE.Quaternion>();
  private serve: ServePose | null = null;
  private finale: FinalePose | null = null;
  /** Holds the model, so it can sit on the ground or lie on its back. */
  private tilt = new THREE.Group();
  /** Points on the face in the head bone's own space, found in the bind pose. */
  private face: {
    eyes: THREE.Vector3;
    cheeks: Record<'l' | 'r', THREE.Vector3>;
  } | null = null;
  /** The paddle in the hand, and the one dropped on the ground by someone crying. */
  private paddle: THREE.Object3D | null = null;
  private dropped: THREE.Object3D | null = null;

  constructor(assets: GameAssets, fig: Figure) {
    this.fig = fig;
    stillHands(fig, assets.clips.get('Idle_Loop'));
    fig.model.rotation.y = FACE_FIX;
    this.tilt.add(fig.model);
    this.root.add(this.tilt);
    this.bone = (n) => fig.bones.get(n);
    for (const b of fig.bones.values()) this.clipPose.set(b, b.quaternion.clone());
    this.mixer = new THREE.AnimationMixer(fig.model);
    for (const name of [
      'Idle_Loop',
      'Crouch_Idle_Loop',
      'Walk_Loop',
      'Jog_Fwd_Loop',
      'Sprint_Loop',
      'Dance_Loop',
    ]) {
      const clip = assets.clips.get(name);
      if (!clip) continue;
      const a = this.mixer.clipAction(withoutFingers(clip));
      a.play();
      a.setEffectiveWeight(name === 'Idle_Loop' ? 1 : 0);
      this.actions.set(name, a);
    }
    this.pose.set(READY_POSE);
    this.addPaddle(fig);
    this.findFace();
  }

  /** A paddle in the right hand, built in the bind pose so it sits in the grip. */
  private addPaddle(fig: Figure): void {
    const hand = this.bone('hand_r');
    const mid = this.bone('middle_01_r');
    const thumb = this.bone('thumb_01_r');
    if (!hand || !mid || !thumb) return;
    fig.model.updateMatrixWorld(true);
    const h = hand.getWorldPosition(new THREE.Vector3());
    const fingers = mid.getWorldPosition(new THREE.Vector3()).sub(h).normalize();
    const toThumb = thumb.getWorldPosition(new THREE.Vector3()).sub(h).normalize();
    // Handshake grip: the paddle sticks out past the thumb side, its face parallel to the palm.
    const palm = new THREE.Vector3().crossVectors(fingers, toThumb).normalize();
    const axis = fingers.clone().addScaledVector(toThumb, 0.8).normalize();
    const side = new THREE.Vector3().crossVectors(axis, palm).normalize();
    const basis = new THREE.Matrix4().makeBasis(
      side,
      axis,
      new THREE.Vector3().crossVectors(side, axis),
    );
    const world = basis.setPosition(h.clone().addScaledVector(fingers, 0.06));

    // The hand closes around the middle of the handle; the butt cap sits just below the fist.
    const group = buildPaddle();
    group.position.y = -0.065;
    const paddle = new THREE.Group().add(group);
    paddle.matrixAutoUpdate = false;
    paddle.matrix.copy(hand.matrixWorld.clone().invert().multiply(world));
    hand.add(paddle);
    this.paddle = paddle;
    paddle.matrix.decompose(_a, this.grip, _b);
    this.gripFace.set(0, -0.065 + PADDLE.handleLength / 2 + PADDLE.length / 2, 0);
    this.gripFace.applyMatrix4(paddle.matrix);
    const floor = group.clone();
    floor.rotation.set(-Math.PI / 2, 0, 0.7);
    floor.position.set(0.62, 0.02, -0.15);
    floor.visible = false;
    this.root.add(floor);
    this.dropped = floor;
  }

  private findFace(): void {
    const head = this.bone('Head');
    if (!head) return;
    this.root.updateMatrixWorld(true);
    const h = head.getWorldPosition(new THREE.Vector3());
    const k = this.fig.build ? this.fig.build.scale * this.fig.build.head : 1;
    // The figure faces -z here.
    const at = (x: number, y: number, z: number) =>
      head.worldToLocal(new THREE.Vector3(h.x + x * k, h.y + y * k, h.z - z * k));
    this.face = {
      eyes: at(0, 0.1, 0.12),
      cheeks: { l: at(-0.06, 0, 0.17), r: at(0.06, 0, 0.17) },
    };
  }

  setFinale(pose: FinalePose | null): void {
    this.finale = pose;
  }

  /** The parts to draw, for a Squad. */
  get skinned(): readonly THREE.SkinnedMesh[] {
    return this.fig.meshes;
  }
  get solid(): SquadMember['solid'] {
    const out: { mesh: THREE.Mesh; joint: THREE.Object3D | (() => THREE.Object3D) }[] = [];
    const head = this.bone('Head');
    head?.getObjectByName('glasses')?.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) out.push({ mesh: o as THREE.Mesh, joint: head });
    });
    const held = this.paddle && meshIn(this.paddle);
    const dropped = this.dropped && meshIn(this.dropped);
    if (held && dropped)
      out.push({ mesh: held, joint: () => (this.dropped!.visible ? dropped : held) });
    return out;
  }

  eyes(): THREE.Vector3 {
    const head = this.bone('Head');
    if (!head || !this.face) return this.root.position.clone().setY(1.6);
    head.updateWorldMatrix(true, false);
    return head.localToWorld(this.face.eyes.clone());
  }

  /** The middle of the paddle's face, in the world. */
  paddleFace(out: THREE.Vector3): THREE.Vector3 {
    const hand = this.bone('hand_r');
    return hand ? hand.localToWorld(out.copy(this.gripFace)) : out.copy(this.root.position);
  }

  /** Losing the match: down on the ground, knees up, hands over the face, shoulders heaving. */
  private grieve(f: FinalePose, k: number): void {
    const lying = f.mood === 'lie';
    const pelvis = this.bone('pelvis');
    if (!pelvis) return;
    // Sitting, the hips come down to the ground; on their back, the hips' depth is their height.
    const hips = this.root.worldToLocal(this.rig.at(pelvis, new THREE.Vector3()));
    this.tilt.rotation.x = lying ? (Math.PI / 2) * k : 0;
    this.tilt.position.y = (lying ? 0.15 + hips.z : 0.13 - hips.y) * k;
    this.rig.moved(this.tilt);

    const sob = Math.sin(f.t * 11) * (0.6 + 0.4 * Math.sin(f.t * 1.7));
    const right = this.dirWorld([1, 0, 0]);
    this.rig.turn(this.bone('spine_01'), right, (lying ? 0 : -0.3) * k);
    this.rig.turn(this.bone('spine_02'), right, ((lying ? -0.08 : -0.32) + sob * 0.05) * k);
    this.rig.turn(this.bone('Head'), right, ((lying ? -0.2 : -0.3) + sob * 0.05) * k);
    for (const [s, x] of [
      ['l', -1],
      ['r', 1],
    ] as const) {
      const leg = (from: string, to: string, dir: Dir) => {
        const a = this.bone(`${from}_${s}`);
        const b = this.bone(`${to}_${s}`);
        if (a && b) this.rig.aim(a, b, this.dirWorld(dir), k);
      };
      leg('thigh', 'calf', [x * 0.17, 0.64, 0.75]);
      leg('calf', 'foot', [x * 0.03, -0.74, 0.6]);
      leg('foot', 'ball', [x * 0.1, -0.25, 1]);
      if (!this.face) continue;
      const head = this.bone('Head')!;
      const wrist = head.localToWorld(this.face.cheeks[s].clone());
      this.reachArm(s, wrist, this.dirWorld(lying ? [x, 0.1, 0.8] : [x * 0.6, -1, 0.3]), k);
      const hand = this.bone(`hand_${s}`);
      const mid = this.bone(`middle_01_${s}`);
      if (hand && mid)
        this.rig.aim(
          hand,
          mid,
          this.dirWorld(lying ? [-x * 0.25, 0.05, -1] : [-x * 0.25, 1, 0.1]),
          k,
        );
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.fig.model);
    for (const m of this.fig.meshes) m.skeleton.dispose();
    for (const o of this.fig.owned) o.dispose();
  }

  setServe(serve: ServePose | null): void {
    this.serve = serve;
  }

  setStroke(stroke: Stroke | null): void {
    this.stroke = stroke;
  }

  celebrate(win: boolean, simT: number, style = 0): void {
    this.celebrateStart = simT;
    this.celebrateWin = win;
    this.celebrateStyle = style % CELEBRATE_STYLES;
  }

  /** Player-frame direction → world direction. */
  private dirWorld([x, y, z]: Dir): THREE.Vector3 {
    return new THREE.Vector3(x, y, -z).applyQuaternion(this.root.quaternion);
  }

  /** How far the shoulders are turned from the way the player faces (radians, + = to the left). */
  private chestYaw(): number {
    const l = this.bone('upperarm_l');
    const r = this.bone('upperarm_r');
    if (!l || !r) return 0;
    const across = this.rig
      .at(r, _b)
      .sub(this.rig.at(l, _a))
      .applyQuaternion(_q.copy(this.root.quaternion).invert());
    return Math.atan2(-across.z, across.x);
  }

  /** Bend an arm so its wrist is at a point, the elbow toward `pole`. */
  private reachArm(side: 'l' | 'r', wrist: THREE.Vector3, pole: THREE.Vector3, w: number): void {
    const upper = this.bone(`upperarm_${side}`);
    const fore = this.bone(`lowerarm_${side}`);
    const hand = this.bone(`hand_${side}`);
    if (upper && fore && hand) this.rig.reach(upper, fore, hand, wrist, pole, w);
  }

  /** Bend the left arm so the hand is just above a point (holding the ball from the top). */
  private reachLeft(to: Vec3, w: number): void {
    // The wrist sits behind and above the ball; the fingers close over it. Elbow out and down.
    const wrist = new THREE.Vector3(to.x, to.y + 0.13, to.z).add(this.dirWorld([-0.05, 0, -0.07]));
    this.reachArm('l', wrist, this.dirWorld([-0.6, -0.8, 0]), w);
    const hand = this.bone('hand_l');
    const mid = this.bone('middle_01_l');
    if (hand && mid) this.rig.aim(hand, mid, this.dirWorld([0.25, -0.7, 0.6]), w);
  }

  update(feet: Vec3, faceToward: Vec3, simT: number, reducedMotion = false): void {
    let dt = simT - this.lastT;
    if (dt < 0 || dt > 0.5) dt = 0; // a new match, or a long pause
    if (this.lastFeet && dt > 1e-4) {
      const v = new THREE.Vector3(
        feet.x - this.lastFeet.x,
        0,
        feet.z - this.lastFeet.z,
      ).divideScalar(dt);
      this.vel.lerp(v, Math.min(1, dt * 10));
    }
    this.lastFeet = { ...feet };
    this.lastT = simT;

    this.root.position.set(feet.x, 0, feet.z);
    const dx = faceToward.x - feet.x;
    const dz = faceToward.z - feet.z;
    if (dx * dx + dz * dz > 1e-4) this.root.rotation.y = Math.atan2(-dx, -dz);
    const end = this.finale;
    const endW = end ? ease(clamp(end.settled, 0, 1)) : 0;
    const party = end?.mood === 'dance' ? endW : 0;
    const grief = end && end.mood !== 'dance' ? endW : 0;
    // Dancers turn this way and that.
    if (end && party > 0) this.root.rotation.y += Math.sin(end.t * 0.9) * party;
    this.tilt.position.set(0, 0, 0);
    this.tilt.rotation.set(0, 0, 0);
    if (this.paddle) this.paddle.visible = grief < 0.4;
    if (this.dropped) this.dropped.visible = grief >= 0.4;
    // Movement in the player's own frame: forward is toward the ball.
    const inv = this.root.quaternion.clone().invert();
    const local = this.vel.clone().applyQuaternion(inv);
    const fwd = -local.z;
    const side = local.x;
    const speed = Math.hypot(fwd, side);

    // --- Clip weights: idle (with a little crouch), walk, jog, sprint; after winning a point,
    // a dance, a fist pump or both arms up (see CELEBRATE_STYLES) ---
    const c = (simT - this.celebrateStart) / CELEBRATE_TIME;
    const celebrating = this.celebrateWin && c >= 0 && c <= 1 && speed < 1;
    const dancing = celebrating && this.celebrateStyle === 0 && !reducedMotion;
    const dance = end
      ? party
      : dancing
        ? Math.sin(Math.min(1, c * 4) * Math.PI * 0.5) * (c > 0.8 ? (1 - c) / 0.2 : 1)
        : 0;
    const armsUp = !end && celebrating && this.celebrateStyle !== 0 ? Math.sin(c * Math.PI) : 0;
    const run = clamp((speed - 0.25) / (JOG_SPEED - 0.25), 0, 1);
    const moving = clamp((speed - 0.2) / 0.4, 0, 1);
    const jogMix = clamp((speed - 1.3) / 1.0, 0, 1);
    const sprint = clamp((speed - JOG_SPEED) / (SPRINT_SPEED - JOG_SPEED), 0, 1);
    const set = (n: string, w: number) => this.actions.get(n)?.setEffectiveWeight(w);
    const still = (1 - moving) * (1 - dance);
    const walking = this.actions.has('Walk_Loop') ? 1 - jogMix : 0;
    set('Idle_Loop', still * (0.6 + 0.4 * grief));
    set('Crouch_Idle_Loop', still * 0.4 * (1 - grief));
    set('Walk_Loop', moving * walking * (1 - dance));
    set('Jog_Fwd_Loop', moving * (1 - walking) * (1 - sprint) * (1 - dance));
    set('Sprint_Loop', moving * (1 - walking) * sprint * (1 - dance));
    set('Dance_Loop', dance);
    // Backpedal: the walk and jog run backwards when moving away from the ball.
    const backwards = fwd < -0.3 * speed;
    const walk = this.actions.get('Walk_Loop');
    if (walk) walk.timeScale = (backwards ? -1 : 1) * clamp(speed / WALK_SPEED, 0.5, 1.4);
    const jog = this.actions.get('Jog_Fwd_Loop');
    if (jog) jog.timeScale = (backwards ? -1 : 1) * clamp(speed / JOG_SPEED, 0.55, 1.4);
    const spr = this.actions.get('Sprint_Loop');
    if (spr) spr.timeScale = clamp(speed / SPRINT_SPEED, 0.7, 1.3);
    // Undo last frame's turns first: the mixer only writes a bone when its clip value changes, so
    // on a bone the clip holds still the turns below would pile up (a slowly spinning torso).
    for (const [b, q] of this.clipPose) b.quaternion.copy(q);
    this.mixer.update(dt);
    for (const [b, q] of this.clipPose) q.copy(b.quaternion);
    this.rig.reset();
    if (end && grief > 0) {
      this.grieve(end, grief);
      return;
    }

    // --- Shuffle: hips turn toward the direction of travel, chest stays on the ball ---
    const along = backwards ? -fwd : fwd;
    const wantYaw =
      speed > 0.4 ? clamp(Math.atan2(-side, Math.max(along, 0.15)), -1.1, 1.1) * run : 0;
    this.hipYaw += (wantYaw - this.hipYaw) * Math.min(1, dt * 10);
    this.rig.turn(this.bone('pelvis'), UP, this.hipYaw);
    this.rig.turn(this.bone('spine_01'), UP, -this.hipYaw * 0.6);
    this.rig.turn(this.bone('spine_02'), UP, -this.hipYaw * 0.4);
    // The jog swings the shoulders from side to side: steady them while stepping sideways, and
    // more so with a ball held out to serve.
    const steady = moving * (this.serve ? 0.85 : speed > 0.1 ? 0.6 * Math.abs(side / speed) : 0);
    if (steady > 0) this.rig.turn(this.bone('spine_03'), UP, -this.chestYaw() * steady);

    // --- An older player's stoop, with the head still up ---
    const stoop = this.fig.build?.stoop ?? 0;
    if (stoop) {
      const across = this.dirWorld([1, 0, 0]);
      this.rig.turn(this.bone('spine_01'), across, -0.3 * stoop);
      this.rig.turn(this.bone('spine_02'), across, -0.3 * stoop);
      this.rig.turn(this.bone('spine_03'), across, -0.35 * stoop);
      this.rig.turn(this.bone('Head'), across, 0.75 * stoop);
    }

    // --- Losing a point: a slump, a shake of the head, or a look up at the sky ---
    if (!end && !this.celebrateWin && c >= 0 && c <= 1) {
      const k = Math.sin(c * Math.PI);
      const right = this.dirWorld([1, 0, 0]);
      if (this.celebrateStyle === 0) {
        this.rig.turn(this.bone('spine_02'), right, -0.35 * k);
        this.rig.turn(this.bone('Head'), right, -0.45 * k);
      } else if (this.celebrateStyle === 1) {
        this.rig.turn(this.bone('spine_02'), right, -0.15 * k);
        const shake = reducedMotion ? 0 : Math.sin(c * Math.PI * 6) * 0.4 * k;
        this.rig.turn(this.bone('Head'), UP, shake);
      } else {
        this.rig.turn(this.bone('spine_02'), right, 0.12 * k);
        this.rig.turn(this.bone('Head'), right, 0.4 * k);
      }
    }

    // --- Winning a point (not dancing): left arm up too for "both arms up" ---
    if (armsUp > 0 && this.celebrateStyle === 2) {
      const ul = this.bone('upperarm_l');
      const fl = this.bone('lowerarm_l');
      const hl = this.bone('hand_l');
      if (ul && fl && hl) {
        this.rig.aim(ul, fl, this.dirWorld([-0.35, 1, 0.1]), armsUp);
        this.rig.aim(fl, hl, this.dirWorld([-0.2, 1, 0]), armsUp);
      }
    }

    // --- Winning the match: every few seconds the dance breaks into both arms pumping overhead ---
    if (end && dance > 0) {
      const wave = Math.sin(end.t * 0.8 + 0.6);
      const up = dance * ease(clamp((wave - 0.15) / 0.35, 0, 1));
      const beat = Math.abs(Math.sin(end.t * 6.5));
      if (up > 0)
        for (const [s, x] of [
          ['l', -1],
          ['r', 1],
        ] as const) {
          const ul = this.bone(`upperarm_${s}`);
          const fl = this.bone(`lowerarm_${s}`);
          const hl = this.bone(`hand_${s}`);
          if (!ul || !fl || !hl) continue;
          this.rig.aim(ul, fl, this.dirWorld([x * 0.45, 0.7 + 0.5 * beat, 0.15]), up);
          this.rig.aim(fl, hl, this.dirWorld([x * (0.5 - 0.45 * beat), 1, 0.1]), up);
        }
      this.tilt.position.y = 0.09 * up * beat;
    }

    // --- Serving: the free hand holds the ball out over the paddle, then lets go ---
    const hold = holdWeight(this.serve);
    if (hold > 0) {
      this.rig.turn(this.bone('spine_03'), UP, -0.3 * hold); // bring the left shoulder forward
      this.reachLeft(this.serve!.hold, hold);
    }

    // --- The paddle: ready in front, or a stroke ---
    this.easePose(simT, feet, reducedMotion);
    if (dance > 0.5) return;
    const busy = this.stroke ? 1 : 0;
    this.poseBody(hold);
    const free = Math.max(busy, 1 - moving) * (1 - armsUp) * (1 - hold);
    this.poseArms(Math.max(busy, 1 - 0.5 * sprint), free);
    if (armsUp > 0) {
      // A fist pump: the paddle arm goes up (twice, unless motion is reduced).
      const pump = reducedMotion ? 1 : 0.75 + 0.25 * Math.abs(Math.cos(c * Math.PI * 3));
      const upper = this.bone('upperarm_r');
      const fore = this.bone('lowerarm_r');
      const hand = this.bone('hand_r');
      if (!upper || !fore || !hand) return;
      this.rig.aim(upper, fore, this.dirWorld([0.3, 1, 0.1]), armsUp);
      this.rig.aim(fore, hand, this.dirWorld([0.15, pump, 0.1]), armsUp);
    }
  }

  /** Work out the pose for now, easing over from the last one whenever something new starts. */
  private easePose(simT: number, feet: Vec3, reducedMotion: boolean): void {
    const { stroke } = this;
    const id = stroke ? stroke.id : this.serve ? -2 : -1;
    if (id !== this.showing) {
      if (this.showing !== null) this.easeStart = simT;
      this.showing = id;
      this.poseFrom.set(this.pose);
      this.easeTime = stroke ? 0.2 : 0.32;
    }
    let to: Float64Array = this.serve ? SERVE_READY_POSE : READY_POSE;
    let x = clamp((simT - this.easeStart) / this.easeTime, 0, 1);
    if (simT < this.easeStart) x = 1; // a new match
    if (stroke) {
      let at: Dir | null = null;
      if (stroke.at) {
        // From the feet, in the player's own frame and an adult's size.
        const k = this.size();
        const v = _a.set(stroke.at.x - feet.x, stroke.at.y, stroke.at.z - feet.z);
        v.applyQuaternion(_q.copy(this.root.quaternion).invert()).divide(this.root.scale);
        at = [v.x / k, v.y / k, -v.z / k];
      }
      to = strokePose(stroke, at, this.poseTo);
      if (reducedMotion) to[P.rise] = 0;
      // Whatever it's easing from, it's there by the time the ball is.
      if (stroke.tau > READY_TAU) x = Math.max(x, clamp(1 - (stroke.tau + 0.02) / READY_TAU, 0, 1));
    }
    const w = ease(x);
    for (let i = 0; i < to.length; i++) {
      const from = this.poseFrom[i]!;
      this.pose[i] = from + (to[i]! - from) * w;
    }
  }

  /** This figure's size next to an adult's (its root's own scale is on top of this). */
  private size(): number {
    return this.fig.build?.scale ?? 1;
  }

  /** Hips, back and knees, with the feet staying where the clip put them, or stepping to the ball. */
  private poseBody(serving: number): void {
    const p = this.pose;
    const k = this.size();
    const crouch = p[P.crouch]!;
    const rise = p[P.rise]!;
    const hips = p[P.hips]!;
    const moved = Math.abs(hips) + crouch + rise + Math.abs(p[P.shiftX]!) + Math.abs(p[P.shiftZ]!);
    const legs = moved > 0.002;
    if (legs)
      for (const s of this.stance) {
        const foot = this.bone(`foot_${s.side}`);
        if (!foot) continue;
        this.rig.at(foot, s.at);
        this.rig.turned(foot, s.turn);
      }
    this.tilt.position.set(p[P.shiftX]! * k, (rise - crouch) * k, -p[P.shiftZ]! * k);
    this.rig.moved(this.tilt);
    this.rig.turn(this.bone('pelvis'), UP, hips);
    // The shoulders turn further than the hips, shared along the back.
    const twist = (p[P.chest]! - hips) / 3;
    for (const n of BACK) this.rig.turn(this.bone(n), UP, twist);
    const lean = Math.hypot(p[P.leanSide]!, p[P.leanFwd]!);
    if (lean > 1e-3) {
      const axis = this.dirWorld([-p[P.leanFwd]!, 0, p[P.leanSide]!]).normalize();
      for (const n of BACK) this.rig.turn(this.bone(n), axis, lean / 3);
      this.rig.turn(this.bone('neck_01'), axis, -lean * 0.6);
    }
    // Eyes on the ball.
    this.rig.turn(this.bone('neck_01'), UP, -p[P.chest]! * 0.4 * (1 - serving));
    this.rig.turn(this.bone('Head'), UP, -p[P.chest]! * 0.45 * (1 - serving));
    if (!legs) return;
    const [sx, sz] = [p[P.shiftX]!, p[P.shiftZ]!];
    for (const s of this.stance) {
      const foot = this.bone(`foot_${s.side}`);
      const thigh = this.bone(`thigh_${s.side}`);
      const calf = this.bone(`calf_${s.side}`);
      if (!foot || !thigh || !calf) continue;
      // The foot on the ball's side steps out; the other stays behind.
      const step = (s.side === 'r') === sx > 0 ? 1.15 : 0.15;
      _foot.set(sx * step * k, rise * k, -sz * step * k);
      _foot.multiply(this.root.scale).applyQuaternion(this.root.quaternion).add(s.at);
      this.rig.reach(
        thigh,
        calf,
        foot,
        _foot,
        this.dirWorld([s.side === 'r' ? 0.25 : -0.25, 0, 1]),
        1,
      );
      this.rig.orient(foot, s.turn, 1);
    }
  }

  /** The paddle's face where the pose has it, and the other hand, as firmly as asked. */
  private poseArms(w: number, free: number): void {
    const p = this.pose;
    const k = this.size();
    const upper = this.bone('upperarm_r');
    const fore = this.bone('lowerarm_r');
    const hand = this.bone('hand_r');
    if (!upper || !fore || !hand) return;
    // Which way the hand must be turned for the paddle to point and face as it should.
    _axis.set(p[P.tip]!, p[P.tip + 1]!, -p[P.tip + 2]!).normalize();
    _b.set(p[P.palm]!, p[P.palm + 1]!, -p[P.palm + 2]!);
    _side.crossVectors(_axis, _b).normalize();
    _m.makeBasis(_side, _axis, _b.crossVectors(_side, _axis));
    _hw.setFromRotationMatrix(_m).premultiply(this.root.quaternion);
    _hw.multiply(_hq.copy(this.grip).invert());
    // And so where the wrist goes.
    const wrist = _wrist.set(p[P.face]!, p[P.face + 1]!, -p[P.face + 2]!).multiplyScalar(k);
    this.root.localToWorld(wrist);
    this.rig.at(hand, _a);
    const scale = _side.setFromMatrixColumn(hand.matrixWorld, 0).length();
    wrist.sub(_b.copy(this.gripFace).multiplyScalar(scale).applyQuaternion(_hw));
    this.rig.reach(
      upper,
      fore,
      hand,
      wrist,
      this.dirWorld([p[P.elbow]!, p[P.elbow + 1]!, p[P.elbow + 2]!]),
      w,
    );
    // Half the turn of the wrist happens along the forearm, as in a real arm.
    const along = this.rig.at(hand, _b).sub(this.rig.at(fore, _a)).normalize();
    _hq.copy(_hw).multiply(this.rig.turned(hand, _bq).invert());
    const turn = 2 * Math.atan2(_hq.x * along.x + _hq.y * along.y + _hq.z * along.z, _hq.w);
    const twist = turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI));
    const share = 0.5 * clamp((Math.PI - Math.abs(twist)) / 0.8, 0, 1);
    this.rig.turn(fore, _axis.copy(along), twist * share * w);
    this.rig.orient(hand, _hw, w);

    const off = p[P.offWeight]! * free;
    if (off <= 0) return;
    const to = _wrist.set(p[P.off]!, p[P.off + 1]!, -p[P.off + 2]!).multiplyScalar(k);
    this.reachArm('l', this.root.localToWorld(to), this.dirWorld([-0.6, -0.8, -0.1]), off);
  }
}

// ------------------------------------------------------------------ crowd

/** Drives every spectator at once: seconds, and how hard they're cheering (0..1). */
export const crowdMotion = { crowdTime: { value: 0 }, crowdCheer: { value: 0 } };
/** Per-vertex movement baked with each spectator (see bakeFigure), used by the crowd's shader. */
export const CROWD_ATTRIBUTES = [
  'crowdSway',
  'crowdHead',
  'crowdArms',
  'crowdSeed',
  'crowdSkin',
] as const;
/** What bodyMaterial's shader is given for one person's skin. */
const SKIN_UNIFORMS = 'uniform vec3 skinColor; uniform vec3 paintedSkin; uniform float paint;';

/**
 * Let a crowd material move its figures on the graphics card: hands shift a little, heads turn
 * now and then, and arms go up for a cheer, each spectator in their own time. The whole crowd
 * still draws as a few still meshes, with no skeletons to update. Bodies (`skins`) carry their skin
 * colour on the shape too (`crowdSkin`: the colour, and how strongly its painting shows).
 */
function moveCrowd(m: THREE.MeshStandardMaterial, skins: boolean): THREE.MeshStandardMaterial {
  const paint = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, renderer) => {
    paint.call(m, sh, renderer);
    Object.assign(sh.uniforms, crowdMotion);
    if (skins)
      sh.fragmentShader = sh.fragmentShader.replace(
        SKIN_UNIFORMS,
        `varying vec4 vCrowdSkin; uniform vec3 paintedSkin;
        #define skinColor vCrowdSkin.rgb
        #define paint vCrowdSkin.a`,
      );
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 crowdSway; attribute vec3 crowdHead; attribute vec3 crowdArms;
        attribute float crowdSeed;
        uniform float crowdTime; uniform float crowdCheer;
        ${skins ? 'attribute vec4 crowdSkin; varying vec4 vCrowdSkin;' : ''}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        ${skins ? 'vCrowdSkin = crowdSkin;' : ''}
        {
          float s = crowdSeed * 6.2832;
          float t = crowdTime;
          float up = smoothstep(crowdSeed * 0.35, 0.65 + crowdSeed * 0.35, crowdCheer);
          float sway = 0.5 + 0.5 * sin(t * (0.7 + 0.5 * crowdSeed) + s);
          // Glances: mostly still, with a slow turn one way or the other.
          float g = sin(t * 0.31 + s * 3.0) + sin(t * 0.47 + s * 5.0);
          float look = sign(g) * smoothstep(0.35, 1.3, abs(g));
          transformed += crowdSway * sway * (1.0 - up) + crowdHead * look * (1.0 - 0.6 * up);
          transformed += crowdArms * up * (0.88 + 0.12 * sin(t * 12.0 + s * 4.0));
          transformed.y += up * 0.07 * abs(sin(t * 7.0 + s));
        }`,
      );
  };
  m.customProgramCacheKey = () => `crowd${skins ? '-skins' : ''}:${key}`;
  return m;
}

/** Shared materials for baked crowd figures, so all of them merge into a few draw calls. */
const crowdMaterials = new Map<string, THREE.MeshStandardMaterial>();
function crowdMaterial(key: string, skins: boolean, make: () => THREE.MeshStandardMaterial) {
  let m = crowdMaterials.get(key);
  if (!m) {
    m = moveCrowd(make(), skins);
    crowdMaterials.set(key, m);
  }
  return m;
}
/** True for materials shared by every baked crowd (kept when a venue is unloaded). */
export const isCrowdMaterial = (m: THREE.Material): boolean =>
  [...crowdMaterials.values()].includes(m as THREE.MeshStandardMaterial);

/**
 * Changes a baked figure's pose before it's photographed. `aim` points a bone at a direction in the
 * figure's own frame (x = its left, y = up, z = forward); `step` is 0, then 1 a moment later, and
 * the crowd sways between the two.
 */
export type PoseTweak = (
  aim: (bone: string, child: string, dir: readonly [number, number, number]) => void,
  step: 0 | 1,
) => void;

/** Hands on the keys of a laptop, head down to the screen. */
export const TYPING: PoseTweak = (aim, step) => {
  aim('neck_01', 'Head', [0, 0.85, 0.5]);
  for (const [s, side] of [
    ['l', 1],
    ['r', -1],
  ] as const) {
    aim(`upperarm_${s}`, `lowerarm_${s}`, [side * 0.22, -0.93, 0.25]);
    // The hands go up and down in turn.
    const tap = (step === 0) === (s === 'l') ? 0.05 : -0.05;
    aim(`lowerarm_${s}`, `hand_${s}`, [side * -0.3, 0.02 + tap, 0.95]);
    aim(`hand_${s}`, `middle_01_${s}`, [side * -0.1, -0.25 - tap * 3, 0.95]);
  }
};

/** Sitting on the ground with legs crossed, hands on the knees. */
export const CROSS_LEGGED: PoseTweak = (aim, step) => {
  for (const [s, side] of [
    ['l', 1],
    ['r', -1],
  ] as const) {
    aim(`thigh_${s}`, `calf_${s}`, [side * 0.78, 0.12, 0.62]);
    // One shin goes in front of the other.
    aim(`calf_${s}`, `foot_${s}`, [side * -0.93, -0.13, s === 'l' ? 0.16 : -0.24]);
    aim(`foot_${s}`, `ball_${s}`, [side * -0.75, -0.2, 0.6]);
    const lift = step === (s === 'l' ? 1 : 0) ? 0.1 : 0;
    aim(`upperarm_${s}`, `lowerarm_${s}`, [side * 0.42, -0.86, 0.3]);
    aim(`lowerarm_${s}`, `hand_${s}`, [side * 0.2, -0.42 + lift, 0.88]);
    aim(`hand_${s}`, `middle_01_${s}`, [side * 0.05, -0.5 + lift, 0.85]);
  }
};

/**
 * A still figure for the crowd: the light body in one frame of a clip, baked into plain meshes
 * (no skeleton to update each frame). `place` positions it in the world. Three more poses are
 * baked as offsets from the first, for the shader to blend in: hands a moment later in the clip,
 * head turned, and arms up. `seed` (0..1) gives this one its own timing.
 */
export function bakeFigure(
  assets: GameAssets,
  look: ModelLook,
  clipName: string,
  time: number,
  place: (pelvis: THREE.Vector3) => THREE.Matrix4,
  seed = 0,
  tweak?: PoseTweak,
): THREE.Mesh[] {
  const fig = buildFigure(assets, look, true);
  const clip = assets.clips.get(clipName);
  if (!fig) return [];
  const mixer = new THREE.AnimationMixer(fig.model);
  if (clip) {
    mixer.clipAction(clip).play();
    mixer.setTime(time % clip.duration);
  }
  fig.model.updateMatrixWorld(true);
  const pose = (step: 0 | 1) => {
    fig.model.updateMatrixWorld(true);
    tweak?.((bone, child, dir) => {
      const b = fig.bones.get(bone);
      const to = fig.bones.get(child);
      if (b && to) aimBone(b, to, new THREE.Vector3(...dir), 1);
    }, step);
  };
  pose(0);
  const pelvis =
    fig.bones.get('pelvis')?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3();
  const to = place(pelvis);
  const out: THREE.Mesh[] = [];
  const v = new THREE.Vector3();
  /** Every mesh's vertices in the world, as the figure is posed now. */
  const shoot = (): Float32Array[] => {
    fig.model.updateMatrixWorld(true);
    return fig.meshes.map((m) => {
      const n = m.geometry.attributes.position!.count;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        m.getVertexPosition(i, v);
        v.applyMatrix4(m.matrixWorld).applyMatrix4(to);
        pos.set([v.x, v.y, v.z], i * 3);
      }
      return pos;
    });
  };
  const still = shoot();
  const rest = new Map([...fig.bones.values()].map((b) => [b, b.quaternion.clone()]));
  const restore = () => {
    for (const [b, q] of rest) b.quaternion.copy(q);
    fig.model.updateMatrixWorld(true);
  };
  if (clip) mixer.setTime((time + (tweak ? 0 : 0.8)) % clip.duration);
  pose(1);
  const swayed = shoot();
  restore();
  turnBone(fig.bones.get('Head'), UP, 0.5);
  const turned = shoot();
  restore();
  for (const s of ['l', 'r']) {
    const ua = fig.bones.get(`upperarm_${s}`);
    const fa = fig.bones.get(`lowerarm_${s}`);
    const ha = fig.bones.get(`hand_${s}`);
    if (!ua || !fa || !ha) continue;
    const outward = Math.sign(ua.getWorldPosition(v).x - pelvis.x) || 1;
    aimBone(ua, fa, new THREE.Vector3(outward * 0.45, 1, 0.15), 1);
    aimBone(fa, ha, new THREE.Vector3(outward * 0.1, 1, 0.1), 1);
  }
  const cheering = shoot();
  for (const [k, m] of fig.meshes.entries()) {
    if (/brow/i.test(m.name)) continue; // too small to see from the court
    const src = m.geometry;
    const pos = still[k]!;
    const offset = (to: Float32Array) =>
      new THREE.BufferAttribute(
        to.map((p, i) => p - pos[i]!),
        3,
      );
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (src.attributes.uv) g.setAttribute('uv', src.attributes.uv);
    if (src.attributes.color) g.setAttribute('color', src.attributes.color);
    g.setAttribute('crowdSway', offset(swayed[k]!));
    g.setAttribute('crowdHead', offset(turned[k]!));
    g.setAttribute('crowdArms', offset(cheering[k]!));
    g.setAttribute(
      'crowdSeed',
      new THREE.BufferAttribute(new Float32Array(pos.length / 3).fill(seed), 1),
    );
    // Keep triangles facing outward: a mirroring transform reverses their winding.
    const flip = new THREE.Matrix4().multiplyMatrices(to, m.matrixWorld).determinant() < 0;
    if (src.index && flip) {
      const idx = Uint32Array.from(src.index.array as ArrayLike<number>);
      for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2]!, idx[i + 1]!];
      g.setIndex(new THREE.BufferAttribute(idx, 1));
    } else g.setIndex(src.index);
    g.computeVertexNormals();
    const own = m.material as THREE.MeshStandardMaterial;
    const mat = isBody(m)
      ? crowdMaterial(
          // A Hawaiian shirt's wearer has plain skin, so men's and women's are the same.
          `body:${look.aloha ? 'aloha' : look.body}`,
          true,
          () => bodyMaterial(assets.skins.get(look.body) ?? null, look.skin, look.aloha),
        )
      : crowdMaterial(own.name, false, () => {
          const shared = own.clone();
          shared.color.set(0xffffff);
          shared.vertexColors = true;
          return shared;
        });
    // Colours go on the shape, so everyone's skin, hair and eyes are drawn together.
    const tone = isBody(m) ? new THREE.Color(look.skin) : own.color;
    const n = pos.length / 3;
    const c = new Float32Array(n * 4);
    for (let i = 0; i < n; i++)
      c.set([tone.r, tone.g, tone.b, isBody(m) ? paintFor(look) : 1], i * 4);
    g.setAttribute(isBody(m) ? 'crowdSkin' : 'color', new THREE.BufferAttribute(c, 4));
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = false;
    out.push(mesh);
  }
  for (const o of fig.owned) o.dispose();
  return out;
}
