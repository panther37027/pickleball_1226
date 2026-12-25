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
import type { AmbienceKind, Surface } from '../audio/sfx';
import type { GameAssets } from './assets';
import { lightAtCorners } from './farLight';
import { buildCourt } from './court';
import { sliceCuller } from './slices';
import {
  ORDER,
  MATTE,
  matte,
  SHADOW_REACH,
  type ScoreboardTeam,
  box,
  canvasTexture,
  castShadows,
  ground,
  isSharedMaterial,
  palm,
  scoreboard,
  scoreboardFace,
  std,
  sunLight,
} from './venueKit';
import { buildJanitor } from './janitor';
import type { Jets } from './jets';
import type { RareEvent } from './rareEvent';
import { buildJonesFarm } from './jonesFarm';
import { buildWailupe } from './wailupe';
import { type IslandScene, buildIsland, isYuccaMaterial, yucca } from './island';
import { CROWD_ATTRIBUTES, isCrowdMaterial } from './modelCharacter';
import { crowdDriver, spectator } from './spectators';

export type VenueId = 'gym' | 'tropical' | 'wailupe' | 'jones-farm';
export type Ambience = AmbienceKind;

export interface VenueHandle {
  id: VenueId;
  name: string;
  group: THREE.Group;
  /** The ball sound on this floor. */
  surface: Surface;
  ambience: Ambience;
  /**
   * Animate anything that moves (sea, sky, crowd). t = seconds; `heading` is the way the camera
   * looks (radians, 0 = -z), so rare sights happen where they can be seen.
   */
  update(t: number, heading?: number): void;
  /** The spectators cheer, if there are any. */
  cheer?(): void;
  /** The beach's sky, sea and whales. */
  island?: IslandScene;
  /** Planes that fly over now and then. */
  jets?: Jets;
  /** A sight that comes round every five to ten minutes (the beach has its whales). */
  rare?: RareEvent;
  /** Show the score on the venue's scoreboards. Cheap to call every frame. */
  setScore(teams: readonly ScoreboardTeam[]): void;
  /** Hide scenery the camera can't see. Call before drawing. */
  cull?: (camera: THREE.Camera) => void;
}

// ---------------------------------------------------------------- Gymnasium

/** Half width, half length, wall height and roof height of the gym (metres). */
const GYM = { W: 13, L: 17, EAVE: 7, RIDGE: 10.8 } as const;

