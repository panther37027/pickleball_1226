/**
 * The beach venue's surroundings: a sky whose sun slowly rises and sets, drifting clouds, the
 * ocean all round the island, the odd whale, and yucca bushes. All built in code.
 *
 * Everything here moves on the venue's own clock, which only runs while the game is drawing.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ORDER, matte } from './venueKit';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** The island is an ellipse of sand: half its width and half its length (metres). */
export const ISLAND = { x: 31, z: 27 } as const;

// ------------------------------------------------------------------ the day

/** One full day, seconds: sunrise to sunset, then a short night. */
export const DAY_LENGTH = 240;
const NIGHT = 40 / DAY_LENGTH;

export interface DayState {
  /** Unit vector from the court toward the sun. */
  sun: THREE.Vector3;
  /** Sun height above the horizon, radians (negative at night). */
  elevation: number;
  /** 0 = night, 1 = full day. */
  day: number;
  /** 1 while the sun is at the horizon, 0 otherwise. */
  dusk: number;
}

/**
 * Where the sun is at `phase` (0..1) of the day. It comes up out of the sea on the left of the
 * far horizon, crosses low over the water, and sets on the right; at night it slips back.
 */
export function dayState(phase: number): DayState {
  const p = ((phase % 1) + 1) % 1;
  const daytime = 1 - NIGHT;
  let azimuth: number;
  let elevation: number;
  if (p < daytime) {
    const u = p / daytime;
    azimuth = -0.55 + 1.1 * u;
    elevation = -0.14 + 0.52 * Math.sin(Math.PI * u);
  } else {
    const u = (p - daytime) / NIGHT;
    azimuth = 0.55 - 1.1 * (u * u * (3 - 2 * u));
    elevation = -0.14 - 0.12 * Math.sin(Math.PI * u);
  }
  const c = Math.cos(elevation);
  return {
    sun: new THREE.Vector3(Math.sin(azimuth) * c, Math.sin(elevation), -Math.cos(azimuth) * c),
    elevation,
    day: smooth(-0.1, 0.2, elevation),
    dusk: smooth(-0.14, 0, elevation) * (1 - smooth(0.03, 0.27, elevation)),
  };
}

/** Sky colours: [night, day, sunrise/sunset]. */
const SKY = {
  top: [0x0a1430, 0x2f7fd0, 0x3a5a9c],
  mid: [0x1c2a55, 0x8cc7ee, 0xf2916a],
  low: [0x3a4270, 0xdcf0f5, 0xffd08a],
} as const;
const LIGHT = {
  sky: [0xa9baf0, 0xf2f8ff, 0xffdcc0],
  ground: [0x565c7c, 0x9a8a62, 0x8a7258],
  cloud: [0x4a5480, 0xffffff, 0xffb894],
} as const;
const three = (c: readonly [number, number, number]) => c.map((h) => new THREE.Color(h));
const SKY_COLORS = { top: three(SKY.top), mid: three(SKY.mid), low: three(SKY.low) };
const LIGHT_COLORS = {
  sky: three(LIGHT.sky),
  ground: three(LIGHT.ground),
  cloud: three(LIGHT.cloud),
};
const blend = (out: THREE.Color, c: THREE.Color[], s: DayState) =>
  out.copy(c[0]!).lerp(c[1]!, s.day).lerp(c[2]!, s.dusk);

/** Uniforms shared by the sky and the sea, so the water always mirrors the sky above it. */
export interface SkyUniforms {
  [name: string]: THREE.IUniform;
  top: { value: THREE.Color };
  mid: { value: THREE.Color };
  low: { value: THREE.Color };
  sun: { value: THREE.Vector3 };
  sunColor: { value: THREE.Color };
  night: { value: number };
  time: { value: number };
}

const SKY_GLSL = /* glsl */ `
  uniform vec3 top; uniform vec3 mid; uniform vec3 low;
  uniform vec3 sun; uniform vec3 sunColor;
  vec3 skyAt(vec3 d) {
    float h = max(d.y, 0.0);
    vec3 c = mix(low, mid, smoothstep(0.0, 0.16, h));
    c = mix(c, top, smoothstep(0.1, 0.6, h));
    float s = max(dot(d, sun), 0.0);
    return c + sunColor * (0.22 * pow(s, 14.0) + 0.35 * pow(s, 220.0));
  }`;

