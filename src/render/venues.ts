/**
 * Venues: everything around the court: sky, lights, ground, court colours, props, and the
 * sounds that go with it. Built in code, with Quaternius models (a seated crowd in the gym,
 * palms and plants at the beach) when they have loaded.
 *
 * Camera rule: nothing may stand between the cameras and the court. The broadcast
 * camera sits near (24, 6, 0); chase and overview cameras sit behind each baseline.
 * tests/unit/venues.test.ts checks this for every venue.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COURT, HALF_LENGTH } from '../sim/court';
import type { Surface } from '../audio/sfx';
import type { GameAssets } from './assets';
import { buildCourt } from './court';
import { HAIRSTYLES, MODEL_HAIR_COLORS, bakeFigure, isCrowdMaterial } from './modelCharacter';

export type VenueId = 'gym' | 'tropical';
export type Ambience = 'gym' | 'tropical';

export interface VenueHandle {
  id: VenueId;
  name: string;
  group: THREE.Group;
  /** The ball sound on this floor. */
  surface: Surface;
  ambience: Ambience;
  /** Animate anything that moves (waves, flags). t = seconds. */
  update(t: number): void;
}

const canDraw = () =>
  typeof document !== 'undefined' && typeof document.createElement === 'function';

/** Materials are shared by colour and settings, which keeps the number of draw state changes down. */
const materialCache = new Map<string, THREE.MeshStandardMaterial>();
function std(color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  const key = `${color}|${JSON.stringify(extra)}`;
  let m = materialCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true, ...extra });
    materialCache.set(key, m);
  }
  return m;
}

function box(
  w: number,
  h: number,
  d: number,
  m: THREE.Material,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function ground(size: number, material: THREE.Material): THREE.Mesh {
  const g = new THREE.Mesh(new THREE.PlaneGeometry(size, size), material);
  g.rotation.x = -Math.PI / 2;
  g.receiveShadow = true;
  return g;
}

function sunLight(
  color: number,
  intensity: number,
  pos: [number, number, number],
): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(color, intensity);
  sun.position.set(...pos);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  Object.assign(sun.shadow.camera, {
    left: -14,
    right: 14,
    top: 14,
    bottom: -14,
    near: 1,
    far: 120,
  });
  return sun;
}