function buildGym(scene: THREE.Scene, assets: GameAssets | null): VenueHandle {
  const group = new THREE.Group();
  scene.background = new THREE.Color(0x3a2519);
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
  const floor = ground(60, floorMat);
  floor.renderOrder = ORDER.ground;
  group.add(floor);

  group.add(buildCourt({ surface: 0x2b7a5a, kitchen: 0x3c9a73, apron: null }));

  // The room: white lower walls, dark wood boards above, a pitched wooden roof. The walls are
  // one-sided, so the broadcast camera (outside the +x wall) sees straight in.
  const { W, L, EAVE, RIDGE } = GYM;
  const WHITE_TOP = 2.4;
  const roofY = (x: number) => RIDGE - ((RIDGE - EAVE) * Math.abs(x)) / W;
  const boards = canvasTexture(512, 256, (ctx) => {
    for (let b = 0; b < 32; b++) {
      const shade = 0.85 + ((b * 37) % 11) / 36;
      ctx.fillStyle = `rgb(${168 * shade}, ${100 * shade}, ${68 * shade})`;
      ctx.fillRect(b * 16, 0, 16, 256);
      ctx.fillStyle = 'rgba(25, 10, 5, 0.55)';
      ctx.fillRect(b * 16, 0, 2, 256);
    }
  });
  if (boards) {
    boards.wrapS = boards.wrapT = THREE.RepeatWrapping;
    boards.anisotropy = 1; // seen nearly face-on: no need for the costlier filtering
  }
  // Walls, roof and windows fill most of the screen: simple shading keeps them cheap to draw.
  const wood = new THREE.MeshLambertMaterial({ color: boards ? 0xffffff : 0xa86444, map: boards });
  const white = new THREE.MeshLambertMaterial({ color: 0xe9e6dc });
  const ceiling = new THREE.MeshLambertMaterial({ color: 0x9c6c4a });
  const beam = std(0x6b4630);
  const timber = std(0x7a5238);
  const blue = std(0x1f3f7a);
  const black = std(0x1d2224);
  const green = std(0x277a5b, { flatShading: false, roughness: 0.45 });
  // Daylight and trees outside.
  const view = canvasTexture(256, 128, (ctx) => {
    ctx.fillStyle = '#e4eeea';
    ctx.fillRect(0, 0, 256, 128);
    // Leaves: soft overlapping blobs, thinner toward the sky.
    let n = 7;
    const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 900; k++) {
      const y = 128 * Math.sqrt(rnd());
      const g = 95 + rnd() * 110;
      ctx.fillStyle = `rgba(${g * 0.62}, ${g}, ${g * 0.5}, 0.3)`;
      ctx.beginPath();
      ctx.arc(rnd() * 256, y, 1.5 + rnd() * 5, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  if (view) view.anisotropy = 1;
  const glass = new THREE.MeshBasicMaterial({ color: view ? 0xf2f2f2 : 0xcfe0d4, map: view });

  /** A flat one-sided wall piece from (u, y) corners; `at` places wall coordinates in the room. */
  const panel = (
    corners: [number, number][],
    m: THREE.Material,
    at: (u: number, y: number) => [number, number, number],
  ) => {
    const pos: number[] = [];
    const uv: number[] = [];
    for (let n = 1; n < corners.length - 1; n++)
      for (const [u, y] of [corners[0]!, corners[n]!, corners[n + 1]!]) {
        pos.push(...at(u, y));
        uv.push(u / 5, y / 5);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    group.add(new THREE.Mesh(g, m));
  };
  /** A window: one sheet of glass behind dark bars. Built facing +z, then turned to its wall. */
  const windowAt = (
    w: number,
    h: number,
    cols: number,
    rows: number,
    x: number,
    y: number,
    z: number,
    turn: number,
  ) => {
    const o = new THREE.Group();
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glass);
    pane.position.z = 0.03;
    o.add(pane);
    for (let c = 0; c <= cols; c++)
      o.add(box(c % cols ? 0.1 : 0.2, h + 0.2, 0.08, beam, (c / cols - 0.5) * w, 0, 0.05));
    for (let r = 0; r <= rows; r++)
      o.add(box(w + 0.2, r % rows ? 0.1 : 0.2, 0.08, beam, 0, (r / rows - 0.5) * h, 0.05));
    o.position.set(x, y, z);
    o.rotation.y = turn;
    group.add(o);
  };
  /** A fat green air duct along a path, with seams and a dark open mouth at the end. */
  const duct = (points: [number, number, number][], end: THREE.Group) => {
    const path = new THREE.CatmullRomCurve3(
      points.map((q) => new THREE.Vector3(...q)),
      false,
      'centripetal',
    );
    const tube = new THREE.Mesh(new THREE.TubeGeometry(path, 40, 0.62, 16), green);
    tube.castShadow = true;
    end.add(tube);
    const seams = Math.round(path.getLength() / 0.9);
    for (let n = 0; n <= seams; n++) {
      const seam = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.035, 6, 18), green);
      seam.position.copy(path.getPointAt(n / seams));
      seam.lookAt(seam.position.clone().add(path.getTangentAt(n / seams)));
      end.add(seam);
    }
    const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.57, 18), black);
    mouth.position.copy(path.getPointAt(1)).add(new THREE.Vector3(0, -0.01, 0));
    mouth.rotation.x = Math.PI / 2;
    end.add(mouth);
  };

  // Both ends are alike, so whichever end you play from, the far wall is the one in the photos.
  const board = scoreboard('HILLSIDE GYMNASIUM');
  for (const s of [1, -1]) {
    // Built as the far wall (z = -L, facing +z); the second copy is turned round.
    const at = (u: number, y: number): [number, number, number] => [u * s, y, -L * s];
    const wallTop: [number, number][] = [
      [-W, WHITE_TOP],
      [W, WHITE_TOP],
      [W, EAVE],
      [0, RIDGE],
      [-W, EAVE],
    ];
    panel(wallTop, wood, at);
    panel(
      [
        [-W, 0],
        [W, 0],
        [W, WHITE_TOP],
        [-W, WHITE_TOP],
      ],
      white,
      at,
    );
    windowAt(10, 2.7, 6, 2, 0, 7.35, -L * s, s > 0 ? 0 : Math.PI);

    const end = new THREE.Group();
    end.rotation.y = s > 0 ? 0 : Math.PI;
    const z = -L;
    // The scoreboard hangs under the windows, where the hoop was.
    end.add(box(9.4, 2.7, 0.2, black, 0, 4.4, z + 0.12));
    const face = scoreboardFace(board.material, 9.2, 2.5);
    face.position.set(0, 4.4, z + 0.24);
    end.add(face);
    // Blue wall pads below it, doors with exit signs on either side.
    for (let n = 0; n < 5; n++) end.add(box(1.36, 1.9, 0.12, blue, (n - 2) * 1.4, 1.05, z + 0.07));
    for (const x of [-5.3, 5.3]) {
      end.add(box(1.7, 2.3, 0.08, beam, x, 1.15, z + 0.03));
      end.add(box(1.5, 2.15, 0.1, std(0x1f3a33), x, 1.08, z + 0.05));
      end.add(
        box(
          0.5,
          0.2,
          0.06,
          std(0x0b3d20, { emissive: 0x1fae5a, emissiveIntensity: 0.6 }),
          x,
          2.65,
          z + 0.05,
        ),
      );
    }
    // The big green ducts: one sweeps out of the wall and down, the other drops straight.
    duct(
      [
        [-9.8, 7, z + 0.75],
        [-8.4, 7, z + 0.75],
        [-7.1, 6.5, z + 0.75],
        [-6.6, 5.3, z + 0.75],
        [-6.6, 2.9, z + 0.75],
      ],
      end,
    );
    duct(
      [
        [6.6, 8.2, z + 0.75],
        [6.6, 5.5, z + 0.75],
        [6.6, 2.9, z + 0.75],
      ],
      end,
    );
    // A slatted vent high on the right, and a tied-back divider curtain in each corner.
    for (let n = 0; n < 7; n++)
      end.add(box(1.4, 0.13, 0.08, std(0x6d8a7c), 9.4, 4.9 + n * 0.2, z + 0.06));
    for (const x of [-W + 0.7, W - 0.7]) {
      const net = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.3, 4.3, 8), std(0xb79f78));
      net.position.set(x, 4.75, z + 3);
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.5, 2.6, 8), std(0x2463b8));
      skirt.position.set(x, 1.3, z + 3);
      end.add(net, skirt);
    }
    group.add(end);

    // Side wall: s = 1 is the -x wall, s = -1 the +x wall.
    const side = (u: number, y: number): [number, number, number] => [-W * s, y, -u * s];
    const rect = (y0: number, y1: number): [number, number][] => [
      [-L, y0],
      [L, y0],
      [L, y1],
      [-L, y1],
    ];
    panel(rect(0, WHITE_TOP), white, side);
    panel(rect(WHITE_TOP, EAVE), wood, side);
    // The roof slope above it.
    const roof = (u: number, k: number): [number, number, number] => [
      -W * s * (1 - k),
      EAVE + (RIDGE - EAVE) * k,
      -u * s,
    ];
    panel(rect(0, 1), ceiling, roof);
  }
  // High windows and hoops along the sides. On the +x side only the ends of the wall have any
  // (out of the broadcast camera's view of the court).
  for (const [x, zs] of [
    [-W, [-12.6, -6.3, 0, 6.3, 12.6]],
    [W, [-13.4, 13.4]],
  ] as const)
    for (const z of zs) windowAt(4.4, 1.3, 4, 1, x, 6, z, x < 0 ? Math.PI / 2 : -Math.PI / 2);
  for (const x of [-W, W])
    for (const z of [-11.5, 11.5]) {
      const s = Math.sign(x);
      const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.06, 18), std(0xf2f2ee));
      fan.rotation.z = Math.PI / 2;
      fan.scale.set(0.85, 1, 1.05);
      fan.position.set(x - s * 1.3, 3.5, z);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.02, 6, 16), std(0xd9541e));
      rim.rotation.x = Math.PI / 2;
      rim.position.set(x - s * 1.6, 3.2, z);
      group.add(fan, rim, box(1.3, 0.07, 0.07, black, x - s * 0.65, 3.7, z));
      group.add(box(1.3, 0.07, 0.07, black, x - s * 0.65, 3.2, z));
    }

  // Rafters, braces and a ridge beam, with bell lamps hanging between them.
  const slope = Math.atan2(RIDGE - EAVE, W);
  const rafter = Math.hypot(W, RIDGE - EAVE);
  const lampGlow = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xeef0ff,
    emissiveIntensity: 1.3,
  });
  for (let z = -15; z <= 15; z += 5) {
    for (const s of [1, -1]) {
      const r = box(rafter, 0.36, 0.24, timber, (s * W) / 2, (EAVE + RIDGE) / 2 - 0.2, z);
      r.rotation.z = -s * slope;
      const brace = box(3.6, 0.22, 0.2, timber, s * (W - 1.5), EAVE - 0.55, z);
      brace.rotation.z = -s * 0.85;
      if (s < 0 || Math.abs(z) > 9) group.add(brace);
      group.add(r);
    }
  }
  group.add(box(0.3, 0.45, 2 * L, timber, 0, RIDGE - 0.3, 0));
  for (const x of [-7.5, -2.5, 2.5, 7.5])
    for (let z = -12.5; z <= 12.5; z += 5) {
      const y = roofY(x) - 1.3;
      group.add(box(0.04, 1.2, 0.04, black, x, y + 0.7, z));
      const bell = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.45, 14, 1, true), std(0x8f9698));
      bell.position.set(x, y, z);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), lampGlow);
      bulb.scale.y = 0.45;
      bulb.position.set(x, y - 0.22, z);
      group.add(bell, bulb);
    }

  // The room casts no shadows, so the floor stays clean: only players, net and bleachers do.
  for (const part of group.children)
    if (part.name !== 'court')
      part.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh) return;
        o.castShadow = false;
        if (part !== floor) o.userData.unshadowed = true; // nor do any fall on the walls
      });

  // Bleachers along the -x wall, with a scattering of spectators.
  const seat = std(0x9a7a52);
  const riser = std(0x4b4f58);
  // A small fixed-seed random generator: the crowd looks the same every visit.
  let seed = 1226;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let r = 0; r < 3; r++) {
    const x = -9.7 - r * 1.1;
    const y = 0.45 + r * 0.55;
    group.add(box(1.1, 0.1, 22, seat, x, y, 0));
    group.add(box(1.1, y, 22, riser, x, y / 2 - 0.05, 0));
    for (let i = 0; i < 8; i++) {
      if (rand() < 0.35) continue;
      const z = -9.8 + i * 2.8 + (rand() - 0.5) * 1.2;
      // Facing the court (+x), near the seat's edge so the legs hang free.
      const at = { x: x + 0.28, y, z, yaw: Math.PI / 2 };
      group.add(...spectator(assets, rand, at, ((r * 9 + i) * 0.618) % 1));
    }
  }

  const crowd = crowdDriver();
  const janitor = buildJanitor(assets, rand, L, -5.3);
  group.add(janitor.group);

  scene.add(group);
  return {
    id: 'gym',
    name: 'Hillside Gymnasium',
    group,
    surface: 'wood',
    ambience: 'gym',
    update: (t, heading) => {
      crowd.update(t);
      janitor.update(t, heading);
    },
    cheer: crowd.cheer,
    rare: janitor,
    setScore: board.set,
  };
}