export function buildSky(u: SkyUniforms): THREE.Mesh {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(200, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: u,
      // Drawn at the far plane, behind everything whatever its distance.
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform float night;
        ${SKY_GLSL}
        void main() {
          vec3 d = normalize(vDir);
          vec3 c = skyAt(d);
          c = mix(c, vec3(1.0, 0.93, 0.74), smoothstep(0.99895, 0.99925, dot(d, sun)));
          float stars = smoothstep(0.45, 1.0, night);
          if (stars > 0.0) {
            vec3 cell = floor(d * 420.0);
            float r = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))) * 43758.55);
            c += vec3(0.8 * stars * step(0.9988, r) * smoothstep(0.01, 0.1, d.y));
          }
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.name = 'sky';
  sky.renderOrder = ORDER.sky; // last: only where nothing else is
  sky.frustumCulled = false;
  sky.userData.dynamic = true;
  return sky;
}

// ------------------------------------------------------------------ the sea

function buildSea(u: SkyUniforms): THREE.Mesh {
  // Rings of water from under the sand's edge to the horizon, finer close in.
  const RINGS = 48;
  const SEGS = 96;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r <= RINGS; r++) {
    const k = 0.9 + 12.5 * (r / RINGS) ** 2.4;
    for (let s = 0; s <= SEGS; s++) {
      const a = (s / SEGS) * Math.PI * 2;
      pos.push(Math.cos(a) * ISLAND.x * k, 0, Math.sin(a) * ISLAND.z * k);
      if (r < RINGS && s < SEGS) {
        const i = r * (SEGS + 1) + s;
        idx.push(i, i + 1, i + SEGS + 1, i + 1, i + SEGS + 2, i + SEGS + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const sea = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      fog: false,
      uniforms: u,
      vertexShader: /* glsl */ `
        uniform float time;
        varying vec3 vPos;
        varying float vShore;
        void main() {
          vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
          // 1 at the waterline, growing outward.
          vShore = length(p.xz / vec2(${ISLAND.x.toFixed(1)}, ${ISLAND.z.toFixed(1)}));
          float deep = smoothstep(1.02, 1.7, vShore);
          p.y += deep * (0.30 * sin(p.x * 0.11 + time * 0.8) + 0.24 * sin(p.z * 0.16 - time * 0.65)
            + 0.14 * sin((p.x + p.z) * 0.27 + time * 1.2));
          vPos = p;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float time;
        uniform float night;
        varying vec3 vPos;
        varying float vShore;
        ${SKY_GLSL}
        void main() {
          vec3 toEye = cameraPosition - vPos;
          float dist = length(toEye);
          vec3 v = toEye / dist;
          // Ripples: slopes of a few crossing waves, fading with distance.
          vec2 q = vPos.xz;
          float near = 1.0 / (1.0 + dist * 0.03);
          vec2 slope = near * (
            vec2(0.10, 0.03) * cos(q.x * 0.9 + q.y * 0.3 + time * 1.5) +
            vec2(-0.05, 0.10) * cos(q.y * 1.1 - q.x * 0.5 + time * 1.2) +
            vec2(0.06, 0.07) * cos(dot(q, vec2(1.9, 2.3)) + time * 2.3) +
            vec2(0.08, -0.05) * cos(dot(q, vec2(0.31, -0.22)) + time * 0.7));
          vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
          float light = mix(1.0, 0.32, night);
          vec3 water = mix(vec3(0.07, 0.50, 0.50), vec3(0.006, 0.12, 0.23),
            smoothstep(1.0, 2.3, vShore)) * light;
          vec3 r = reflect(-v, n);
          r.y = abs(r.y);
          float fresnel = 0.03 + 0.75 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
          vec3 c = mix(water, skyAt(normalize(r)), fresnel);
          c += sunColor * 1.4 * pow(max(dot(r, sun), 0.0), 260.0);
          // Surf: lines of foam rolling up to the sand.
          float wob = 0.012 * sin(atan(q.y, q.x) * 23.0 + time * 0.5) + 0.008 * sin(q.x * 1.7 - q.y);
          float e = vShore + wob;
          float roll = fract(e * 9.0 + time * 0.09);
          float foam = smoothstep(0.80, 0.97, roll) * smoothstep(1.45, 1.05, e);
          foam = max(foam, 1.0 - smoothstep(1.0, 1.035 + 0.012 * sin(time * 0.7), e));
          c = mix(c, vec3(0.92, 0.96, 0.96) * light, foam * 0.85);
          // Into the haze at the horizon.
          c = mix(c, low, smoothstep(150.0, 370.0, dist) * 0.8);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sea.name = 'sea';
  sea.renderOrder = ORDER.land;
  sea.position.y = -0.55;
  sea.frustumCulled = false;
  sea.userData.dynamic = true;
  return sea;
}

/** The island: dry sand, darker and wet toward the water, sloping under it at the edge. */
function buildSand(): THREE.Mesh {
  const g = new THREE.RingGeometry(0.001, 1, 72, 14);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position!;
  const colors = new Float32Array(p.count * 3);
  const dry = new THREE.Color(0xe9d6a6);
  const wet = new THREE.Color(0xb59a6a);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const k = Math.hypot(p.getX(i), p.getZ(i));
    // Flat where people play, a gentle slope over the last part.
    p.setXYZ(
      i,
      p.getX(i) * ISLAND.x * 1.08,
      -0.9 * smooth(0.76, 1, k),
      p.getZ(i) * ISLAND.z * 1.08,
    );
    c.copy(dry).lerp(wet, smooth(0.82, 0.93, k));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const sand = new THREE.Mesh(g, matte({ vertexColors: true }));
  sand.receiveShadow = true;
  sand.renderOrder = ORDER.ground;
  return sand;
}

// ------------------------------------------------------------------ clouds

/** Three different clouds, one above another in a single picture. */
const CLOUDS = 3;
function cloudTexture(rand: () => number): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128 * CLOUDS;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  // Puffs piled along a flat base.
  for (let i = 0; i < 46 * CLOUDS; i++) {
    if (i > 0 && i % 46 === 0) ctx.translate(0, 128);
    const x = 128 + (rand() + rand() - 1) * 92;
    const lift = 1 - Math.abs(x - 128) / 110;
    const r = 10 + rand() * 24 * lift;
    const y = 92 - rand() * 46 * lift;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const shade = 235 + Math.round(20 * clamp((92 - y) / 40, 0, 1));
    g.addColorStop(0, `rgba(${shade},${shade},${shade},0.5)`);
    g.addColorStop(1, `rgba(${shade},${shade},${shade},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface CloudOptions {
  count: number;
  /** Distance from the court, metres; the clouds grow with it, so they look the same size. */
  radius: number;
  /** Lowest and highest, as seen from the court (metres up at 300 m away). */
  heights: readonly [number, number];
}

export function buildClouds(
  rand: () => number,
  { count, radius, heights }: CloudOptions = { count: 16, radius: 300, heights: [24, 86] },
): { group: THREE.Group; tint: (c: THREE.Color) => void } {
  const group = new THREE.Group();
  group.name = 'clouds';
  group.userData.dynamic = true;
  const map = cloudTexture(rand);
  const material = new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    opacity: map ? 0.95 : 0.4,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    forceSinglePass: true, // flat, so there's no far side to draw first
  });
  const k = radius / 300;
  const puffs: THREE.PlaneGeometry[] = [];
  const m = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const a = ((i + rand() * 0.7) / count) * Math.PI * 2;
    const w = (55 + rand() * 70) * k;
    const y = (heights[0] + rand() * (heights[1] - heights[0])) * k;
    m.position.set(Math.sin(a) * radius, y, Math.cos(a) * radius);
    m.lookAt(0, y * 0.4, 0);
    m.scale.x = rand() < 0.5 ? -1 : 1;
    m.updateMatrix();
    const g = new THREE.PlaneGeometry(w, w * 0.34).applyMatrix4(m.matrix);
    const uv = g.attributes.uv!;
    for (let j = 0; j < uv.count; j++) uv.setY(j, (uv.getY(j) + (i % CLOUDS)) / CLOUDS);
    puffs.push(g);
  }
  // All drawn together.
  const mesh = new THREE.Mesh(mergeGeometries(puffs), material);
  mesh.renderOrder = -1;
  group.add(mesh);
  for (const g of puffs) g.dispose();
  return { group, tint: (c) => material.color.copy(c) };
}

// ------------------------------------------------------------------ whales

export type WhaleShow = 'breach' | 'fluke';
const SHOW_TIME: Record<WhaleShow, number> = { breach: 4.2, fluke: 6.5 };
/** Rare: seconds between whales (three to seven minutes). */
const WHALE_GAP = [180, 420] as const;
const DROPS = 90;

/** The tail's two lobes, lying in the x–y plane with the root at the origin, tips up. */
function flukeGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.22, -0.2);
  s.bezierCurveTo(-0.5, 0.5, -1.5, 0.7, -2.35, 1.55);
  s.bezierCurveTo(-1.5, 1.55, -0.6, 1.5, 0, 1.05);
  s.bezierCurveTo(0.6, 1.5, 1.5, 1.55, 2.35, 1.55);
  s.bezierCurveTo(1.5, 0.7, 0.5, 0.5, 0.22, -0.2);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.12,
    bevelEnabled: true,
    bevelSize: 0.05,
    bevelThickness: 0.06,
    bevelSegments: 1,
    curveSegments: 8,
  });
  g.translate(0, 0, -0.06);
  return g;
}

