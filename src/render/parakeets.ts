/**
 * A flock of rose-ringed parakeets, which really do fly wild on Oʻahu: bright green, long tails,
 * fast and noisy. They cross in front of whichever way the camera looks.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RareEvent } from './rareEvent';

export const FLOCK = 18;
export const FLOCK_TIME = 11;
const REACH = 62;

const paint = (g: THREE.BufferGeometry, color: number): THREE.BufferGeometry => {
  const flat = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color);
  const n = flat.attributes.position!.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  flat.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return flat;
};

/** Body, head, red beak and long tail; flies toward +x. About half a metre long. */
function bodyGeometry(): THREE.BufferGeometry {
  const body = new THREE.SphereGeometry(1, 8, 6).scale(0.13, 0.055, 0.055);
  const head = new THREE.SphereGeometry(1, 7, 5).scale(0.05, 0.047, 0.045).translate(0.13, 0.02, 0);
  const beak = new THREE.ConeGeometry(0.02, 0.05, 5)
    .rotateZ(-Math.PI / 2 - 0.5)
    .translate(0.185, 0.008, 0);
  const tail = new THREE.ConeGeometry(0.035, 0.32, 4)
    .rotateZ(Math.PI / 2)
    .scale(1, 0.35, 1)
    .translate(-0.26, 0, 0);
  return mergeGeometries([
    paint(body, 0x6fd63a),
    paint(head, 0x8fe84e),
    paint(beak, 0xd8322a),
    paint(tail, 0x2f8f5a),
  ])!;
}

/** One pointed wing, from the shoulder out along +z (side 1) or -z (side -1). */
function wingGeometry(side: 1 | -1): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const z = side;
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      // prettier-ignore
      [0.07, 0, 0, -0.07, 0, 0, 0.03, 0, 0.16 * z,
       -0.07, 0, 0, -0.09, 0, 0.15 * z, 0.03, 0, 0.16 * z,
       0.03, 0, 0.16 * z, -0.09, 0, 0.15 * z, -0.15, 0, 0.32 * z],
      3,
    ),
  );
  g.computeVertexNormals();
  return paint(g, 0x58bf34);
}

export function buildParakeets(rand: () => number): RareEvent {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.7,
    flatShading: true,
  });
  const parts = [bodyGeometry(), wingGeometry(1), wingGeometry(-1)].map((g) => {
    const m = new THREE.InstancedMesh(g, material, FLOCK);
    m.frustumCulled = false;
    return m;
  });
  const birds = Array.from({ length: FLOCK }, (_, i) => ({
    back: (i / FLOCK) * 9 + rand() * 1.6,
    up: (rand() - 0.5) * 2.4,
    side: (rand() - 0.5) * 5,
    beat: 0.9 + rand() * 0.25,
    seed: rand() * 6.28,
    size: 1.6 + rand() * 0.3,
  }));
  const flight = new THREE.Group().add(...parts);
  const bird = new THREE.Object3D();
  const wing = new THREE.Object3D();
  const m = new THREE.Matrix4();

  const event = new RareEvent('parakeets', rand, FLOCK_TIME, ({ k, s, direction, heading }) => {
    // Face the way the camera looks. From the side view they pass lower: that camera looks down.
    const side = Math.abs(Math.sin(heading)) > 0.8;
    flight.rotation.y = -heading;
    const away = side ? -15.5 : -23;
    const height = side ? 5 : 7.4;
    birds.forEach((b, i) => {
      const along = -REACH + (2 * REACH + 12) * k - b.back;
      bird.position.set(
        along * direction,
        height + b.up * (side ? 0.45 : 1) + Math.sin(s * 1.6 + b.seed) * 0.4,
        away + b.side * (side ? 0.5 : 1) + Math.sin(along * 0.07) * 1.5,
      );
      bird.rotation.set(Math.sin(s * 2 + b.seed) * 0.2, direction > 0 ? 0 : Math.PI, 0);
      bird.scale.setScalar(b.size);
      bird.updateMatrix();
      parts[0]!.setMatrixAt(i, bird.matrix);
      // Quick beats with a short glide now and then.
      const glide = Math.sin(s * 1.1 + b.seed) > 0.75 ? 0.25 : 1;
      const flap = 0.2 + Math.sin(s * 34 * b.beat + b.seed) * 0.85 * glide;
      for (const [n, z] of [
        [1, 1],
        [2, -1],
      ] as const) {
        wing.rotation.x = -flap * z;
        wing.updateMatrix();
        parts[n]!.setMatrixAt(i, m.multiplyMatrices(bird.matrix, wing.matrix));
      }
    });
    for (const p of parts) p.instanceMatrix.needsUpdate = true;
  });
  event.group.add(flight);
  return event;
}