// ---------------------------------------------------------------- Tropical resort

/** Height of the beach chairs' seats, metres. */
const SEAT = 0.42;

function buildTropical(scene: THREE.Scene, assets: GameAssets | null): VenueHandle {
  // Sky, sun, clouds, sea, sand and whales (see island.ts).
  const island = buildIsland(scene);
  const group = island.group;
  group.add(buildCourt({ surface: 0x2a6fb5, kitchen: 0x3f8fd0, apron: 0x3f8f5a }));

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
      for (let k = 0; k < 2; k++) {
        const ang = rand() * Math.PI * 2;
        const d = 1 + rand() * 1.2;
        const kind = ['Plant_1', 'Plant_2', 'Plant_3', 'Flowers', 'Grass'][Math.floor(rand() * 5)]!;
        put(kind, x + Math.cos(ang) * d, z + Math.sin(ang) * d, null, 1 + rand() * 0.6, rand() * 6);
      }
    });
    // Rocks along the shore, beyond the far baseline.
    for (let i = 0; i < 8; i++) {
      put(
        `Rock_${(i % 4) + 1}`,
        -14 + i * 4 + rand() * 2,
        -21 - rand() * 2.5,
        null,
        1.5 + rand() * 1.5,
        rand() * 6,
      );
    }
  } else {
    for (const [x, z, h, lean, a] of PALMS) group.add(palm(x, z, h, lean, a));
  }

  // Yucca bushes: by the palms, and dotted about the sand.
  let yuccaSeed = 311;
  const pick = () => ((yuccaSeed = (yuccaSeed * 16807) % 2147483647) - 1) / 2147483646;
  const YUCCAS: [number, number][] = [
    ...PALMS.map(([x, z], i): [number, number] => [x + (i % 2 ? 1.5 : -1.4), z + (i % 3) - 1.2]),
    [-7.6, -9.5],
    [-8.4, 2.5],
    [-7.8, 10.5],
    [7.6, -11.5],
    [9.5, -6.5],
    [10.5, 9.5],
    [-3.5, -16.5],
    [3.8, -17.5],
    [-17, 1],
    [-18, 9],
    [15.5, -4],
  ];
  for (const [x, z] of YUCCAS) {
    const y = yucca(pick, 1.1 + pick() * 0.7);
    y.position.set(x, 0, z);
    y.rotation.y = pick() * 6;
    group.add(y);
  }

  // A few people watching from beach chairs under umbrellas.
  let guestSeed = 90210;
  const luck = () => ((guestSeed = (guestSeed * 16807) % 2147483647) - 1) / 2147483646;
  const frame = std(0xf4efe2);
  const canvas = std(0x2f8f9d);
  let guest = 0;
  for (const [x, z, color, seats] of [
    [-12.6, -7.6, 0xe74c3c, 2],
    [-12.8, 2, 0xf1c40f, 2],
    [12.4, -9.8, 0x2a9d8f, 1],
    [13, 8.5, 0xe9edf0, 2],
  ] as const) {
    const spot = new THREE.Group();
    spot.name = 'umbrella';
    const yaw = Math.atan2(-x, z * -0.6); // toward the court
    spot.position.set(x, 0, z);
    spot.rotation.y = yaw;
    const top = new THREE.Mesh(new THREE.ConeGeometry(1.75, 0.65, 8), std(color));
    top.position.y = 2.75;
    top.castShadow = true;
    spot.add(box(0.06, 2.7, 0.06, std(0xeeeeee), 0, 1.35, -0.35), top);
    for (let i = 0; i < seats; i++) {
      const across = seats === 1 ? 0.6 : i ? 0.75 : -0.75;
      // A low chair with a leaning back.
      spot.add(box(0.6, 0.05, 0.6, canvas, across, SEAT, 0));
      const back = box(0.6, 0.75, 0.05, canvas, across, SEAT + 0.34, -0.42);
      back.rotation.x = -0.32;
      spot.add(back);
      for (const side of [-0.32, 0.32]) {
        spot.add(box(0.05, 0.05, 0.75, frame, across + side, SEAT, -0.02));
        for (const leg of [-0.32, 0.3])
          spot.add(box(0.05, SEAT, 0.05, frame, across + side, SEAT / 2, leg));
      }
      const seat = new THREE.Vector3(across, 0, 0.02).applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        yaw,
      );
      const at = { x: x + seat.x, y: SEAT, z: z + seat.z, yaw };
      group.add(...spectator(assets, luck, at, (guest++ * 0.618) % 1));
    }
    group.add(spot);
  }
  const crowd = crowdDriver();

  // A driftwood scoreboard at each end, between two surfboards. Low, so the sea shows over it.
  const board = scoreboard('TROPICAL RESORT', 'driftwood');
  const bamboo = std(0xc9a866);
  const thatch = std(0xb08d4f, { roughness: 1 });
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    g.position.z = s * 18.8;
    g.rotation.y = s < 0 ? 0 : Math.PI;
    const face = scoreboardFace(board.material, 6.4, 1.74);
    face.position.set(0, 1.85, 0.08);
    g.add(face, box(6.6, 1.92, 0.12, std(0x7a5a3a), 0, 1.85, 0));
    for (const x of [-3.1, 3.1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 3.1, 8), bamboo);
      post.position.set(x, 1.55, -0.12);
      g.add(post);
    }
    // A strip of thatch along the top.
    for (let i = 0; i < 34; i++) {
      const tuft = box(0.24, 0.42, 0.05, thatch, -3.3 + i * 0.2, 2.86, 0.1);
      tuft.rotation.set(-0.5, 0, ((i % 5) - 2) * 0.09);
      g.add(tuft);
    }
    const surf = new THREE.SphereGeometry(1, 14, 10);
    for (const [x, color, stripe, lean] of [
      [-4.1, 0x2fb5b0, 0xfff4d8, 0.08],
      [4.1, 0xf0704a, 0xffe27a, -0.08],
    ] as const) {
      const plank = new THREE.Mesh(surf.clone(), std(color, { flatShading: false }));
      plank.scale.set(0.34, 1.35, 0.045);
      const line = new THREE.Mesh(surf.clone(), std(stripe, { flatShading: false }));
      line.scale.set(0.07, 1.3, 0.052);
      const both = new THREE.Group().add(plank, line);
      both.position.set(x, 1.28, 0);
      both.rotation.z = lean;
      g.add(both);
    }
    castShadows(g, false);
    group.add(g);
  }

  scene.add(group);
  return {
    id: 'tropical',
    name: 'Tropical resort',
    group,
    surface: 'court',
    ambience: 'tropical',
    update: (t, heading) => {
      island.update(t, heading);
      crowd.update(t);
    },
    cheer: crowd.cheer,
    setScore: board.set,
    island,
  };
}