/** A humpback, nose up: 13 m long, centred on the origin, pale grooved belly toward +z. */
function buildWhale(skin: THREE.Material, paint: THREE.Material): THREE.Group {
  const whale = new THREE.Group();
  const profile: [number, number][] = [
    [0.02, -6.4],
    [0.3, -5.8],
    [0.55, -4.4],
    [1.05, -2.4],
    [1.55, -0.2],
    [1.7, 1.8],
    [1.5, 3.8],
    [1.05, 5.3],
    [0.5, 6.2],
    [0.02, 6.5],
  ];
  const body = new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    28,
  );
  const p = body.attributes.position!;
  const colors = new Float32Array(p.count * 3);
  const dark = new THREE.Color(0x27323d);
  const pale = new THREE.Color(0xd5dcdc);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const belly = smooth(0.25, 0.6, z / (Math.hypot(x, z) + 1e-6)) * smooth(-2.5, 0.5, y);
    const groove = i % 2 ? 0.72 : 1;
    c.copy(dark).lerp(pale, belly * groove);
    colors.set([c.r, c.g, c.b], i * 3);
    p.setZ(i, z * 0.88);
  }
  body.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  body.computeVertexNormals();
  whale.add(new THREE.Mesh(body, paint));
  for (const s of [-1, 1]) {
    // Long front flippers, held out.
    const fin = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), skin);
    fin.scale.set(2.1, 0.5, 0.14);
    fin.position.set(s * 2.9, 1.6, 0.2);
    fin.rotation.z = s * -0.55;
    whale.add(fin);
  }
  const tail = new THREE.Mesh(flukeGeometry(), skin);
  tail.position.y = -6.1;
  tail.rotation.x = Math.PI;
  whale.add(tail);
  const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.8, 5), skin);
  dorsal.position.set(0, -2.2, -1.1);
  dorsal.rotation.x = -2.2;
  whale.add(dorsal);
  return whale;
}

