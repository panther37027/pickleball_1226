/**
 * What a character model wears: clothes painted on by joint, a Hawaiian print, and the material
 * that moves its painted skin to another colour.
 */
import * as THREE from 'three';
import type { ModelLook } from './figure';
import { PAINTED_SKIN } from './skin';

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
export function shirtPrint(mesh: THREE.SkinnedMesh): Float32Array {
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

export const isChild = (look: ModelLook) => look.build === 'boy' || look.build === 'girl';
/** The faces are painted as adults, so children get a fainter version. */
export const paintFor = (look: ModelLook) => (isChild(look) ? 0.35 : 0.75);

const BODY_MATERIAL = 'pickleball-body';
/** The body mesh (skin and clothes), as loaded or after buildFigure has repainted it. */
export const isBody = (m: THREE.Mesh) =>
  !Array.isArray(m.material) && /Superhero|pickleball-body/.test(m.material.name);

/** What bodyMaterial's shader is given for one person's skin. */
export const SKIN_UNIFORMS =
  'uniform vec3 skinColor; uniform vec3 paintedSkin; uniform float paint;';