/** Stands in for a location until it's built. */
export const emptyVenue = (id: VenueId): VenueHandle => ({
  id,
  name: '',
  group: new THREE.Group(),
  surface: 'court',
  ambience: id === 'jones-farm' ? 'campus' : id,
  update: () => {},
  setScore: () => {},
});

export const VENUES: Readonly<
  Record<VenueId, (scene: THREE.Scene, assets: GameAssets | null) => VenueHandle>
> = {
  gym: buildGym,
  tropical: buildTropical,
  wailupe: (scene, assets) => ({
    id: 'wailupe',
    name: 'Wailupe Valley',
    surface: 'court',
    ambience: 'wailupe',
    ...buildWailupe(scene, assets),
  }),
  'jones-farm': (scene, assets) => ({
    id: 'jones-farm',
    name: 'Intel Jones Farm',
    surface: 'court',
    ambience: 'campus',
    ...buildJonesFarm(scene, assets),
  }),
};

type PlainMaterial =
  THREE.MeshStandardMaterial | THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;
const isPlainMaterial = (m: THREE.Material): m is PlainMaterial =>
  m instanceof THREE.MeshStandardMaterial ||
  m instanceof THREE.MeshLambertMaterial ||
  m instanceof THREE.MeshBasicMaterial;

const HAS_PICTURE = ['map', 'normalMap', 'alphaMap', 'aoMap', 'emissiveMap', 'lightMap', 'bumpMap'];