/** Whales: now and then one breaches, or shows its tail and dives. */
class Whales {
  readonly group = new THREE.Group();
  private whale: THREE.Group;
  private tail = new THREE.Group();
  private drops: THREE.InstancedMesh;
  private vel: THREE.Vector3[] = [];
  private at: THREE.Vector3[] = [];
  private live = 0;
  private show: WhaleShow | null = null;
  private start = 0;
  private next: number;
  private splashed = 0;
  private tmp = new THREE.Object3D();

  constructor(private rand: () => number) {
    this.group.name = 'whales';
    this.group.userData.dynamic = true;
    const skin = new THREE.MeshStandardMaterial({ color: 0x27323d, roughness: 0.35 });
    const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 });
    this.whale = buildWhale(skin, paint);
    const stock = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 1.05, 4.2, 14), skin);
    stock.position.y = -2.1;
    stock.scale.z = 0.8;
    this.tail.add(stock, new THREE.Mesh(flukeGeometry(), skin));
    this.drops = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.42, 0),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        toneMapped: false,
      }),
      DROPS,
    );
    this.drops.frustumCulled = false;
    this.drops.count = 0;
    for (let i = 0; i < DROPS; i++) {
      this.vel.push(new THREE.Vector3());
      this.at.push(new THREE.Vector3(0, -99, 0));
    }
    this.group.add(this.whale, this.tail, this.drops);
    this.whale.visible = this.tail.visible = false;
    this.group.position.set(0, -30, -80);
    this.next = 90 + rand() * 150;
  }

  get showing(): WhaleShow | null {
    return this.show;
  }

  /** Start a show in the water toward `heading` (radians, 0 = -z), or where it suits. */
  begin(kind: WhaleShow, now: number, heading: number): void {
    this.show = kind;
    this.start = now;
    this.splashed = 0;
    this.live = 0;
    this.drops.count = 0;
    const a = heading + (this.rand() - 0.5) * 0.7;
    const d = kind === 'breach' ? 64 + this.rand() * 14 : 54 + this.rand() * 12;
    this.group.position.set(Math.sin(a) * d, -0.55, -Math.cos(a) * d);
    this.group.rotation.y = -a; // side-on to the court
  }

  private splash(n: number, spread: number, up: number, x = 0): void {
    for (let i = 0; i < n; i++) {
      const k = this.live++ % DROPS;
      const a = this.rand() * Math.PI * 2;
      const s = spread * (0.3 + this.rand());
      this.at[k]!.set(x + Math.cos(a) * s * 0.4, 0.1, Math.sin(a) * s * 0.4);
      this.vel[k]!.set(Math.cos(a) * s, up * (0.35 + this.rand()), Math.sin(a) * s);
    }
    this.drops.count = Math.min(DROPS, this.live);
  }

  update(now: number, dt: number, heading: number): void {
    if (!this.show && now >= this.next)
      this.begin(this.rand() < 0.5 ? 'breach' : 'fluke', now, heading);
    if (!this.show) return;
    const t = (now - this.start) / SHOW_TIME[this.show];
    this.whale.visible = this.show === 'breach' && t < 0.8;
    this.tail.visible = this.show === 'fluke' && t > 0.18 && t < 0.92;
    if (this.show === 'breach') {
      // Up out of the water nose first, a half roll in the air, then down on its side.
      const k = clamp(t / 0.72, 0, 1);
      this.whale.position.set(-3 + 7 * k, -8.5 + 13.5 * Math.sin(Math.PI * k), 0);
      this.whale.rotation.set(0, 0, 0.15 - 1.35 * smooth(0.25, 1, k));
      this.whale.rotateY(-0.5 + 1.5 * k);
      if (this.splashed === 0 && t > 0.1) {
        this.splashed = 1;
        this.splash(28, 3, 7, -2);
      }
      if (this.splashed === 1 && t > 0.6) {
        this.splashed = 2;
        this.splash(62, 8.5, 14, 4.5);
      }
    } else {
      // A puff of breath, then the tail lifts, stands and slides under.
      if (this.splashed === 0) {
        this.splashed = 1;
        this.splash(22, 0.8, 8, -4);
      }
      const k = clamp((t - 0.18) / 0.74, 0, 1);
      const up = smooth(0, 0.42, k) * (1 - smooth(0.62, 1, k));
      this.tail.position.set(0, -2.6 + 5.4 * up, 0);
      this.tail.rotation.set(0.95 - 1.15 * smooth(0, 0.6, k), 0.25, 0);
      if (this.splashed === 1 && k > 0.35) {
        this.splashed = 2;
        this.splash(14, 1.4, 2.5);
      }
    }
    for (let i = 0; i < this.drops.count; i++) {
      const v = this.vel[i]!;
      v.y -= 9.81 * dt;
      this.at[i]!.addScaledVector(v, dt);
      this.tmp.position.copy(this.at[i]!);
      this.tmp.scale.setScalar(this.at[i]!.y < -0.6 ? 0 : 0.6 + (i % 5) * 0.28);
      this.tmp.updateMatrix();
      this.drops.setMatrixAt(i, this.tmp.matrix);
    }
    this.drops.instanceMatrix.needsUpdate = true;
    if (t >= 1.15) {
      this.show = null;
      this.drops.count = 0;
      this.next = now + WHALE_GAP[0] + this.rand() * (WHALE_GAP[1] - WHALE_GAP[0]);
    }
  }
}

