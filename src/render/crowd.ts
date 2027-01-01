/**
 * Spectators: figures baked into still shapes, a few meshes for a whole crowd, that the graphics
 * card moves a little, and more when they cheer.
 */
import * as THREE from 'three';
import type { GameAssets } from './assets';
import { MOST_WATCHERS, Watchers } from './watchers';
import { SKIN_UNIFORMS, bodyMaterial, isBody, paintFor } from './clothes';
import { type Figure, type ModelLook, aimBone, buildFigure } from './figure';

const UP = new THREE.Vector3(0, 1, 0);

/** Which way every spectator is looking. */
export const watchers = new Watchers();
/** Drives every spectator at once: seconds, how hard they're cheering (0..1), and their heads. */
export const crowdMotion = {
  crowdTime: { value: 0 },
  crowdCheer: { value: 0 },
  crowdLook: { value: watchers.turns },
};
/**
 * Per-vertex movement baked with each spectator (see bakeFigure), used by the crowd's shader.
 * crowdHead: the way to the neck (x, z), and how much the point turns with the head. crowdSeed:
 * their own timing, and their place among the watchers.
 */
export const CROWD_ATTRIBUTES = [
  'crowdSway',
  'crowdHead',
  'crowdArms',
  'crowdSeed',
  'crowdSkin',
] as const;

/**
 * Let a crowd material move its figures on the graphics card: hands shift a little, heads follow
 * the ball, and arms go up for a cheer, each spectator in their own time. The whole crowd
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
        attribute vec2 crowdSeed;
        uniform float crowdTime; uniform float crowdCheer;
        uniform float crowdLook[ ${MOST_WATCHERS} ];
        ${skins ? 'attribute vec4 crowdSkin; varying vec4 vCrowdSkin;' : ''}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        ${skins ? 'vCrowdSkin = crowdSkin;' : ''}
        {
          float own = crowdSeed.x;
          float s = own * 6.2832;
          float t = crowdTime;
          float up = smoothstep(own * 0.35, 0.65 + own * 0.35, crowdCheer);
          float sway = 0.5 + 0.5 * sin(t * (0.7 + 0.5 * own) + s);
          // The head turns about the neck.
          float turn = crowdLook[ int(crowdSeed.y + 0.5) ] * crowdHead.z * (1.0 - 0.6 * up);
          vec2 d = -crowdHead.xy;
          float c = cos(turn), n = sin(turn);
          transformed.xz += vec2(c * d.x + n * d.y, c * d.y - n * d.x) - d;
          transformed += crowdSway * sway * (1.0 - up);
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

/** Bend an arm so its wrist is at a point (in the world), the elbow hanging down. */
function reachFor(fig: Figure, side: 'l' | 'r', wrist: THREE.Vector3): void {
  const [upper, fore, hand] = [`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`].map((n) =>
    fig.bones.get(n),
  );
  if (!upper || !fore || !hand) return;
  fig.model.updateMatrixWorld(true);
  const at = (b: THREE.Bone) => b.getWorldPosition(new THREE.Vector3());
  const [a, b, c] = [at(upper), at(fore), at(hand)];
  const [l1, l2] = [a.distanceTo(b), b.distanceTo(c)];
  const to = wrist.clone().sub(a);
  const far = Math.min(to.length(), (l1 + l2) * 0.98);
  to.normalize();
  const along = (l1 * l1 - l2 * l2 + far * far) / (2 * far);
  const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const down = new THREE.Vector3(side === 'l' ? 0.35 : -0.35, -1, 0);
  down.addScaledVector(to, -down.dot(to)).normalize();
  const elbow = to.clone().multiplyScalar(along).addScaledVector(down, out);
  aimBone(upper, fore, elbow, 1);
  aimBone(fore, hand, to.multiplyScalar(far).sub(elbow), 1);
}

/** Both hands together in front of the chest, round a phone. */
function holdPhone(fig: Figure, step: 0 | 1): void {
  fig.model.updateMatrixWorld(true);
  const at = (n: string) => fig.bones.get(n)!.getWorldPosition(new THREE.Vector3());
  const [l, r] = [at('upperarm_l'), at('upperarm_r')];
  // Everything in proportion: children have shorter arms.
  const arm = l.distanceTo(at('lowerarm_l')) + at('lowerarm_l').distanceTo(at('hand_l'));
  const middle = l.add(r).multiplyScalar(0.5);
  for (const [s, side] of [
    ['l', 1],
    ['r', -1],
  ] as const) {
    const lift = step * 0.025; // thumbs at work
    reachFor(
      fig,
      s,
      middle.clone().add(new THREE.Vector3(side * 0.15, lift - 0.32, 0.6).multiplyScalar(arm)),
    );
    const [hand, knuckle] = [fig.bones.get(`hand_${s}`)!, fig.bones.get(`middle_01_${s}`)!];
    fig.model.updateMatrixWorld(true);
    aimBone(hand, knuckle, new THREE.Vector3(side * -0.35, 0.8, 0.45), 1);
  }
}

/** Bigger than life, or it would be lost from the court. Metres: wide, tall, thick. */
const PHONE = [0.09, 0.18, 0.012] as const;