/**
 * Plain colours can be painted onto the shapes instead, so things that differ only in colour are
 * drawn together. Returns what the material has in common with others, or null to leave it alone.
 */
function paintKey(m: PlainMaterial): string | null {
  if (m instanceof THREE.MeshBasicMaterial || m.transparent || m.alphaTest > 0) return null;
  if (hasOwnShader(m) || !m.emissive.equals(new THREE.Color(0))) return null;
  if (HAS_PICTURE.some((k) => (m as unknown as Record<string, unknown>)[k])) return null;
  // Which sides show matters: the gym's side view looks in through the back of a wall.
  if (isDull(m)) return `dull/${m.side}/${m.fog}`;
  const shine =
    m instanceof THREE.MeshStandardMaterial
      ? // A small difference in shine can't be seen at this distance.
        `${m.roughness.toFixed(1)}/${m.metalness.toFixed(1)}`
      : `dull/${Boolean(m.userData.shadowed)}`;
  return `${shine}/${m.side}/${m.fog}`;
}

/** Rough enough that highlights don't show (see std), and lit by shadows like the rest. */
const isDull = (m: PlainMaterial) =>
  m instanceof THREE.MeshStandardMaterial
    ? m.roughness >= MATTE && m.metalness === 0
    : Boolean(m.userData.shadowed);