// ------------------------------------------------------------------ yuccas

let yuccaMaterials: { leaf: THREE.Material[]; stem: THREE.Material; bloom: THREE.Material } | null =
  null;

/**
 * A yucca: a burst of stiff sword leaves, the lower ones bowing outward, sometimes on a short
 * trunk and sometimes with a tall stalk of cream flowers.
 */
export function yucca(rand: () => number, size = 1): THREE.Group {
  yuccaMaterials ??= {
    leaf: [0x6f9a55, 0x557f45, 0x88a868].map((color) => matte({ color, side: THREE.DoubleSide })),
    stem: matte({ color: 0x8a7350 }),
    bloom: matte({ color: 0xf6f0d8 }),
  };
  const { leaf, stem, bloom } = yuccaMaterials;
  const plant = new THREE.Group();
  plant.name = 'yucca';
  const base = rand() < 0.4 ? 0.25 + rand() * 0.35 : 0.04;
  if (base > 0.1) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, base, 7), stem);
    trunk.position.y = base / 2;
    trunk.castShadow = true;
    plant.add(trunk);
  }
  const LEAVES = 44;
  const pos: number[][] = leaf.map(() => []);
  for (let i = 0; i < LEAVES; i++) {
    const k = i / (LEAVES - 1); // 0 = outer and low, 1 = the upright heart
    const a = i * 2.39996 + rand() * 0.3;
    const lift = 0.2 + 1.2 * k + (rand() - 0.5) * 0.15;
    const len = (0.62 + 0.3 * rand()) * (1 - 0.15 * k);
    const droop = (1 - k) * 0.22;
    const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const across = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    const at = (t: number, w: number) =>
      new THREE.Vector3(0, base, 0)
        .addScaledVector(out, 0.04 + Math.cos(lift) * len * t)
        .addScaledVector(across, w)
        .add(new THREE.Vector3(0, Math.sin(lift) * len * t - droop * t * t, 0));
    const steps: [number, number][] = [
      [0, 0.022],
      [0.35, 0.034],
      [0.7, 0.022],
      [1, 0],
    ];
    const to = pos[i % 3]!;
    for (let s = 0; s < 3; s++) {
      const [t0, w0] = steps[s]!;
      const [t1, w1] = steps[s + 1]!;
      const q = [at(t0, -w0), at(t0, w0), at(t1, w1), at(t1, -w1)];
      for (const n of s < 2 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]) to.push(...q[n]!.toArray());
    }
  }
  pos.forEach((v, i) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, leaf[i]);
    m.castShadow = true;
    plant.add(m);
  });
  if (rand() < 0.35) {
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 1.1, 5), stem);
    stalk.position.y = base + 0.55;
    plant.add(stalk);
    for (let i = 0; i < 20; i++) {
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 0), bloom);
      const a = i * 2.4;
      const h = i / 20;
      const r = 0.1 * (1 - h * 0.75);
      b.position.set(Math.cos(a) * r, base + 0.72 + h * 0.5, Math.sin(a) * r);
      b.scale.y = 1.4;
      plant.add(b);
    }
  }
  plant.scale.setScalar(size);
  return plant;
}