/** A phone between the hands, upright, its screen to their face. It goes with the right one. */
function givePhone(fig: Figure): void {
  const at = (n: string) => fig.bones.get(n)!.getWorldPosition(new THREE.Vector3());
  const middle = at('middle_01_l').add(at('middle_01_r')).multiplyScalar(0.5);
  const toFace = at('Head').addScaledVector(UP, 0.1).sub(middle).normalize();
  const across = new THREE.Vector3().crossVectors(UP, toFace).normalize();
  const place = new THREE.Matrix4()
    .makeBasis(across, new THREE.Vector3().crossVectors(toFace, across), toFace)
    .setPosition(middle.addScaledVector(UP, 0.05));
  const bone = fig.bones.get('hand_r')!;
  const [w, tall, thick] = PHONE;
  for (const [color, size, z] of [
    [0x15181c, [w, tall, thick], 0],
    [0xbfe0ff, [w * 0.88, tall * 0.92, 0.002], thick / 2 + 0.001],
  ] as const) {
    const g = new THREE.BoxGeometry(...size).translate(0, 0, z).applyMatrix4(place);
    const n = g.attributes.position!.count;
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(n * 4), 4));
    const weight = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) weight[i * 4] = 1;
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
    m.name = 'phone';
    const mesh = new THREE.SkinnedMesh(g, m);
    mesh.name = 'phone';
    mesh.bind(new THREE.Skeleton([bone], [bone.matrixWorld.clone().invert()]), new THREE.Matrix4());
    fig.model.add(mesh);
    fig.meshes.push(mesh);
    fig.owned.push(g, m);
  }
}

/** For each point (at `pos`, in the world): the way to the neck, and how much it turns with the head. */
function headTurn(m: THREE.SkinnedMesh, pos: Float32Array, neck: THREE.Vector3): Float32Array {
  const { skinIndex, skinWeight } = m.geometry.attributes as Record<string, THREE.BufferAttribute>;
  const share = m.skeleton.bones.map((b) =>
    /^Head/.test(b.name) ? 1 : b.name === 'neck_01' ? 0.45 : 0,
  );
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length / 3; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++)
      w += skinWeight!.getComponent(i, k) * (share[skinIndex!.getComponent(i, k)] ?? 0);
    out.set([neck.x - pos[i * 3]!, neck.z - pos[i * 3 + 2]!, w], i * 3);
  }
  return out;
}

/**
 * A still figure for the crowd: the light body in one frame of a clip, baked into plain meshes
 * (no skeleton to update each frame). `place` positions it in the world. Two more poses are
 * baked as offsets from the first, for the shader to blend in: hands a moment later in the clip,
 * and arms up. `seed` (0..1) gives this one its own timing.
 */
export function bakeFigure(
  assets: GameAssets,
  look: ModelLook,
  clipName: string,
  time: number,
  place: (pelvis: THREE.Vector3) => THREE.Matrix4,
  seed = 0,
  tweak?: PoseTweak,
  phone = false,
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
    if (phone) holdPhone(fig, step);
  };
  pose(0);
  if (phone) {
    fig.model.updateMatrixWorld(true);
    givePhone(fig);
  }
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
  const neck = (
    fig.bones.get('neck_01')?.getWorldPosition(new THREE.Vector3()) ?? pelvis.clone()
  ).applyMatrix4(to);
  const facing = new THREE.Vector3(0, 0, 1).transformDirection(to);
  const seat = watchers.add({ x: neck.x, z: neck.z, yaw: Math.atan2(facing.x, facing.z), seed });
  const rest = new Map([...fig.bones.values()].map((b) => [b, b.quaternion.clone()]));
  const restore = () => {
    for (const [b, q] of rest) b.quaternion.copy(q);
    fig.model.updateMatrixWorld(true);
  };
  if (clip) mixer.setTime((time + (tweak ? 0 : 0.8)) % clip.duration);
  pose(1);
  const swayed = shoot();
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
    g.setAttribute('crowdHead', new THREE.BufferAttribute(headTurn(m, pos, neck), 3));
    g.setAttribute('crowdArms', offset(cheering[k]!));
    const own = new Float32Array((pos.length / 3) * 2);
    for (let i = 0; i < own.length; i += 2) own.set([seed, seat], i);
    g.setAttribute('crowdSeed', new THREE.BufferAttribute(own, 2));
    // Keep triangles facing outward: a mirroring transform reverses their winding.
    const flip = new THREE.Matrix4().multiplyMatrices(to, m.matrixWorld).determinant() < 0;
    if (src.index && flip) {
      const idx = Uint32Array.from(src.index.array as ArrayLike<number>);
      for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2]!, idx[i + 1]!];
      g.setIndex(new THREE.BufferAttribute(idx, 1));
    } else g.setIndex(src.index);
    g.computeVertexNormals();
    const material = m.material as THREE.MeshStandardMaterial;
    const mat = isBody(m)
      ? crowdMaterial(
          // A Hawaiian shirt's wearer has plain skin, so men's and women's are the same.
          `body:${look.aloha ? 'aloha' : look.body}`,
          true,
          () => bodyMaterial(assets.skins.get(look.body) ?? null, look.skin, look.aloha),
        )
      : crowdMaterial(material.name, false, () => {
          const shared = material.clone();
          shared.color.set(0xffffff);
          shared.vertexColors = true;
          return shared;
        });
    // Colours go on the shape, so everyone's skin, hair and eyes are drawn together.
    const tone = isBody(m) ? new THREE.Color(look.skin) : material.color;
    const n = pos.length / 3;
    const c = new Float32Array(n * 4);
    // A party hat has colours of its own.
    const painted = isBody(m) ? undefined : src.attributes.color;
    for (let i = 0; i < n; i++) {
      const rgb = painted
        ? [painted.getX(i), painted.getY(i), painted.getZ(i)]
        : [tone.r, tone.g, tone.b];
      c.set([...rgb, isBody(m) ? paintFor(look) : 1], i * 4);
    }
    g.setAttribute(isBody(m) ? 'crowdSkin' : 'color', new THREE.BufferAttribute(c, 4));
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = m.name;
    mesh.castShadow = false;
    out.push(mesh);
  }
  for (const o of fig.owned) o.dispose();
  return out;
}
