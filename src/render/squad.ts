/**
 * All the players as one thing to draw.
 *
 * Each is built of a body, eyes, brows, hair, perhaps glasses, and a paddle, each with its own
 * material. Sent to the graphics card one by one, with shadows, that was up to 40 pieces a frame,
 * and it's the number of pieces that keeps a slow computer busy, far more than their size. Here
 * they're put into one shape. Each point knows its joint, its picture and its colours, and one
 * shader draws them all as the separate materials did.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type BodyLook, bodyLookOf } from './clothes';
import { FIGURE_SHADOW } from './figure';
import { PAINTED_SKIN } from './skin';

/** What a squad needs from a player. */
export interface SquadMember {
  /** Holds the figure; scaled for the player's height and build. */
  readonly root: THREE.Object3D;
  /** The skinned parts. */
  readonly skinned: readonly THREE.SkinnedMesh[];
  /** Solid parts: each fixed to a joint, or, for one that moves about, whatever has its place now. */
  readonly solid: readonly { mesh: THREE.Mesh; joint: THREE.Object3D | (() => THREE.Object3D) }[];
}

/** Joints in use, each with the matrix that takes a point from the resting pose to the joint. */
class Joints {
  readonly bones: THREE.Object3D[] = [];
  readonly inverses: THREE.Matrix4[] = [];
  /** Joints that change places: looked up afresh every frame. */
  readonly moving: [number, () => THREE.Object3D][] = [];
  index(bone: THREE.Object3D, inverse: THREE.Matrix4): number {
    const at = this.bones.findIndex(
      (b, i) =>
        b === bone &&
        this.inverses[i]!.elements.every((v, k) => Math.abs(v - inverse.elements[k]!) < 1e-5),
    );
    if (at >= 0) return at;
    this.inverses.push(inverse);
    return this.bones.push(bone) - 1;
  }
}

const IDENTITY = new THREE.Matrix4();
const colorOf = (m: THREE.Mesh) => (m.material as THREE.MeshStandardMaterial).color;

/** One part, in the resting pose, with everything its material said now on its points. */
function part(
  m: THREE.Mesh,
  member: SquadMember,
  joints: Joints,
  pictures: THREE.Texture[],
  fixedTo?: THREE.Object3D | (() => THREE.Object3D),
): THREE.BufferGeometry {
  const src = m.geometry;
  const material = m.material as THREE.MeshStandardMaterial;
  const body: BodyLook | null = bodyLookOf(material);
  const { position, normal, uv, color, skinIndex, skinWeight } = src.attributes as Record<
    string,
    THREE.BufferAttribute | undefined
  >;
  const n = position!.count;
  const out = {
    position: new Float32Array(n * 3),
    normal: new Float32Array(n * 3),
    uv: new Float32Array(n * 2),
    color: new Float32Array(n * 4),
    tint: new Float32Array(n * 4),
    part: new Float32Array(n * 3),
    skinIndex: new Uint16Array(n * 4),
    skinWeight: new Float32Array(n * 4),
  };
  let picture = -1;
  if (material.map) {
    picture = pictures.indexOf(material.map);
    if (picture < 0) picture = pictures.push(material.map) - 1;
  }
  const { x: wide, y: tall } = member.root.scale;
  const place = new THREE.Matrix4();
  const skinned = m as THREE.SkinnedMesh;
  const slots = new Map<number, number>();
  if (typeof fixedTo === 'function') {
    slots.set(0, joints.index(fixedTo(), IDENTITY));
    joints.moving.push([slots.get(0)!, fixedTo]);
  } else if (fixedTo) {
    place.copy(fixedTo.matrixWorld).invert().multiply(m.matrixWorld);
    slots.set(0, joints.index(fixedTo, IDENTITY));
  } else place.copy(skinned.bindMatrix);
  const p = new THREE.Vector3();
  const own = colorOf(m);
  const at = new THREE.Vector2();
  if (material.map?.matrixAutoUpdate) material.map.updateMatrix();
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(position!, i)
      .applyMatrix4(place)
      .toArray(out.position, i * 3);
    p.fromBufferAttribute(normal!, i)
      .transformDirection(place)
      .toArray(out.normal, i * 3);
    if (uv) at.fromBufferAttribute(uv, i);
    if (material.map) at.applyMatrix3(material.map.matrix);
    at.toArray(out.uv, i * 2);
    // Clothes and paint cover what's beneath (a = 1); skin, hair and eyes are the tint and picture.
    if (color)
      out.color.set(
        [color.getX(i), color.getY(i), color.getZ(i), color.itemSize === 4 ? color.getW(i) : 1],
        i * 4,
      );
    const t = body ? body.skin : own;
    out.tint.set([t.r, t.g, t.b, body ? body.paint : -1], i * 4);
    if (!color && !material.map) out.color.set([own.r, own.g, own.b, 1], i * 4);
    out.part.set([picture, material.roughness, (wide / tall) ** 2], i * 3);
    if (fixedTo) {
      out.skinIndex[i * 4] = slots.get(0)!;
      out.skinWeight[i * 4] = 1;
      continue;
    }
    for (let k = 0; k < 4; k++) {
      const w = skinWeight!.getComponent(i, k);
      if (w <= 0) continue;
      const from = skinIndex!.getComponent(i, k);
      let to = slots.get(from);
      if (to === undefined) {
        to = joints.index(skinned.skeleton.bones[from]!, skinned.skeleton.boneInverses[from]!);
        slots.set(from, to);
      }
      out.skinIndex[i * 4 + k] = to;
      out.skinWeight[i * 4 + k] = w;
    }
  }
  const g = new THREE.BufferGeometry();
  const SIZES = { position: 3, normal: 3, uv: 2, color: 4, tint: 4, part: 3 } as const;
  for (const [name, data] of Object.entries(out))
    g.setAttribute(name, new THREE.BufferAttribute(data, SIZES[name as keyof typeof SIZES] ?? 4));
  g.setIndex(src.index ? Array.from(src.index.array) : Array.from({ length: n }, (_, i) => i));
  return g;
}