/** Yucca materials are shared by every plant and kept when a venue is unloaded. */
export const isYuccaMaterial = (m: THREE.Material): boolean =>
  !!yuccaMaterials &&
  (yuccaMaterials.leaf.includes(m) || m === yuccaMaterials.stem || m === yuccaMaterials.bloom);

// ------------------------------------------------------------------ all together

export interface IslandScene {
  group: THREE.Group;
  /** `t` in seconds; `heading` is the way the camera looks (radians, 0 = -z). */
  update(t: number, heading?: number): void;
  /** Jump to a time of day (0..1), or call a whale now. For tests and screenshots. */
  setPhase(phase: number): void;
  callWhale(kind: WhaleShow): void;
  state(): { phase: number; elevation: number; whale: WhaleShow | null; clouds: number };
}

/** Sky, light, sea, sand, clouds and whales, all following one slow day. */
export function buildIsland(scene: THREE.Scene): IslandScene {
  let seed = 4242;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const group = new THREE.Group();
  const u: SkyUniforms = {
    top: { value: new THREE.Color() },
    mid: { value: new THREE.Color() },
    low: { value: new THREE.Color() },
    sun: { value: new THREE.Vector3(0, 0.3, -1) },
    sunColor: { value: new THREE.Color() },
    night: { value: 0 },
    time: { value: 0 },
  };
  const fog = new THREE.Fog(0xffffff, 90, 330);
  scene.fog = fog;
  scene.background = null;

  const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1.4);
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.intensity = 0.45; // soft and faint, so the ball and lines stay easy to follow
  Object.assign(sun.shadow.camera, {
    left: -14,
    right: 14,
    top: 14,
    bottom: -14,
    near: 1,
    far: 120,
  });
  const clouds = buildClouds(rand);
  const whales = new Whales(rand);
  group.add(hemi, sun, buildSky(u), buildSea(u), buildSand(), clouds.group, whales.group);

  let clock = 0;
  let last: number | null = null;
  /** The day starts just after sunrise. */
  let offset = 0.1;
  let looking = 0;
  const warm = new THREE.Color(0xff9348);
  const noon = new THREE.Color(0xfff1da);
  const tint = new THREE.Color();
  const phase = () => (((offset + clock / DAY_LENGTH) % 1) + 1) % 1;

  const apply = () => {
    const s = dayState(phase());
    blend(u.top.value, SKY_COLORS.top, s);
    blend(u.mid.value, SKY_COLORS.mid, s);
    blend(u.low.value, SKY_COLORS.low, s);
    u.sun.value.copy(s.sun);
    const shine = smooth(-0.09, 0.05, s.elevation);
    u.sunColor.value
      .copy(warm)
      .lerp(noon, smooth(0, 0.3, s.elevation))
      .multiplyScalar(shine);
    u.night.value = 1 - s.day;
    u.time.value = clock;
    fog.color.copy(u.low.value);
    // Never dark: the court stays easy to read at night.
    blend(hemi.color, LIGHT_COLORS.sky, s);
    blend(hemi.groundColor, LIGHT_COLORS.ground, s);
    hemi.intensity = 2.7 - 1.0 * s.day + 0.5 * s.dusk;
    sun.color.copy(u.sunColor.value).multiplyScalar(1 / Math.max(shine, 0.001));
    sun.intensity = 2.3 * smooth(-0.02, 0.12, s.elevation);
    // Shadows from a sun on the horizon would run for ever: the light stays a little higher.
    const up = Math.max(Math.sin(s.elevation), 0.24);
    sun.position.set(s.sun.x, up, s.sun.z).normalize().multiplyScalar(45);
    clouds.tint(blend(tint, LIGHT_COLORS.cloud, s));
    clouds.group.rotation.y = clock * 0.0035;
  };
  apply();

  return {
    group,
    update(t, heading = 0) {
      // Our own clock: after a pause the sky carries on from where it was.
      const dt = last === null ? 0 : clamp(t - last, 0, 0.1);
      last = t;
      clock += dt;
      looking = heading;
      apply();
      whales.update(clock, dt, heading);
    },
    setPhase(p) {
      offset = p - clock / DAY_LENGTH;
      apply();
    },
    callWhale: (kind) => whales.begin(kind, clock, looking),
    state: () => ({
      phase: phase(),
      elevation: dayState(phase()).elevation,
      whale: whales.showing,
      clouds: clouds.group.rotation.y,
    }),
  };
}