/** One material for everything painted that shares a paintKey. Facets are in the shapes themselves. */
function paintedLike(m: PlainMaterial, near: boolean): PlainMaterial {
  const look = {
    color: 0xffffff,
    vertexColors: true,
    side: m.side,
    fog: (m as THREE.MeshLambertMaterial).fog,
  };
  if (isDull(m)) return near ? matte(look) : lightAtCorners(new THREE.MeshLambertMaterial(look));
  const plain = m.clone();
  plain.setValues(look);
  (plain as THREE.MeshStandardMaterial).flatShading = false;
  return plain;
}

/** Materials with their own shader code can't be swapped for a plain one. */
const hasOwnShader = (m: THREE.Material) =>
  isCrowdMaterial(m) || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;

/** The shape with flat faces: no corner shared between two that point different ways. */
function facets(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  flat.setIndex(Array.from({ length: flat.attributes.position!.count }, (_, i) => i));
  g.dispose();
  return flat;
}

/** Colour every corner of a shape, over any colours it already has. */
function paint(g: THREE.BufferGeometry, color: THREE.Color, keep: boolean): void {
  const n = g.attributes.position!.count;
  const old = keep ? (g.attributes.color as THREE.BufferAttribute | undefined) : undefined;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    c[i * 3] = color.r * (old?.getX(i) ?? 1);
    c[i * 3 + 1] = color.g * (old?.getY(i) ?? 1);
    c[i * 3 + 2] = color.b * (old?.getZ(i) ?? 1);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
}