/** A canvas texture, or null where there's no DOM (unit tests). */
function canvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture | null {
  if (!canDraw()) return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  draw(ctx);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---------------------------------------------------------------- Gymnasium

function buildGym(scene: THREE.Scene, assets: GameAssets | null): VenueHandle {
  const group = new THREE.Group();
  scene.background = new THREE.Color(0xd8cfbd);
  scene.fog = null;

  group.add(new THREE.HemisphereLight(0xfff6e8, 0x7a6a55, 1.25));
  group.add(sunLight(0xfff3dd, 1.6, [2, 18, 6]));

  // Maple floor: planks with slight colour variation.
  const planks = canvasTexture(512, 512, (ctx) => {
    for (let row = 0; row < 32; row++) {
      for (let col = 0; col < 4; col++) {
        const off = (row % 2) * 64;
        const shade = 200 + Math.floor(Math.random() * 30);
        ctx.fillStyle = `rgb(${shade}, ${Math.floor(shade * 0.72)}, ${Math.floor(shade * 0.45)})`;
        ctx.fillRect(col * 128 - off, row * 16, 128, 16);
        ctx.fillRect(col * 128 - off + 512, row * 16, 128, 16);
        ctx.fillStyle = 'rgba(80, 50, 20, 0.35)';
        ctx.fillRect(col * 128 - off, row * 16, 2, 16);
      }
      ctx.fillStyle = 'rgba(80, 50, 20, 0.25)';
      ctx.fillRect(0, row * 16 + 15, 512, 1);
    }
  });
  if (planks) {
    planks.wrapS = planks.wrapT = THREE.RepeatWrapping;
    planks.repeat.set(10, 10);
  }
  const floorMat = new THREE.MeshStandardMaterial({
    color: planks ? 0xffffff : 0xc99862,
    map: planks,
    roughness: 0.45,
  });
  group.add(ground(60, floorMat));

  group.add(buildCourt({ surface: 0x2b7a5a, kitchen: 0x3c9a73, apron: null }));

  // The room: walls with a blue band, a dark ceiling with light panels.
  const W = 28;
  const L = 26;
  const H = 12;
  const wall = std(0xe8dfcb, { flatShading: false });
  const band = std(0x284b86, { flatShading: false });
  for (const [w, x, z, ry] of [
    [2 * L, -W, 0, Math.PI / 2],
    [2 * L, W, 0, -Math.PI / 2],
    [2 * W, 0, -L, 0],
    [2 * W, 0, L, Math.PI],
  ] as const) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, H), wall);
    plane.position.set(x, H / 2, z);
    plane.rotation.y = ry;
    plane.receiveShadow = true;
    group.add(plane);
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(w, 2.2), band);
    stripe.position.set(x * 0.999, 1.1, z * 0.999);
    stripe.rotation.y = ry;
    group.add(stripe);
  }
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(2 * W, 2 * L),
    std(0x3b3f47, { flatShading: false }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = H;
  group.add(ceiling);
  const lamp = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff4d6,
    emissiveIntensity: 1.2,
  });
  for (let x = -12; x <= 12; x += 8) {
    for (let z = -16; z <= 16; z += 8) {
      const panel = box(2.4, 0.12, 0.9, lamp, x, H - 0.1, z);
      panel.castShadow = false; // lights don't cast shadows
      group.add(panel);
    }
  }

  // Bleachers along the -x wall, with a scattering of spectators.
  const seat = std(0x9a7a52);
  const riser = std(0x4b4f58);
  const crowdColors = [
    0xd35400, 0x2980b9, 0x27ae60, 0x8e44ad, 0xc0392b, 0xf1c40f, 0x7f8c8d, 0xecf0f1,
  ];
  // A small fixed-seed random generator: the crowd looks the same every visit.
  let seed = 1226;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const bodies = assets?.bodies ? (['male', 'female'] as const) : null;
  for (let r = 0; r < 6; r++) {
    const x = -19 - r * 1.1;
    const y = 0.45 + r * 0.55;
    group.add(box(1.1, 0.1, 30, seat, x, y, 0));
    group.add(box(1.1, y, 30, riser, x, y / 2 - 0.05, 0));
    for (let i = 0; i < 9; i++) {
      if (rand() < 0.35) continue;
      const z = -13 + i * 3.2 + (rand() - 0.5) * 1.2;
      const color = crowdColors[Math.floor(rand() * crowdColors.length)]!;
      if (assets && bodies) {
        // A seated Quaternius figure, baked into a still pose (cheap to draw).
        const hair = rand() < 0.15 ? null : HAIRSTYLES[Math.floor(rand() * HAIRSTYLES.length)]!;
        const look = {
          body: bodies[Math.floor(rand() * 2)]!,
          tone: rand() < 0.5 ? ('light' as const) : ('dark' as const),
          hair,
          hairColor: MODEL_HAIR_COLORS[Math.floor(rand() * MODEL_HAIR_COLORS.length)]!,
          shirt: color,
          shorts: [0x23262d, 0x34495e, 0x6b5b45][Math.floor(rand() * 3)]!,
          shoes: 0xdddddd,
        };
        const clip = rand() < 0.5 ? 'Sitting_Idle_Loop' : 'Sitting_Talking_Loop';
        const turn = (rand() - 0.5) * 0.5;
        for (const m of bakeFigure(assets, look, clip, rand() * 3, (pelvis) => {
          // Face the court (+x); pelvis just above the seat.
          const rot = new THREE.Matrix4().makeRotationY(Math.PI / 2 + turn);
          const p = pelvis.clone().applyMatrix4(rot);
          return new THREE.Matrix4()
            .makeTranslation(x - p.x - 0.05, y + 0.14 - p.y, z - p.z)
            .multiply(rot);
        }))
          group.add(m);
        continue;
      }
      const fan = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.45, 3, 6), std(color));
      fan.position.set(x + 0.1, y + 0.45, z);
      fan.castShadow = true;
      group.add(fan);
      const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 0), std(0xd9a066));
      head.position.set(x + 0.1, y + 0.95, z);
      group.add(head);
    }
  }

  // Basketball backboards on the end walls, and a banner over the far end.
  for (const z of [-L + 0.6, L - 0.6]) {
    const s = Math.sign(z);
    group.add(box(1.8, 1.05, 0.06, std(0xf4f4f4), 0, 3.9, z));
    group.add(box(0.6, 0.45, 0.07, std(0xc0392b), 0, 3.7, z - s * 0.01));
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.02, 6, 16), std(0xe67e22));
    rim.rotation.x = Math.PI / 2;
    rim.position.set(0, 3.05, z - s * 0.35);
    group.add(rim);
    group.add(box(0.1, 0.1, 0.9, std(0x555555), 0, 4.6, z + s * 0.4));
  }
  const bannerTex = canvasTexture(1024, 192, (ctx) => {
    ctx.fillStyle = '#f28c28';
    ctx.fillRect(0, 0, 1024, 192);
    ctx.fillStyle = '#1a1005';
    ctx.font = 'bold 110px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PICKLEBALL 1226', 512, 100);
  });
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 1.9),
    new THREE.MeshStandardMaterial({ color: bannerTex ? 0xffffff : 0xf28c28, map: bannerTex }),
  );
  banner.position.set(0, 7.6, -L + 0.05);
  group.add(banner);

  scene.add(group);
  return {
    id: 'gym',
    name: 'Gymnasium',
    group,
    surface: 'wood',
    ambience: 'gym',
    update: () => {},
  };
}

