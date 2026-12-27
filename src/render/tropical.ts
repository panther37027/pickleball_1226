/** The tropical resort's court: palms, yuccas and beach chairs on the island (see island.ts). */
import * as THREE from 'three';
import type { GameAssets } from './assets';
import { buildCourt } from './court';
import { buildIsland, yucca } from './island';
import { crowdDriver, spectator } from './spectators';
import { seededRandom } from './seeded';
import { box, castShadows, palm, scoreboard, scoreboardFace, std } from './venueKit';
import type { VenueScene } from './venues';

/** Height of the beach chairs' seats, metres. */
const SEAT = 0.42;

export function buildTropical(scene: THREE.Scene, assets: GameAssets | null): VenueScene {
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
    const rand = seededRandom(77);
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
  const pick = seededRandom(311);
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
  const luck = seededRandom(90210);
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
    group,
    update: (t, heading) => {
      island.update(t, heading);
      crowd.update(t);
    },
    cheer: crowd.cheer,
    setScore: board.set,
    island,
  };
}
