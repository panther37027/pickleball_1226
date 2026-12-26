/** Hillside Gymnasium: a wooden sports hall modelled on photos, with a seated crowd. */
import * as THREE from 'three';
import type { GameAssets } from './assets';
import { buildCourt } from './court';
import { buildJanitor } from './janitor';
import { crowdDriver, spectator } from './spectators';
import {
  ORDER,
  box,
  canvasTexture,
  ground,
  scoreboard,
  scoreboardFace,
  seededRandom,
  std,
  sunLight,
} from './venueKit';
import type { VenueScene } from './venues';

/** Half width, half length, wall height and roof height of the gym (metres). */
const GYM = { W: 13, L: 17, EAVE: 7, RIDGE: 10.8 } as const;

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
  const blue = std(0x1f3f7a);
  const black = std(0x1d2224);
  const green = std(0x277a5b, { flatShading: false, roughness: 0.45 });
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
  const rand = seededRandom(1226);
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
    group,
    update: (t, heading) => {
      crowd.update(t);
      janitor.update(t, heading);
    },
    cheer: crowd.cheer,
    rare: janitor,
    setScore: board.set,
  };
}