// ---------------------------------------------------------------- Tropical resort

function palm(x: number, z: number, height: number, lean: number, angle: number): THREE.Group {
  const g = new THREE.Group();
  const trunk = std(0x8b6b43);
  const segs = 7;
  let px = 0;
  let py = 0;
  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.17 - t * 0.06, 0.2 - t * 0.06, height / segs + 0.05, 6),
      trunk,
    );
    const dx = lean * (2 * t + 1 / segs);
    seg.position.set(px + dx * 0.5, py + height / segs / 2, 0);
    seg.rotation.z = -lean * 0.9 * (t + 0.2);
    seg.castShadow = true;
    g.add(seg);
    px += lean * (2 * t + 1 / segs) * 0.5;
    py += height / segs;
  }
  const leaf = std(0x2e8b3a);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const frond = new THREE.Mesh(new THREE.ConeGeometry(0.35, 2.8, 4), leaf);
    frond.scale.set(1, 1, 0.25);
    frond.position.set(px + Math.cos(a) * 1.1, py - 0.25, Math.sin(a) * 1.1);
    frond.rotation.set(0, -a, Math.PI / 2 + 0.55);
    frond.rotation.order = 'YXZ';
    frond.castShadow = true;
    g.add(frond);
  }
  const coconuts = std(0x5a3d1e);
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 0), coconuts);
    c.position.set(px + Math.cos(i * 2.1) * 0.22, py - 0.25, Math.sin(i * 2.1) * 0.22);
    g.add(c);
  }
  g.position.set(x, 0, z);
  g.rotation.y = angle;
  return g;
}

