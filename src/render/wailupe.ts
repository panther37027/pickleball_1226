/**
 * Wailupe Valley, Oʻahu: the neighbourhood basketball court on the lawn by the park, looking up
 * the valley between its two green ridges. The ridges are the real ones (USGS elevation data, see
 * scripts/build-terrain.mjs); everything close by is modelled by hand after photos.
 *
 * -z looks up the valley (mauka), +z down toward the sea (makai), -x across Hind Iuka Drive.
 */
import * as THREE from 'three';
import type { GameAssets } from './assets';
import { buildCourt } from './court';
import { LEAF, shrub, tree } from './foliage';
import { lightAtCorners } from './farLight';
import { fairDay } from './island';
import { hibiscus, plantationHouse } from './plantationHouse';
import { CROSS_LEGGED } from './modelCharacter';
import { buildParakeets } from './parakeets';
import type { RareEvent } from './rareEvent';
import { crowdDriver, spectator } from './spectators';
import { cutIntoSlices, markSlice } from './slices';
import { buildStream } from './stream';
import {
  type ScoreboardTeam,
  basketballLines,
  box,
  canvasTexture,
  castShadows,
  fence,
  hoop,
  matte,
  ORDER,
  wideGround,
  palm,
  scoreboard,
  scoreboardFace,
  std,
} from './venueKit';
import { WAILUPE_TERRAIN } from './wailupeTerrain';

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Heights above the court in metres, ring by ring. */
export function terrainHeights(): Float32Array {
  const bytes = Uint8Array.from(atob(WAILUPE_TERRAIN.data), (c) => c.charCodeAt(0));
  return Float32Array.from(new Int16Array(bytes.buffer), (h) => h / 10);
}

/** How far the land is turned (samples round the rings) so the court looks straight up the valley. */
const TURN = 6;
/** Mesh points between samples, round the rings and outward. */
const FINE = 3;