// ------------------------------------------------------------------ steady daylight

/** A fair day that doesn't change: sky, sun, light and slowly drifting clouds. */
export function fairDay(
  scene: THREE.Scene,
  o: {
    sun: readonly [number, number, number];
    top: number;
    mid: number;
    low: number;
    ground: number;
    clouds: CloudOptions;
    /** Haze: where it starts and where it hides everything, metres. */
    haze: readonly [number, number];
  },
): { group: THREE.Group; update: (t: number) => void } {
  let seed = 977;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const group = new THREE.Group();
  const dir = new THREE.Vector3(...o.sun).normalize();
  scene.background = null;
  scene.fog = new THREE.Fog(o.low, o.haze[0], o.haze[1]);
  const sky = buildSky({
    top: { value: new THREE.Color(o.top) },
    mid: { value: new THREE.Color(o.mid) },
    low: { value: new THREE.Color(o.low) },
    sun: { value: dir },
    sunColor: { value: new THREE.Color(0xfff1da) },
    night: { value: 0 },
    time: { value: 0 },
  });
  const sun = new THREE.DirectionalLight(0xfff4e2, 2.2);
  sun.position.copy(dir).multiplyScalar(45);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.intensity = 0.5;
  Object.assign(sun.shadow.camera, {
    left: -16,
    right: 16,
    top: 16,
    bottom: -16,
    near: 1,
    far: 120,
  });
  const clouds = buildClouds(rand, o.clouds);
  group.add(new THREE.HemisphereLight(0xf0f6ff, o.ground, 1.6), sun, sky, clouds.group);
  let last: number | null = null;
  return {
    group,
    update: (t) => {
      if (last !== null) clouds.group.rotation.y += clamp(t - last, 0, 0.1) * 0.0025;
      last = t;
    },
  };
}
