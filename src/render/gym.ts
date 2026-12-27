/** Hillside Gymnasium: a wooden sports hall modelled on photos, with a seated crowd. */
import * as THREE from 'three';
import type { GameAssets } from './assets';
import { buildCourt } from './court';
import { buildJanitor } from './janitor';
import { archedWindow, curtain, duct, louvre, slatPaint, wallHoop, wallPad } from './gymParts';
import { crowdDriver, spectator } from './spectators';
import { seededRandom } from './seeded';
import {
  ORDER,
  box,
  canvasTexture,
  ground,
  scoreboard,
  scoreboardFace,
  std,
  sunLight,
} from './venueKit';
import type { VenueScene } from './venues';

/** Half width, half length, wall height and roof height of the gym (metres). */
const GYM = { W: 13, L: 17, EAVE: 7, RIDGE: 10.8 } as const;
/** The end walls' doors, metres either side of the middle: just past the air ducts. */
export const DOOR = 8.2;
/** Half the width of the gap in the middle of the bleachers. */
const AISLE = 0.75;

export function buildGym(scene: THREE.Scene, assets: GameAssets | null): VenueScene {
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
  const blue = std(0x2b59ac);
  const black = std(0x1d2224);
  // Daylight and trees outside.
  const view = canvasTexture(256, 128, (ctx) => {
    ctx.fillStyle = '#e4eeea';
    ctx.fillRect(0, 0, 256, 128);
    // Leaves: soft overlapping blobs, thinner toward the sky.
    const rnd = seededRandom(7);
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
  // Both ends are alike, so whichever end you play from, the far wall is the one in the photos.
  const slatFace = slatPaint(); // the same for both, so they're drawn together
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

    const end = new THREE.Group();
    end.rotation.y = s > 0 ? 0 : Math.PI;
    const z = -L;
    // Seven panes wide, under one shallow arch.
    const window = archedWindow(glass, beam);
    window.position.set(0, 6, z);
    end.add(window);
    // The scoreboard hangs under the windows, where the hoop was.
    end.add(box(9.4, 2.7, 0.2, black, 0, 4.4, z + 0.12));
    const face = scoreboardFace(board.material, 9.2, 2.5);
    face.position.set(0, 4.4, z + 0.24);
    end.add(face);
    // One wide blue wall pad below it (gaps in it would be a pixel wide from the court), doors with exit signs on either side.
    const pad = wallPad(6.96, 1.9, blue); // with the same sloping edges as the side walls'
    pad.position.set(0, WHITE_TOP / 2, z + 0.02);
    pad.name = 'end-pad';
    end.add(pad);
    for (const x of [-DOOR, DOOR]) {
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
    // The big green ducts: one starts with a slanted end, bends and drops; the other comes down from
    // the roof and curves away into the wall. A closed silver louvre high on the right.
    const [left, right] = [duct('bend'), duct('into-wall')];
    left.position.set(-6.6, 0, z);
    right.position.set(6.6, 0, z);
    const slats = louvre(slatFace);
    slats.position.set(9.4, 5.5, z);
    end.add(left, right, slats);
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
  // Fixed to both side walls: hoops on arms, facing each other across the floor past the ends of
  // the bleachers; blue sound panels along the white; and the divider curtain, tied back in line with
  // the net. The panels are one-sided, like the walls, so the side view looks through them.
  let nearCurtain: THREE.Object3D | null = null;
  for (const s of [1, -1]) {
    // Built against a wall behind it (facing +z), then turned to the wall at -x or +x.
    const wall = new THREE.Group();
    wall.position.x = -W * s;
    wall.rotation.y = (s * Math.PI) / 2;
    for (const end of [1, -1]) {
      const h = wallHoop(2);
      h.position.x = end * 12.5;
      wall.add(h);
      for (const u of [3.2, 4.6, 6, 7.4, 11.1, 12.5, 13.9]) {
        const p = wallPad(1.32, 2.05, blue);
        p.position.set(end * u, 1.2, 0.02);
        wall.add(p);
      }
    }
    const c = curtain();
    if (s < 0) {
      nearCurtain = c;
      c.userData.dynamic = true; // kept as its own piece, to be hidden: see cull
    }
    wall.add(c);
    group.add(wall);
  }
  // The rail the curtain runs along, from wall to wall.
  group.add(box(2 * W, 0.06, 0.06, std(0x9a9d9c), 0, EAVE - 0.1, 0));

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
  const rand = seededRandom(1226);
  for (let r = 0; r < 3; r++) {
    const x = -9.7 - r * 1.1;
    const y = 0.45 + r * 0.55;
    // In two halves: the curtain hangs in the aisle between them.
    for (const half of [1, -1]) {
      const long = 11 - AISLE;
      const mid = half * (AISLE + long / 2);
      group.add(box(1.1, 0.1, long, seat, x, y, mid));
      group.add(box(1.1, y, long, riser, x, y / 2 - 0.05, mid));
    }
    for (let i = 0; i < 8; i++) {
      if (rand() < 0.35) continue;
      let z = -9.8 + i * 2.8 + (rand() - 0.5) * 1.2;
      if (Math.abs(z) < AISLE + 0.35) z = Math.sign(z) * (AISLE + 0.35); // not over the aisle
      // Facing the court (+x), near the seat's edge so the legs hang free.
      const at = { x: x + 0.28, y, z, yaw: Math.PI / 2 };
      group.add(...spectator(assets, rand, at, ((r * 9 + i) * 0.618) % 1, { phones: true }));
    }
  }

  const crowd = crowdDriver();
  const janitor = buildJanitor(assets, rand, L, -DOOR);
  group.add(janitor.group);

  scene.add(group);
  return {
    group,
    update: (t, heading) => {
      crowd.update(t);
      janitor.update(t, heading);
    },
    cheer: crowd.cheer,
    rare: janitor,
    setScore: board.set,
    // The side view looks in from beyond the +x wall: the curtain there would hang in front of the
    // court, or show as specks along its edge.
    cull: (camera) => {
      if (nearCurtain) nearCurtain.visible = camera.position.x < W;
    },
  };
}