/** Smooth random hills and patches: two dimensions in, 0..1 out. */
function noise(x: number, z: number): number {
  const hash = (i: number, k: number) => {
    const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const i = Math.floor(x);
  const k = Math.floor(z);
  const u = smooth(0, 1, x - i);
  const w = smooth(0, 1, z - k);
  const a = hash(i, k) + (hash(i + 1, k) - hash(i, k)) * u;
  const b = hash(i, k + 1) + (hash(i + 1, k + 1) - hash(i, k + 1)) * u;
  return a + (b - a) * w;
}
const patches = (x: number, z: number) =>
  noise(x, z) * 0.5 + noise(x * 2.1 + 9, z * 2.1) * 0.3 + noise(x * 4.3, z * 4.3 + 5) * 0.2;

/** The cameras are never higher than this, nor further out from the court, metres (with room to spare). */
const EYE = { height: 14, out: 32 };

/**
 * Leave out land that can't be seen from the court: the far sides of the ridges, and what lies
 * behind them. Works outward, keeping track of the skyline so far along each bearing.
 */
function visibleLand(
  pos: readonly number[],
  idx: readonly number[],
  A: number,
  R: number,
): number[] {
  /** The steepest a point could look from anywhere a camera goes, and the least steep. */
  const steepness = (n: number, best: boolean) => {
    const r = Math.hypot(pos[n * 3]!, pos[n * 3 + 2]!);
    const up = pos[n * 3 + 1]! - (best ? 0 : EYE.height);
    return up / Math.max(1, up > 0 === best ? r - EYE.out : r + EYE.out);
  };
  const seen = new Uint8Array((A + 1) * R).fill(1);
  const skyline = new Float64Array(A).fill(-Infinity);
  // Moving about the court shifts far ridges sideways by a few degrees: allow for it.
  const SHIFT = 8;
  for (let i = 0; i < R; i++) {
    const ring = i * (A + 1);
    if (Math.hypot(pos[ring * 3]!, pos[ring * 3 + 2]!) < 230) continue;
    for (let j = 0; j <= A; j++) {
      let lowest = Infinity;
      for (let d = -SHIFT; d <= SHIFT; d++) lowest = Math.min(lowest, skyline[(j + d + A) % A]!);
      if (steepness(ring + j, true) < lowest) seen[ring + j] = 0;
    }
    for (let j = 0; j < A; j++) skyline[j] = Math.max(skyline[j]!, steepness(ring + j, false));
  }
  const out: number[] = [];
  for (let t = 0; t < idx.length; t += 3)
    if (seen[idx[t]!] || seen[idx[t + 1]!] || seen[idx[t + 2]!])
      out.push(idx[t]!, idx[t + 1]!, idx[t + 2]!);
  return out;
}

/** The valley: rings of real ground heights, coloured by slope, hollows and scrub. */
function buildValley(): THREE.Group {
  const { azimuths, radii } = WAILUPE_TERRAIN;
  const h = terrainHeights();
  const lowest = Math.min(...h);
  const at = (r: number, a: number) => h[r * azimuths + ((a + azimuths) % azimuths)]!;
  const A = azimuths * FINE;
  const R = (radii.length - 1) * FINE + 1;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const grass = new THREE.Color(0x718a42);
  const bright = new THREE.Color(0x94a35a);
  const scrub = new THREE.Color(0x3b5630);
  const rock = new THREE.Color(0x7d6c52);
  const sea = new THREE.Color(0x2f7f9c);
  const c = new THREE.Color();
  for (let i = 0; i < R; i++) {
    const ri = Math.min(radii.length - 2, Math.floor(i / FINE));
    const t = i / FINE - ri;
    const r = radii[ri]! + (radii[ri + 1]! - radii[ri]!) * t;
    for (let j = 0; j <= A; j++) {
      const aj = Math.floor((j % A) / FINE);
      const w = (j % FINE) / FINE;
      const row = (q: number) => at(q, aj) + (at(q, aj + 1) - at(q, aj)) * w;
      const y = row(ri) + (row(ri + 1) - row(ri)) * t;
      const wet = y <= lowest + 0.6;
      const hollow = (at(ri, aj - 2) + at(ri, aj + 3)) / 2 - (at(ri, aj) + at(ri, aj + 1)) / 2;
      const steep = Math.min(1.6, Math.abs(at(ri, aj + 1) - at(ri, aj)) / (r * 0.049));
      const angle = ((j / FINE + TURN) / azimuths) * Math.PI * 2;
      const x = Math.sin(angle) * r;
      const z = -Math.cos(angle) * r;
      // The same grain at every distance as seen from the court.
      const u = Math.atan2(x, -z) * 17; // the seam falls behind, toward the sea
      const v = Math.log(r) * 13;
      const g = patches(u, v);
      const rough = wet
        ? 0
        : (g - 0.5) * Math.min(34, r * 0.045) * (0.25 + 0.75 * Math.min(1, steep));
      // Flat ground right around the lawn, the real land beyond it.
      pos.push(x, (y + rough) * smooth(48, 120, r) - 0.06, z);
      if (wet) c.copy(sea);
      else {
        c.copy(grass).lerp(bright, smooth(0.4, 0.75, noise(u / 2.4 + 40, v / 2.4)));
        // Scrub gathers in the hollows and in patches; the steepest faces show rock.
        const green = 0.1 + (hollow / (r * 0.03)) * 0.9 + smooth(0.5, 0.68, 1 - g) * 0.75;
        c.lerp(scrub, Math.min(0.92, Math.max(0, green)));
        c.lerp(scrub, (1 - smooth(60, 330, r)) * 0.55);
        c.lerp(rock, smooth(0.8, 1.5, steep) * smooth(0.5, 0.7, g) * 0.5);
      }
      col.push(c.r, c.g, c.b);
      if (i < R - 1 && j < A) {
        const n = i * (A + 1) + j;
        idx.push(n, n + 1, n + A + 1, n + 1, n + A + 2, n + A + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.setIndex(visibleLand(pos, idx, A, R));
  const material = lightAtCorners(
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  );
  const valley = new THREE.Group();
  valley.name = 'valley';
  valley.userData.dynamic = true; // keep it apart: it's the horizon
  for (const slice of cutIntoSlices(g)) {
    const m = new THREE.Mesh(slice, material);
    m.renderOrder = ORDER.land;
    markSlice(m);
    valley.add(m);
  }
  return valley;
}

export function buildWailupe(
  scene: THREE.Scene,
  assets: GameAssets | null,
): {
  group: THREE.Group;
  update: (t: number, heading?: number) => void;
  cheer: () => void;
  rare: RareEvent;
  setScore: (teams: readonly ScoreboardTeam[]) => void;
} {
  let seed = 5239;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const day = fairDay(scene, {
    sun: [0.55, 1.15, 0.7],
    top: 0x2a70c8,
    mid: 0x79b4e6,
    low: 0xd9ebf4,
    ground: 0x7c8a55,
    clouds: { count: 30, radius: 6500, heights: [34, 150] },
    haze: [500, 8500],
  });
  const group = day.group;
  group.add(buildValley());

  // The lawn, mown but uneven.
  const lawnMap = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#6d8c44';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 5200; i++) {
      const g = 105 + rand() * 55;
      ctx.fillStyle = `rgba(${g * 0.78}, ${g}, ${g * 0.42}, 0.5)`;
      ctx.fillRect(rand() * 256, rand() * 256, 1.5, 2 + rand() * 3);
    }
  });
  if (lawnMap) {
    lawnMap.wrapS = lawnMap.wrapT = THREE.RepeatWrapping;
  }
  group.add(
    ...wideGround(
      new THREE.Shape().absarc(0, 0, 56, 0, Math.PI * 2, false) as THREE.Shape,
      matte({ color: lawnMap ? 0xffffff : 0x6d8c44, map: lawnMap }),
      -0.03,
      112 / 18,
    ),
  );

  // The basketball court: weathered dark asphalt, a pickleball court painted in the middle.
  const HW = 9.4;
  const HL = 17;
  const slab = new THREE.Mesh(
    new THREE.PlaneGeometry(2 * HW + 1.2, 2 * HL + 1.2),
    std(0x4c5158, { flatShading: false, roughness: 0.95 }),
  );
  slab.rotation.x = -Math.PI / 2;
  slab.position.y = -0.008;
  slab.receiveShadow = true;
  group.add(slab, basketballLines(HW, HL, 0xa9adb0, -0.003));
  group.add(buildCourt({ surface: 0x3f5468, kitchen: 0x54707f, apron: null }));

  // Mismatched hoops: square boards at the ends, fan boards along the sides.
  group.add(hoop(0, -HL - 0.4, 0, 'square'), hoop(0, HL + 0.4, Math.PI, 'square'));
  for (const z of [-10.6, 10.6])
    group.add(hoop(-HW - 0.2, z, Math.PI / 2, 'fan'), hoop(HW + 0.2, z, -Math.PI / 2, 'fan'));
  // Chain-link along the road and across the top end.
  group.add(fence([-12.2, 19.5], [-12.2, -20.5], 3.2), fence([-12.2, -20.5], [12, -20.5], 3.2));

  // A low lava-rock wall with the park's sign, at the corner by the road.
  const stones = [0x5c5550, 0x6f675f, 0x4a4541, 0x7d746a];
  for (let i = 0; i < 46; i++) {
    const s = 0.34 + rand() * 0.2;
    const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), std(stones[i % 4]!));
    rock.position.set(
      -14.6 + (rand() - 0.5) * 0.4,
      0.2 + (i % 2) * 0.48,
      -13.5 + Math.floor(i / 2) * 0.55,
    );
    rock.rotation.set(rand() * 6, rand() * 6, rand() * 6);
    group.add(rock);
  }
  const signMap = canvasTexture(512, 160, (ctx) => {
    ctx.fillStyle = '#1d4f91';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 144);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 62px system-ui, sans-serif';
    ctx.fillText('WAILUPE VALLEY', 256, 62, 470);
    ctx.font = '40px system-ui, sans-serif';
    ctx.fillText('Neighborhood Park', 256, 118, 470);
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 1),
    new THREE.MeshBasicMaterial({ color: signMap ? 0xffffff : 0x1d4f91, map: signMap }),
  );
  sign.position.set(-7.6, 1.45, -22);
  group.add(sign, box(3.3, 1.1, 0.06, std(0xe8e8e2), -7.6, 1.45, -22.05));
  for (const x of [-9, -6.2]) group.add(box(0.1, 1.5, 0.1, std(0xe8e8e2), x, 0.75, -22.1));

  // The scoreboard: a painted park sign by each hoop, off to the side so the hoop doesn't hide it
  // and the valley stays open.
  const board = scoreboard('WAILUPE VALLEY', 'park');
  const timber = std(0x6b4a30);
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.position.set(-s * 6, 0, s * 20.2);
    g.rotation.y = s < 0 ? 0 : Math.PI;
    const face = scoreboardFace(board.material, 7, 1.9);
    face.position.set(0, 2.1, 0.08);
    g.add(face, box(7.2, 2.1, 0.12, timber, 0, 2.1, 0));
    for (const x of [-3.3, 3.3]) g.add(box(0.2, 3.3, 0.2, timber, x, 1.65, -0.1));
    // A little shingled roof over it.
    for (const [z, tilt] of [
      [0.22, 0.6],
      [-0.22, -0.6],
    ] as const) {
      const roof = box(7.7, 0.07, 0.6, std(0x5a4636), 0, 3.35, z);
      roof.rotation.x = tilt;
      g.add(roof);
    }
    castShadows(g, false);
    group.add(g);
  }

  // The stream, between the court and the road.
  const stream = buildStream(rand, -17.7, -50, 50);
  group.add(stream.group);

  // Hind Iuka Drive, a lava-rock wall and plantation houses across it.
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(9, 100),
    std(0x5b5e61, { flatShading: false, roughness: 0.95 }),
  );
  road.rotation.x = -Math.PI / 2;
  road.position.set(-25.2, -0.012, 0);
  group.add(road);
  for (let i = 0; i < 230; i++) {
    const z = -39 + Math.floor(i / 2) * 0.64;
    const rock = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.36 + rand() * 0.14, 0),
      std(stones[Math.floor(rand() * 4)]!),
    );
    rock.position.set(-30.8 + (rand() - 0.5) * 0.25, 0.22 + (i % 2) * 0.46, z);
    rock.rotation.set(rand() * 6, rand() * 6, rand() * 6);
    group.add(rock);
  }
  for (const [z, wall, roof, width, door, yard] of [
    [-27, 0xf0e2b6, 0x8c3b2e, 12, 0x2f6f73, 'canoe'],
    [-9, 0x7fb3a6, 0x3f6b4f, 14.5, 0xb8432f, 'surfboards'],
    [11, 0x4f8a5b, 0x8c3b2e, 13, 0xf1d9a0, 'plumeria'],
    [29, 0xe7b768, 0x3f6b4f, 12, 0x2d5f8a, 'surfboards'],
  ] as const) {
    const h = plantationHouse(rand, { wall, roof, width, door, yard });
    h.position.set(-42.5, 0, z);
    group.add(h);
  }
  // The school's long white roofs, beyond the far corner of the lawn.
  for (const [x, z, w, d] of [
    [34, 36, 20, 14],
    [42, 22, 12, 12],
  ] as const)
    group.add(
      box(w, 3.4, d, std(0xe4e0d4), x, 1.7, z),
      box(w + 1.6, 0.35, d + 1.6, std(0xf7f7f4), x, 3.6, z),
    );

  // Palms: the small one by the court, a row across the road.
  const PALMS: [number, number, number][] = [
    [11.6, -23.5, 4],
    [-33, -18, 7.5],
    [-33.5, 1.2, 8.5],
    [-33, 20, 7],
  ];
  PALMS.forEach(([x, z, h], i) => {
    const src = assets?.nature.get(`PalmTree_${(i % 4) + 1}`);
    if (!src) {
      group.add(palm(x, z, h, 0.5, i * 1.7));
      return;
    }
    const o = new THREE.Group().add(src.clone());
    const size = new THREE.Box3().setFromObject(src).getSize(new THREE.Vector3());
    o.scale.setScalar(h / Math.max(size.y, 0.01));
    o.position.set(x, 0, z);
    o.rotation.y = i * 1.7;
    castShadows(o, true);
    group.add(o);
  });

  // Dense green around the lawn: scrub up the valley and along the stream to the east.
  const put = (o: THREE.Object3D, x: number, z: number) => {
    o.position.set(x, -0.05, z);
    o.rotation.y = rand() * 6;
    group.add(o);
  };
  // Left open in the middle, so you can see up the valley.
  const gap = (a: number) => Math.abs(a + 0.06) < 0.24;
  for (let i = 0; i < 12; i++) {
    const a = -0.72 + i * 0.19;
    if (gap(a)) continue;
    const r = 36 + rand() * 8;
    put(
      tree(rand, 5 + rand() * 2.5, 6.5 + rand() * 3, LEAF.tropical, 0.3),
      Math.sin(a) * r,
      -Math.cos(a) * r,
    );
  }
  for (let i = 0; i < 40; i++) {
    const a = -0.6 + (i / 39) * 2.5;
    const r = 28 + rand() * 20;
    const colors = rand() < 0.5 ? LEAF.tropical : LEAF.scrub;
    const size = gap(a) ? 1.1 + rand() * 0.8 : 2.4 + rand() * 2.4;
    put(shrub(rand, size, colors, 170), Math.sin(a) * r, -Math.cos(a) * r);
  }

  // Hibiscus along the near bank.
  for (const z of [-30, -23, -17.5, 4, 11, 18, 26])
    put(hibiscus(rand, 0.9 + rand() * 0.4, z % 2 ? 0xffc53d : 0xe8274b), -14.6, z);

  // Neighbours in Hawaiian shirts, sitting cross-legged on the grass along both sidelines.
  let guests = 1893;
  const luck = () => ((guests = (guests * 16807) % 2147483647) - 1) / 2147483646;
  [
    [-11, -7.6],
    [-10.9, -3.2],
    [-11, 1.7],
    [-11.2, 5.1],
    [11, -8.2],
    [11, -4.9],
    [11.2, 4.6],
    [11.4, 7.7],
  ].forEach(([x, z], i) => {
    const yaw = Math.atan2(-x!, -z! * 0.5); // toward the net
    const at = { x: x!, y: -0.04, z: z!, yaw };
    group.add(...spectator(assets, luck, at, (i * 0.618) % 1, CROSS_LEGGED, 'aloha'));
  });
  const crowd = crowdDriver();

  const parakeets = buildParakeets(rand);
  group.add(parakeets.group);

  scene.add(group);
  return {
    group,
    rare: parakeets,
    update: (t, heading) => {
      day.update(t);
      parakeets.update(t, heading);
      stream.update(t);
      crowd.update(t);
    },
    cheer: crowd.cheer,
    setScore: board.set,
  };
}