/** Fewer triangles than this cost less to draw than a separate piece does. */
const FEW = 1000;

/**
 * Merge static scenery that shares a material into one mesh each: hundreds of props become a
 * handful of draw calls. Objects marked `userData.dynamic` (the sea, the sky) and the court are left alone.
 */
export function mergeStatic(group: THREE.Group): void {
  group.updateMatrixWorld(true);
  // One bucket for each material near the court, and another for the same beyond the reach of
  // shadows, which then needn't look for any.
  type Bucket = {
    material: THREE.Material;
    near: boolean;
    geos: THREE.BufferGeometry[];
    cast: boolean;
    order: number;
  };
  const buckets = new Map<string, Bucket>();
  const painted = new Map<string, PlainMaterial>();
  const box = new THREE.Box3();
  const remove: THREE.Mesh[] = [];
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.userData.dynamic || Array.isArray(m.material)) return;
    let a: THREE.Object3D | null = m;
    while (a) {
      if (a.name === 'court' || a.userData.dynamic) return;
      a = a.parent;
    }
    if (!isPlainMaterial(m.material)) return;
    // Points shared between triangles stay shared: they're worked out once, not once for each.
    let g = m.geometry.clone();
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position!.count }, (_, i) => i));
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
      if (!['position', 'normal', 'uv', 'color', ...CROWD_ATTRIBUTES].includes(name))
        g.deleteAttribute(name);
    // Every geometry in a merge needs the same attributes: models without UVs get blank ones.
    if (!g.attributes.uv)
      g.setAttribute(
        'uv',
        new THREE.BufferAttribute(new Float32Array(g.attributes.position!.count * 2), 2),
      );
    if (!g.attributes.normal) g.computeVertexNormals();
    const vc = m.material.vertexColors;
    if (vc && !g.attributes.color) return;
    let material: PlainMaterial = m.material;
    box.setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute);
    const near =
      !m.userData.unshadowed &&
      box.min.x < SHADOW_REACH &&
      box.max.x > -SHADOW_REACH &&
      box.min.z < SHADOW_REACH &&
      box.max.z > -SHADOW_REACH;
    const kind = paintKey(material);
    if (kind) {
      if ((material as THREE.MeshStandardMaterial).flatShading) g = facets(g);
      paint(g, material.color, vc);
      let plain = painted.get(`${kind}|${near}`);
      if (!plain) {
        plain = paintedLike(material, near);
        painted.set(`${kind}|${near}`, plain);
      }
      material = plain;
    } else if (!vc && g.attributes.color) g.deleteAttribute('color');
    const key = `${kind ?? material.uuid}|${near}|${m.renderOrder}`;
    const b = buckets.get(key) ?? {
      material,
      near,
      geos: [],
      cast: false,
      order: m.renderOrder,
    };
    b.geos.push(g);
    b.cast ||= m.castShadow;
    buckets.set(key, b);
    remove.push(m);
  });
  for (const m of remove) {
    m.parent?.remove(m);
    m.geometry.dispose();
  }
  // A few far things aren't worth a piece of their own: they go with the near ones.
  for (const [key, far] of buckets) {
    const near = buckets.get(key.replace('|false|', '|true|'));
    if (far.near || !near) continue;
    if (far.geos.reduce((n, g) => n + g.index!.count / 3, 0) > FEW) continue;
    near.geos.push(...far.geos);
    buckets.delete(key);
  }
  for (const { material, near, geos, cast, order } of buckets.values()) {
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.renderOrder = order;
    mesh.castShadow = cast && near;
    mesh.receiveShadow =
      near &&
      !isCrowdMaterial(material) && // off the court, where hardly any fall
      (material instanceof THREE.MeshStandardMaterial || Boolean(material.userData.shadowed));
    group.add(mesh);
  }
  settle(group);
}

/** Drop holders the merge emptied, so they aren't gone through every frame. Named ones are kept to be found by. */
function settle(group: THREE.Object3D): void {
  for (const o of [...group.children]) {
    if (o.userData.dynamic) continue;
    settle(o);
    const holder = o.type === 'Group' || o.type === 'Object3D';
    if (holder && !o.name && o.children.length === 0) group.remove(o);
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
      const light = o as THREE.DirectionalLight;
      if (light.isDirectionalLight) light.dispose(); // its shadow picture is a big one
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        if (isSharedMaterial(mat)) continue; // shared, reused
        if (isCrowdMaterial(mat) || isYuccaMaterial(mat) || mat.userData.fromAssets) continue; // shared with loaded models
        (mat as THREE.MeshStandardMaterial).map?.dispose();
        mat.dispose();
      }
    });
  }
  const v = VENUES[id](scene, assets);
  mergeStatic(v.group);
  v.cull = sliceCuller(v.group);
  return v;
}

export const COURT_FOOTPRINT = { halfWidth: COURT.width / 2, halfLength: HALF_LENGTH };