function buildTropical(scene: THREE.Scene, assets: GameAssets | null): VenueHandle {
  const group = new THREE.Group();
  scene.background = new THREE.Color(0xf6c9a0);
  scene.fog = new THREE.Fog(0xf6c9a0, 70, 190);

  // Sunset sky dome: deep blue overhead fading to peach at the horizon.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(200, 24, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x2b4c8c) },
        mid: { value: new THREE.Color(0xf08a5d) },
        bottom: { value: new THREE.Color(0xfbd38d) },
      },
      vertexShader:
        'varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader:
        'uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vPos;' +
        'void main(){ float h = normalize(vPos).y; vec3 c = h > 0.08 ? mix(mid, top, smoothstep(0.08, 0.6, h)) : mix(bottom, mid, smoothstep(-0.05, 0.08, h));' +
        ' gl_FragColor = vec4(c, 1.0); }',
    }),
  );
  sky.renderOrder = -1;
  sky.userData.dynamic = true;
  group.add(sky);
  const sunDisc = new THREE.Mesh(
    new THREE.CircleGeometry(9, 32),
    new THREE.MeshBasicMaterial({ color: 0xffe2a0, fog: false }),
  );
  sunDisc.position.set(-35, 14, -170);
  sunDisc.lookAt(0, 0, 0);
  group.add(sunDisc);

  group.add(new THREE.HemisphereLight(0xffe2c2, 0x6b5b3a, 1.35));
  group.add(sunLight(0xffbe7a, 2.3, [-10, 9, -26]));

  // Sand, a green apron and a blue court.
  group.add(ground(400, std(0xe9d6a6, { flatShading: false, roughness: 1 })));
  group.add(buildCourt({ surface: 0x2a6fb5, kitchen: 0x3f8fd0, apron: 0x3f8f5a }));

  // The sea beyond the far baseline, gently moving.
  const seaGeo = new THREE.PlaneGeometry(400, 140, 80, 28);
  seaGeo.rotateX(-Math.PI / 2);
  const sea = new THREE.Mesh(
    seaGeo,
    std(0x1d8fa3, { roughness: 0.25, metalness: 0.1, flatShading: true }),
  );
  sea.position.set(0, -0.15, -HALF_LENGTH - 30 - 70);
  sea.userData.dynamic = true; // animated: keep separate
  group.add(sea);
  const seaBase = Float32Array.from(seaGeo.attributes.position!.array as ArrayLike<number>);

  // Palms around the court, clear of every camera's view of the court.
  const PALMS = [
    [-10.5, -3, 7, 0.9, 0.3],
    [-11.5, 6.5, 8, 1.1, 2.6],
    [-9.5, -13, 6.5, 0.8, 0.9],
    [-13, 15, 7.5, 1.0, 1.7],
    [12, -15, 7, 0.9, 3.6],
    [14, 15, 8, 1.2, 4.4],
    [8.5, -19, 6, 0.6, 2.2],
  ] as const;
  const nature = assets?.nature;
  if (nature?.size) {
    // Quaternius palms and plants: clear of every camera's view of the court (tests/unit/venues).
    let seed = 77;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const put = (
      name: string,
      x: number,
      z: number,
      height: number | null,
      scale: number,
      angle: number,
    ) => {
      const src = nature.get(name);
      if (!src) return;
      // Wrapped: the loaded node's own transform unpacks its compressed vertices, so keep it.
      const o = new THREE.Group().add(src.clone());
      const size = new THREE.Box3().setFromObject(src).getSize(new THREE.Vector3());
      o.scale.setScalar(height ? height / Math.max(size.y, 0.01) : scale);
      o.position.set(x, 0, z);
      o.rotation.y = angle;
      o.traverse((m) => {
        if ((m as THREE.Mesh).isMesh) m.castShadow = true;
      });
      group.add(o);
    };
    PALMS.forEach(([x, z, h, , a], i) => {
      put(`PalmTree_${(i % 4) + 1}`, x, z, h + 1, 1, a);
      // A few plants around each trunk.
      for (let k = 0; k < 3; k++) {
        const ang = rand() * Math.PI * 2;
        const d = 1 + rand() * 1.2;
        const kind = ['Bush_1', 'Bush_2', 'Plant_1', 'Plant_2', 'Plant_3', 'Flowers', 'Grass'][
          Math.floor(rand() * 7)
        ]!;
        put(kind, x + Math.cos(ang) * d, z + Math.sin(ang) * d, null, 1 + rand() * 0.6, rand() * 6);
      }
    });
    // Rocks along the shore, beyond the far baseline.
    for (let i = 0; i < 8; i++) {
      put(
        `Rock_${(i % 4) + 1}`,
        -22 + i * 6 + rand() * 2,
        -26 - rand() * 3,
        null,
        1.5 + rand() * 1.5,
        rand() * 6,
      );
    }
  } else {
    for (const [x, z, h, lean, a] of PALMS) group.add(palm(x, z, h, lean, a));
  }

  // A tiki bar and two beach umbrellas.
  const wood = std(0x7a5232);
  const thatch = std(0xc9a25a);
  const bar = new THREE.Group();
  bar.add(box(4, 1.1, 1, wood, 0, 0.55, 0));
  for (const [px, pz] of [
    [-1.9, -0.4],
    [1.9, -0.4],
    [-1.9, 1.8],
    [1.9, 1.8],
  ] as const) {
    bar.add(box(0.15, 2.6, 0.15, wood, px, 1.3, pz));
  }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 1.6, 4), thatch);
  roof.position.set(0, 3.3, 0.7);
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  bar.add(roof);
  bar.position.set(-15, 0, -7);
  bar.rotation.y = Math.PI / 2;
  group.add(bar);
  for (const [x, z, color] of [
    [16, 12, 0xe74c3c],
    [17, -13, 0xf1c40f],
  ] as const) {
    const pole = box(0.06, 2.4, 0.06, std(0xeeeeee), x, 1.2, z);
    const top = new THREE.Mesh(new THREE.ConeGeometry(1.3, 0.6, 8), std(color));
    top.position.set(x, 2.5, z);
    top.castShadow = true;
    group.add(pole, top);
  }

  scene.add(group);
  return {
    id: 'tropical',
    name: 'Tropical resort',
    group,
    surface: 'court',
    ambience: 'tropical',
    update: (t: number) => {
      const pos = seaGeo.attributes.position!;
      const arr = pos.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        const x = seaBase[i]!;
        const z = seaBase[i + 2]!;
        arr[i + 1] = Math.sin(x * 0.08 + t * 0.9) * 0.25 + Math.cos(z * 0.12 + t * 0.7) * 0.2;
      }
      pos.needsUpdate = true;
      seaGeo.computeVertexNormals();
    },
  };
}

