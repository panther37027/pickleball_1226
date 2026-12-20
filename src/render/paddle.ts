/**
 * A pickleball paddle at real size: a stretched rectangle with rounded corners (about
 * 16 × 7.5 in overall, the USA Pickleball limits are 17 in long and 24 in length + width),
 * a dark edge guard, a short neck and a wrapped handle with a butt cap.
 *
 * Built standing up: the handle's end is at the origin, the paddle points along +y, and the
 * face's flat sides face ±z. Used by both the character models and the built-in figure.
 */
import * as THREE from 'three';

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

export interface PaddleParts {
  group: THREE.Group;
  /** Geometries and materials to dispose with the paddle. */
  owned: { dispose(): void }[];
}

export function buildPaddle(faceColor = 0xf2f2f2, edgeColor = 0x1e1e1e): PaddleParts {
  const group = new THREE.Group();
  group.name = 'paddle';
  const edgeMat = new THREE.MeshStandardMaterial({ color: edgeColor, roughness: 0.55 });
  const faceMat = new THREE.MeshStandardMaterial({ color: faceColor, roughness: 0.45 });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.9 });

  // Edge guard: the full outline, a touch thicker than the face so it shows as a rim.
  const edge = new THREE.Mesh(slab(faceShape(0), PADDLE.thickness), edgeMat);
  // Face: inset from the edge, a hair proud of it on both sides so it reads clearly.
  const face = new THREE.Mesh(slab(faceShape(0.006), PADDLE.thickness + 0.0012), faceMat);
  // Neck (throat) between face and handle.
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.03, PADDLE.thickness), edgeMat);
  neck.position.y = PADDLE.handleLength - 0.01;
  // Handle: octagonal grip with a butt cap.
  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0165, 0.0165, PADDLE.handleLength - 0.01, 8),
    gripMat,
  );
  grip.position.y = (PADDLE.handleLength - 0.01) / 2;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.008, 8), edgeMat);
  cap.position.y = 0.004;
  for (const m of [edge, face, neck, grip, cap]) m.castShadow = true;
  group.add(edge, face, neck, grip, cap);
  return {
    group,
    owned: [
      edge.geometry,
      face.geometry,
      neck.geometry,
      grip.geometry,
      cap.geometry,
      edgeMat,
      faceMat,
      gripMat,
    ],
  };
}
