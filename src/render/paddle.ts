/**
 * A pickleball paddle at real size: a stretched rectangle with rounded corners (about
 * 16 × 7.5 in overall, the USA Pickleball limits are 17 in long and 24 in length + width),
 * a dark edge guard, a short neck and a wrapped handle with a butt cap.
 *
 * Built standing up: the handle's end is at the origin, the paddle points along +y, and the
 * face's flat sides face ±z. Used by both the character models and the built-in figure.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const PADDLE = {
  length: 0.405,
  width: 0.19,
  handleLength: 0.13,
  thickness: 0.014,
} as const;

/** The face outline: a rectangle with big rounded top corners and smaller ones by the neck. */
function faceShape(inset: number): THREE.Shape {
  const w = PADDLE.width / 2 - inset;
  const y0 = PADDLE.handleLength - 0.005 + inset;
  const y1 = PADDLE.length - inset;
  const rTop = 0.05 - inset * 0.5;
  const rBottom = 0.03 - inset * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-w + rBottom, y0);
  s.lineTo(w - rBottom, y0);
  s.quadraticCurveTo(w, y0, w, y0 + rBottom);
  s.lineTo(w, y1 - rTop);
  s.quadraticCurveTo(w, y1, w - rTop, y1);
  s.lineTo(-w + rTop, y1);
  s.quadraticCurveTo(-w, y1, -w, y1 - rTop);
  s.lineTo(-w, y0 + rBottom);
  s.quadraticCurveTo(-w, y0, -w + rBottom, y0);
  return s;
}

function slab(shape: THREE.Shape, depth: number): THREE.ExtrudeGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.0015,
    bevelSize: 0.0015,
    bevelSegments: 1,
    curveSegments: 6,
  });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** Paddles are all alike but for their colours, so they share. */
const shapes = new Map<string, THREE.BufferGeometry>();
let material: THREE.Material | null = null;

/** One mesh with its colours in the points, so a paddle is a single thing to draw. */
export function buildPaddle(faceColor = 0xf2f2f2, edgeColor = 0x1e1e1e): THREE.Group {
  const key = `${faceColor}|${edgeColor}`;
  const geometry = shapes.get(key) ?? paddleShape(faceColor, edgeColor);
  shapes.set(key, geometry);
  material ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
  const paddle = new THREE.Mesh(geometry, material);
  paddle.castShadow = true;
  const group = new THREE.Group().add(paddle);
  group.name = 'paddle';
  return group;
}

function paddleShape(faceColor: number, edgeColor: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, color: number, y = 0) => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.translate(0, y, 0);
    const c = new THREE.Color(color);
    const n = flat.attributes.position!.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
    flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(flat);
    if (flat !== g) g.dispose();
  };
  // Edge guard: the full outline, a touch thicker than the face so it shows as a rim.
  add(slab(faceShape(0), PADDLE.thickness), edgeColor);
  // Face: inset from the edge, a hair proud of it on both sides so it reads clearly.
  add(slab(faceShape(0.006), PADDLE.thickness + 0.0012), faceColor);
  // Neck (throat) between face and handle.
  add(new THREE.BoxGeometry(0.036, 0.03, PADDLE.thickness), edgeColor, PADDLE.handleLength - 0.01);
  // Handle: octagonal grip with a butt cap.
  const grip = PADDLE.handleLength - 0.01;
  add(new THREE.CylinderGeometry(0.0165, 0.0165, grip, 8), 0x2a2a2a, grip / 2);
  add(new THREE.CylinderGeometry(0.019, 0.019, 0.008, 8), edgeColor, 0.004);
  const geometry = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return geometry;
}