export const VENUES: Readonly<
  Record<VenueId, (scene: THREE.Scene, assets: GameAssets | null) => VenueHandle>
> = {
  gym: buildGym,
  tropical: buildTropical,
};

/**
 * Merge static scenery that shares a material into one mesh each: hundreds of props become a
 * handful of draw calls. Objects marked `userData.dynamic` (the sea, the sky) and the court are left alone.
 */
export function mergeStatic(group: THREE.Group): void {
  group.updateMatrixWorld(true);
  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean }>();
  const remove: THREE.Mesh[] = [];
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData.dynamic || Array.isArray(m.material)) return;
    let a: THREE.Object3D | null = m;
    while (a) {
      if (a.name === 'court' || a.userData.dynamic) return;
      a = a.parent;
    }
    if (!(m.material instanceof THREE.MeshStandardMaterial)) return;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    // Loaded models store some attributes as packed integers: merging needs plain floats.
    for (const [name, a] of Object.entries(g.attributes)) {
      const attr = a as THREE.BufferAttribute;
      if (attr.array instanceof Float32Array && !attr.normalized) continue;
      const f = new Float32Array(attr.count * attr.itemSize);
      for (let i = 0; i < attr.count; i++)
        for (let k = 0; k < attr.itemSize; k++) f[i * attr.itemSize + k] = attr.getComponent(i, k);
      g.setAttribute(name, new THREE.BufferAttribute(f, attr.itemSize));
    }
    g.applyMatrix4(m.matrixWorld);
    for (const name of Object.keys(g.attributes))
      if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
    // Every geometry in a merge needs the same attributes: models without UVs get blank ones.
    if (!g.attributes.uv)
      g.setAttribute(
        'uv',
        new THREE.BufferAttribute(new Float32Array(g.attributes.position!.count * 2), 2),
      );
    if (!g.attributes.normal) g.computeVertexNormals();
    const vc = m.material.vertexColors;
    if (vc && !g.attributes.color) return;
    if (!vc && g.attributes.color) g.deleteAttribute('color');
    const b = buckets.get(m.material) ?? { geos: [], cast: false };
    b.geos.push(g);
    b.cast ||= m.castShadow;
    buckets.set(m.material, b);
    remove.push(m);
  });
  for (const m of remove) {
    m.parent?.remove(m);
    m.geometry.dispose();
  }
  for (const [material, { geos, cast }] of buckets) {
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

/** Swap the venue in a scene: removes the old one's objects and returns the new one. */
export function loadVenue(
  scene: THREE.Scene,
  id: VenueId,
  previous: VenueHandle | null,
  assets: GameAssets | null = null,
): VenueHandle {
  if (previous) {
    scene.remove(previous.group);
    previous.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        if ([...materialCache.values()].includes(mat as THREE.MeshStandardMaterial)) continue; // shared, reused
        if (isCrowdMaterial(mat) || mat.userData.fromAssets) continue; // shared with loaded models
        (mat as THREE.MeshStandardMaterial).map?.dispose();
        mat.dispose();
      }
    });
  }
  const v = VENUES[id](scene, assets);
  mergeStatic(v.group);
  return v;
}

export const COURT_FOOTPRINT = { halfWidth: COURT.width / 2, halfLength: HALF_LENGTH };