/** Draws every part as its own material did: see bodyMaterial for the skin and clothes. */
function squadMaterial(pictures: readonly THREE.Texture[]): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide, // hair is seen from both sides
    shadowSide: THREE.BackSide,
  });
  const uniforms = {
    pictures: { value: [...pictures] },
    paintedSkin: { value: new THREE.Color(PAINTED_SKIN) },
  };
  const pick = pictures
    .map(
      (_, i) =>
        `${i ? 'else ' : ''}if ( vPart.x < ${i}.5 ) picture = textureGrad( pictures[ ${i} ], vAt, across, down );`,
    )
    .join('\n');
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 tint; attribute vec3 part;
        varying vec4 vTint; varying vec3 vPart; varying vec2 vAt;`,
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvTint = tint; vPart = part; vAt = uv;',
      )
      // The joints carry the player's height and build, which would tilt the shading.
      .replace(
        '#include <defaultnormal_vertex>',
        'objectNormal.y *= part.z;\n#include <defaultnormal_vertex>',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${pictures.length ? `uniform sampler2D pictures[ ${pictures.length} ];` : ''}
        uniform vec3 paintedSkin;
        varying vec4 vTint; varying vec3 vPart; varying vec2 vAt;`,
      )
      .replace(
        '#include <color_fragment>',
        `vec4 picture = vec4( 1.0 );
        vec2 across = dFdx( vAt ), down = dFdy( vAt );
        if ( vPart.x > -0.5 ) { ${pick} }
        if ( vTint.a >= 0.0 && vPart.x > -0.5 ) {
          vec3 stroke = pow( picture.rgb / paintedSkin, vec3( vTint.a ) );
          stroke.b = mix( stroke.b, max( stroke.b, min( stroke.r, stroke.g ) ), 0.8 );
          picture.rgb = stroke;
        }
        diffuseColor.rgb = mix( vTint.rgb * picture.rgb, vColor.rgb, vColor.a );`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPart.y;');
  };
  m.customProgramCacheKey = () => `squad-${pictures.length}`;
  return m;
}

export class Squad {
  readonly mesh: THREE.SkinnedMesh;

  constructor(members: readonly SquadMember[]) {
    const joints = new Joints();
    const pictures: THREE.Texture[] = [];
    const casting: THREE.BufferGeometry[] = [];
    const others: THREE.BufferGeometry[] = [];
    for (const member of members) {
      member.root.updateMatrixWorld(true); // solid parts are measured from their joints
      for (const m of member.skinned)
        (m.castShadow ? casting : others).push(part(m, member, joints, pictures));
      for (const { mesh, joint } of member.solid)
        (mesh.castShadow ? casting : others).push(part(mesh, member, joints, pictures, joint));
      member.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.visible = false;
      });
    }
    const geometry = mergeGeometries([...casting, ...others]);
    const cast = casting.reduce((n, g) => n + g.index!.count, 0);
    for (const g of [...casting, ...others]) g.dispose();
    this.mesh = new THREE.SkinnedMesh(geometry, squadMaterial(pictures));
    // The joints say where in the world everything goes.
    this.mesh.bindMode = THREE.DetachedBindMode;
    const skeleton = new THREE.Skeleton(joints.bones as THREE.Bone[], joints.inverses);
    const update = skeleton.update.bind(skeleton);
    skeleton.update = () => {
      for (const [i, now] of joints.moving) skeleton.bones[i] = now() as THREE.Bone;
      update();
    };
    this.mesh.bind(skeleton, IDENTITY);
    this.mesh.name = 'players';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.customDepthMaterial = FIGURE_SHADOW;
    // Hair and eyes come last, and aren't in the shadow: the head's does for them.
    this.mesh.onBeforeShadow = () => geometry.setDrawRange(0, cast);
    this.mesh.onAfterShadow = () => geometry.setDrawRange(0, Infinity);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.skeleton.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
