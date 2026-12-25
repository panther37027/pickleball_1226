/**
 * Intel Jones Farm, Hillsboro, Oregon: a blue basketball court tucked between long white
 * buildings, with big maples, a sand volleyball court and a lawn. Modelled by hand after an
 * aerial photo of an Intel campus court; no logos.
 *
 * The walls close to the court are one-sided, so the broadcast camera (which stands inside the
 * east building) sees straight through.
 */
import * as THREE from 'three';
import type { GameAssets } from './assets';
import { buildCourt } from './court';
import { LEAF, fir, shrub, tree } from './foliage';
import { fairDay } from './island';
import { buildHelicopter } from './helicopter';
import { Jets } from './jets';
import { TYPING } from './modelCharacter';
import { buildPaddle } from './paddle';
import type { RareEvent } from './rareEvent';
import { crowdDriver, spectator } from './spectators';
import {
  type ScoreboardTeam,
  basketballLines,
  box,
  canvasTexture,
  castShadows,
  hoop,
  matte,
  wideGround,
  scoreboard,
  scoreboardFace,
  std,
} from './venueKit';

export function buildJonesFarm(
  scene: THREE.Scene,
  assets: GameAssets | null,
): {
  group: THREE.Group;
  update: (t: number, heading?: number) => void;
  cheer: () => void;
  setScore: (teams: readonly ScoreboardTeam[]) => void;
  jets: Jets;
  rare: RareEvent;
} {
  let seed = 2501;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const day = fairDay(scene, {
    sun: [-0.75, 1.05, 0.75],
    top: 0x3d7cc4,
    mid: 0x93bfe2,
    low: 0xdfeaf0,
    ground: 0x7d8468,
    clouds: { count: 20, radius: 1500, heights: [30, 120] },
    haze: [160, 1700],
  });
  const group = day.group;
  const flat = (w: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m);
    p.rotation.x = -Math.PI / 2;
    p.position.set(x, y, z);
    p.receiveShadow = true;
    group.add(p);
  };

  // Grass, going dry in patches.
  const lawnMap = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#5f8440';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 14; i++) {
      const [x, y, r] = [rand() * 256, rand() * 256, 14 + rand() * 30];
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(150, 128, 82, 0.35)');
      g.addColorStop(1, 'rgba(150, 128, 82, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 5200; i++) {
      const g = 95 + rand() * 60;
      ctx.fillStyle = `rgba(${g * 0.75}, ${g}, ${g * 0.45}, 0.45)`;
      ctx.fillRect(rand() * 256, rand() * 256, 1.5, 2 + rand() * 3);
    }
  });
  if (lawnMap) lawnMap.wrapS = lawnMap.wrapT = THREE.RepeatWrapping;
  group.add(
    ...wideGround(
      new THREE.Shape([
        new THREE.Vector2(-200, -200),
        new THREE.Vector2(200, -200),
        new THREE.Vector2(200, 200),
        new THREE.Vector2(-200, 200),
      ]),
      matte({ color: lawnMap ? 0xffffff : 0x5f8440, map: lawnMap }),
      -0.03,
      400 / 26,
    ),
  );
  const paved = (color: number) => std(color, { flatShading: false, roughness: 0.95 });
  flat(13, 220, paved(0x77736d), -50, -0.02, 0); // the service road
  flat(2.4, 60, paved(0xb5b0a6), 15.4, -0.02, -10); // the path by the building
  flat(11, 23, paved(0xcdb68c), -20.5, -0.02, 1); // sand volleyball

  // The court: bright blue, white basketball lines, a pickleball court in the middle.
  const HW = 9.6;
  const HL = 17;
  flat(2 * HW + 1, 2 * HL + 1, paved(0x5b86d6), 0, -0.008, 0);
  group.add(basketballLines(HW, HL, 0xdfe7f5, -0.003));
  group.add(buildCourt({ surface: 0x2c5cae, kitchen: 0x4274c6, apron: null }));
  group.add(
    hoop(0, -HL - 0.4, 0, 'square', 0xe4eaee),
    hoop(0, HL + 0.4, Math.PI, 'square', 0xe4eaee),
  );

  // Volleyball net, across the middle of the sand.
  const post = std(0x3f4a57);
  for (const x of [-26.1, -14.9]) group.add(box(0.12, 2.6, 0.12, post, x, 1.3, 1));
  const net = std(0xf2f2f2, { transparent: true, opacity: 0.35, flatShading: false });
  group.add(box(11.2, 0.95, 0.03, net, -20.5, 1.95, 1));
  group.add(box(11.2, 0.07, 0.05, std(0xffffff), -20.5, 2.43, 1));

  // White panel buildings with ribbon windows. `at` runs along the wall; only the front is drawn.
  const wallMap = canvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = '#eceae4';
    ctx.fillRect(0, 0, 256, 256);
    // One bay: two window bands, panel joints.
    for (const y of [46, 162]) {
      ctx.fillStyle = '#2f4354';
      ctx.fillRect(0, y, 256, 52);
      const g = ctx.createLinearGradient(0, y, 256, y + 52);
      g.addColorStop(0, 'rgba(170, 205, 230, 0.45)');
      g.addColorStop(0.5, 'rgba(120, 160, 190, 0.1)');
      g.addColorStop(1, 'rgba(180, 210, 230, 0.35)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y, 256, 52);
      ctx.fillStyle = '#d5d3cc';
      for (const x of [0, 64, 128, 192]) ctx.fillRect(x, y, 4, 52);
    }
    ctx.fillStyle = 'rgba(120, 118, 110, 0.5)';
    ctx.fillRect(0, 0, 3, 256);
    ctx.fillRect(0, 126, 256, 2);
  });
  if (wallMap) wallMap.wrapS = wallMap.wrapT = THREE.RepeatWrapping;
  const wallMat = new THREE.MeshLambertMaterial({
    color: wallMap ? 0xffffff : 0xeceae4,
    map: wallMap,
  });
  const wall = (length: number, height: number, x: number, z: number, yaw: number) => {
    const g = new THREE.PlaneGeometry(length, height);
    const uv = g.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * length) / 9);
    const m = new THREE.Mesh(g, wallMat);
    m.position.set(x, height / 2, z);
    m.rotation.y = yaw;
    group.add(m);
  };
  const H = 11;
  wall(76, H, 18, -17, -Math.PI / 2); // east, alongside
  wall(33, H, 1.5, 21, Math.PI); // south, behind the near baseline
  wall(130, 12, 0, -74, 0); // north, across the lawn
  wall(150, 10, -78, 0, Math.PI / 2); // west, over the road
  // Roof plant on the north building.
  const plant = std(0xb9bdbd);
  for (const [x, w] of [
    [-34, 12],
    [-8, 20],
    [26, 9],
  ] as const)
    group.add(box(w, 3, 6, plant, x, 13.4, -79));

  // Scoreboards: on posts beyond the north hoop, and on the south building.
  const board = scoreboard('INTEL JONES FARM');
  const black = std(0x1d2224);
  for (const [z, yaw, y] of [
    [-23, 0, 5.7],
    [20.7, Math.PI, 6.3],
  ] as const) {
    const g = new THREE.Group();
    g.add(box(9.4, 2.7, 0.2, black, 0, y, 0));
    const face = scoreboardFace(board.material, 9.2, 2.5);
    face.position.set(0, y, 0.12);
    g.add(face);
    if (!yaw) for (const x of [-3.6, 3.6]) g.add(box(0.22, y, 0.22, post, x, y / 2, -0.15));
    g.position.z = z;
    g.rotation.y = yaw;
    castShadows(g, false);
    group.add(g);
  }

  // A picnic shelter and benches.
  const wood = std(0x8a6a48);
  const shelter = new THREE.Group();
  for (const x of [-2.2, 2.2])
    for (const z of [-2.2, 2.2]) shelter.add(box(0.16, 2.6, 0.16, wood, x, 1.3, z));
  for (let i = 0; i < 9; i++) shelter.add(box(5.4, 0.12, 0.2, wood, 0, 2.7, -2.4 + i * 0.6));
  shelter.add(box(1.9, 0.07, 0.8, wood, 0, 0.75, 0));
  for (const z of [-0.75, 0.75]) shelter.add(box(1.9, 0.06, 0.3, wood, 0, 0.45, z));
  shelter.position.set(11, 0, -26);
  group.add(shelter);
  for (const z of [-6, 1]) {
    group.add(box(0.45, 0.07, 1.9, wood, -11.6, 0.45, z));
    for (const e of [-0.8, 0.8]) group.add(box(0.4, 0.45, 0.1, post, -11.6, 0.22, z + e));
  }

  // Players between games, working: two on each court bench, two at the picnic table.
  const silver = std(0xb9bec4, { roughness: 0.4 });
  const keys = std(0x2b2f36);
  const glow = std(0xbfe0ff, { emissive: 0x7fb6e6, emissiveIntensity: 0.7 });
  const spare = buildPaddle(0xf2f2f2, 0x2c5cae).group;
  const worker = (x: number, z: number, yaw: number, lap: number, reach: number, i: number) => {
    const SEAT = 0.485;
    group.add(...spectator(assets, rand, { x, y: SEAT, z, yaw }, (i * 0.618) % 1, TYPING));
    const laptop = new THREE.Group();
    laptop.name = 'laptop';
    laptop.add(
      box(0.34, 0.018, 0.24, silver, 0, 0, 0),
      box(0.29, 0.006, 0.12, keys, 0, 0.011, -0.03),
    );
    const lid = new THREE.Group();
    lid.add(
      box(0.34, 0.23, 0.012, silver, 0, 0.115, 0),
      box(0.31, 0.2, 0.004, glow, 0, 0.117, -0.008),
    );
    lid.position.set(0, 0.008, 0.12);
    lid.rotation.x = 0.32; // tipped back, away from them
    laptop.add(lid);
    const at = new THREE.Group();
    at.position.set(x, 0, z);
    at.rotation.y = yaw;
    laptop.position.set(0, lap, reach);
    // A paddle on the ground by their feet.
    const paddle = spare.clone();
    paddle.rotation.set(-Math.PI / 2, 0, 0.5 + i);
    paddle.position.set(0.34, 0.02, 0.35);
    at.add(laptop, paddle);
    castShadows(at, false);
    group.add(at);
  };
  let n = 0;
  for (const z of [-6, 1])
    for (const e of [-0.48, 0.48]) worker(-11.52, z + e, Math.PI / 2, 0.68, 0.4, n++);
  for (const s of [-1, 1]) worker(11 + s * 0.4, -26 + s * 0.75, s < 0 ? 0 : Math.PI, 0.8, 0.5, n++);

  // The maples: a row between the volleyball court and the road, two by the building.
  const put = (o: THREE.Object3D, x: number, z: number) => {
    o.position.set(x, 0, z);
    o.rotation.y = rand() * 6;
    group.add(o);
  };
  for (const [x, z, h, s] of [
    [-33, -16, 12, 11],
    [-35, -5, 13, 12],
    [-33, 6, 11, 11],
    [-34, 17, 12, 12],
    [13.2, 11.5, 8.5, 6.5],
    [13.4, -14.5, 9, 7],
  ] as const)
    put(tree(rand, h, s, LEAF.maple), x, z);
  // Shrubs along the walls, more trees over the lawn, and firs on the skyline.
  for (let i = 0; i < 12; i++)
    put(shrub(rand, 1.2 + rand() * 0.7, LEAF.maple, 120), 16.9, -44 + i * 5);
  for (let i = 0; i < 9; i++) put(shrub(rand, 1.3 + rand(), LEAF.scrub, 120), -12 + i * 3.3, 20);
  for (let i = 0; i < 7; i++)
    put(
      tree(rand, 8 + rand() * 3, 8, LEAF.maple, 0.3),
      -36 + i * 12 + rand() * 3,
      -60 + rand() * 6,
    );
  for (let i = 0; i < 26; i++) {
    // Shorter in the middle, so there's sky for the jets.
    const x = -110 + i * 8.6 + rand() * 4;
    put(fir(rand, Math.abs(x) < 45 ? 9 + rand() * 5 : 18 + rand() * 12), x, -98 - rand() * 22);
  }

  const crowd = crowdDriver();
  const jets = new Jets(rand);
  const helicopter = buildHelicopter(rand);
  group.add(jets.group, helicopter.group);

  scene.add(group);
  return {
    group,
    update: (t, heading) => {
      day.update(t);
      jets.update(t, heading);
      helicopter.update(t, heading);
      crowd.update(t);
    },
    cheer: crowd.cheer,
    setScore: board.set,
    jets,
    rare: helicopter,
  };
}
