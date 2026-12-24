/**
 * A small valley stream: two grassy banks with stones, and clear water running between them with
 * white water where it shallows. It flows toward +z.
 */
import * as THREE from 'three';
import { std } from './venueKit';

/** Half the width of the water, and how far each bank reaches from the middle, metres. */
const WATER = 1.3;
export const STREAM_REACH = 2.6;

/** How far the stream's middle strays from a straight line at `z`. */
const bend = (z: number) => 0.32 * Math.sin(z * 0.16) + 0.13 * Math.sin(z * 0.43 + 1);

/** A ribbon along the stream: rows of points at `offsets` from its middle, `heights` up. */
function ribbon(
  x: number,
  z0: number,
  z1: number,
  offsets: readonly number[],
  heights: readonly number[],
): THREE.BufferGeometry {
  const n = Math.round(z1 - z0);
  const w = offsets.length;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const z = z0 + ((z1 - z0) * i) / n;
    offsets.forEach((o, k) => {
      const wander = k === 0 || k === w - 1 ? 0 : 0.05 * Math.sin(z * 1.9 + k * 2);
      pos.push(x + bend(z) + o + wander, heights[k]! * (1 + 0.25 * Math.sin(z * 0.7 + k)), z);
      uv.push(o / WATER, z);
      if (i < n && k < w - 1) {
        const a = i * w + k;
        idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function buildStream(
  rand: () => number,
  x: number,
  z0: number,
  z1: number,
): { group: THREE.Group; update: (t: number) => void } {
  const group = new THREE.Group();
  group.name = 'stream';

  // Banks: wet earth at the water's edge, then grass.
  const EDGE = [1.05, 1.32, 1.7, 2.1, STREAM_REACH];
  const UP = [-0.05, 0.09, 0.25, 0.22, -0.05];
  const tones = [0x3d342a, 0x5a4b38, 0x5d7a3a, 0x6d8c44, 0x6d8c44].map((c) => new THREE.Color(c));
  for (const side of [-1, 1]) {
    const order = side < 0 ? [4, 3, 2, 1, 0] : [0, 1, 2, 3, 4];
    const g = ribbon(
      x,
      z0,
      z1,
      order.map((k) => side * EDGE[k]!),
      order.map((k) => UP[k]!),
    );
    const n = g.attributes.position!.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const c = tones[order[i % order.length]!]!;
      const shade = 0.88 + rand() * 0.24;
      col.set([c.r * shade, c.g * shade, c.b * shade], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const bank = new THREE.Mesh(
      g,
      std(0xffffff, { vertexColors: true, flatShading: false, roughness: 1 }),
    );
    bank.receiveShadow = true;
    group.add(bank);
  }

  // The water: ripples and foam slide downstream; where it shallows the foam gathers.
  const time = { value: 0 };
  const water = new THREE.Mesh(
    ribbon(x, z0, z1, [-WATER, -WATER / 2, 0, WATER / 2, WATER], [0.03, 0.03, 0.03, 0.03, 0.03]),
    new THREE.ShaderMaterial({
      uniforms: {
        time,
        deep: { value: new THREE.Color(0x2c4a40) },
        sky: { value: new THREE.Color(0xa8cbe0) },
      },
      vertexShader: `
        varying vec2 vAt; varying vec3 vWorld;
        void main() {
          vAt = uv;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `
        uniform float time; uniform vec3 deep; uniform vec3 sky;
        varying vec2 vAt; varying vec3 vWorld;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                     mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {
          float a = noise(vec2(vAt.x * 4.0, vAt.y * 0.9 - time * 1.5));
          float b = noise(vec2(vAt.x * 9.0 + 3.0, vAt.y * 2.4 - time * 2.6));
          float shallow = smoothstep(0.5, 0.85, noise(vec2(2.5, vAt.y * 0.22)));
          vec3 n = normalize(vec3((a - 0.5) * 0.7, 1.0, (b - 0.5) * 0.9));
          vec3 eye = normalize(cameraPosition - vWorld);
          float mirror = 0.18 + 0.82 * pow(1.0 - max(dot(n, eye), 0.0), 3.0);
          vec3 c = mix(deep, sky, clamp(mirror, 0.0, 0.85));
          float edge = smoothstep(0.62, 1.0, abs(vAt.x));
          float foam = smoothstep(0.66, 0.86, a * 0.5 + b * 0.5 + shallow * 0.17 + edge * 0.08);
          c = mix(c, vec3(0.92, 0.96, 0.97), foam * 0.8);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  water.name = 'stream-water';
  water.userData.dynamic = true;
  group.add(water);

  // Dark lava stones along both edges, and a few in the water.
  const stones = [0x5c5550, 0x6f675f, 0x4a4541, 0x7d746a];
  for (let i = 0; i < (z1 - z0) * 2.4; i++) {
    const z = z0 + rand() * (z1 - z0);
    const inside = rand() < 0.16;
    const s = inside ? 0.14 + rand() * 0.18 : 0.12 + rand() * 0.26;
    const off = inside ? (rand() - 0.5) * 1.7 : (rand() < 0.5 ? -1 : 1) * (1.12 + rand() * 0.4);
    const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), std(stones[i % 4]!));
    rock.position.set(x + bend(z) + off, 0.05, z);
    rock.scale.set(1.25, 0.75, 1);
    rock.rotation.y = rand() * 6;
    group.add(rock);
  }

  let last: number | null = null;
  return {
    group,
    update: (t) => {
      if (last !== null) time.value += Math.min(0.1, Math.max(0, t - last));
      last = t;
    },
  };
}
