/**
 * Painted lines on the ground that work out how much of each pixel they cover. A line far away is
 * thinner than a pixel, and comes out as dashes if it's only ever there or not.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Room round a line for its soft edge: wider than a pixel is on the ground at the far baseline. */
const SOFT = 0.2;

/** Lay a shape down, with each point's place in the line (from its middle) and the line's half size. */
function lay(
  g: THREE.BufferGeometry,
  place: (x: number, y: number) => readonly [number, number, number, number],
  x: number,
  z: number,
): THREE.BufferGeometry {
  const { position } = g.attributes;
  const n = position!.count;
  const at = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) at.set(place(position!.getX(i), position!.getY(i)), i * 4);
  g.setAttribute('line', new THREE.BufferAttribute(at, 4));
  return g.rotateX(-Math.PI / 2).translate(x, 0, z);
}

/** A straight line `w` across and `d` long (metres, along x and z), its middle at x, z. */
export const straight = (w: number, d: number, x: number, z: number): THREE.BufferGeometry =>
  lay(
    new THREE.PlaneGeometry(w + 2 * SOFT, d + 2 * SOFT),
    (px, py) => [px, py, w / 2, d / 2],
    x,
    z,
  );

/** Part of a circle: the line lies just inside radius `r`. Angles as for RingGeometry. */
export const curve = (
  w: number,
  r: number,
  x: number,
  z: number,
  from: number,
  sweep: number,
): THREE.BufferGeometry =>
  lay(
    new THREE.RingGeometry(r - w - SOFT, r + SOFT, 48, 1, from, sweep),
    (px, py) => [Math.hypot(px, py) - (r - w / 2), 0, w / 2, 1000],
    x,
    z,
  );

/** All the lines as one thing to draw, in a material of their own. */
export function paintLines(
  lines: THREE.BufferGeometry[],
  material: THREE.MeshBasicMaterial | THREE.MeshLambertMaterial,
  y: number,
): THREE.Mesh {
  material.transparent = true;
  material.depthWrite = false;
  material.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 line; varying vec4 vLine;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLine = line;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vLine;')
      .replace(
        '#include <color_fragment>',
        `vec2 px = max( fwidth( vLine.xy ), 1e-5 );
        vec2 cover = clamp( ( min( vLine.xy + px * 0.5, vLine.zw ) - max( vLine.xy - px * 0.5, - vLine.zw ) ) / px, 0.0, 1.0 );
        diffuseColor.a *= cover.x * cover.y;`,
      );
  };
  material.customProgramCacheKey = () => 'painted-lines';
  const mesh = new THREE.Mesh(mergeGeometries(lines), material);
  for (const g of lines) g.dispose();
  mesh.name = 'lines';
  mesh.position.y = y;
  mesh.renderOrder = -1; // under the net, shadows and rings, which are see-through as well
  mesh.userData.dynamic = true; // in one piece already
  return mesh;
}
