/**
 * Building blocks shared by the venues: materials, boxes, lights, canvas pictures, scoreboards,
 * and the painted lines, hoops and fences of an outdoor basketball court.
 */
import * as THREE from 'three';
import { curve, paintLines, straight } from './lines';

export interface ScoreboardTeam {
  name: string;
  score: number;
  serving: boolean;
  /** CSS colour. */
  color: string;
}

/**
 * The same run of random numbers (0..1) on every visit, so scenery and crowds always look the same.
 * `seed` is a whole number above 0.
 */
export function seededRandom(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

const canDraw = () =>
  typeof document !== 'undefined' && typeof document.createElement === 'function';

export type SceneryMaterial = THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;

/** Rougher than this looks the same without highlights, which are most of the cost of a pixel. */
export const MATTE = 0.75;

/** Materials are shared by colour and settings, which keeps the number of draw state changes down. */
const materialCache = new Map<string, SceneryMaterial>();
export function std(
  color: number,
  extra: Partial<THREE.MeshStandardMaterialParameters> = {},
): SceneryMaterial {
  const key = `${color}|${JSON.stringify(extra)}`;
  let m = materialCache.get(key);
  if (!m) {
    const { roughness = 0.8, ...rest } = extra;
    m =
      roughness >= MATTE && !rest.metalness
        ? matte({ color, flatShading: true, ...rest })
        : new THREE.MeshStandardMaterial({ color, roughness, flatShading: true, ...rest });
    materialCache.set(key, m);
  }
  return m;
}

/** A dull surface that takes shadows: grass, sand, painted courts, wood, rock. */
export function matte(p: THREE.MeshLambertMaterialParameters): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial(p);
  m.userData.shadowed = true; // see mergeStatic
  return m;
}

/** How far from the middle of the court shadows reach (the suns' shadow boxes), metres. */
export const SHADOW_REACH = 16;
/** Draw late: big flat things that other things stand on, then the sky, so hidden parts are skipped. */
export const ORDER = { ground: 40, land: 50, sky: 100 } as const;

/**
 * A flat stretch of ground, in two pieces: a square round the court that takes shadows, and the rest,
 * which is out of their reach and cheaper. `outline` is seen from above; `tile` metres per repeat.
 */
export function wideGround(
  outline: THREE.Shape,
  material: THREE.Material,
  y: number,
  tile: number,
): THREE.Mesh[] {
  const r = SHADOW_REACH + 1;
  const inner = new THREE.PlaneGeometry(2 * r, 2 * r);
  const shape = outline.clone();
  shape.holes.push(
    new THREE.Path([
      new THREE.Vector2(-r, -r),
      new THREE.Vector2(-r, r),
      new THREE.Vector2(r, r),
      new THREE.Vector2(r, -r),
    ]),
  );
  const outer = new THREE.ShapeGeometry(shape, 24);
  return [inner, outer].map((g, i) => {
    const { position, uv } = g.attributes as Record<string, THREE.BufferAttribute>;
    for (let k = 0; k < position!.count; k++)
      uv!.setXY(k, position!.getX(k) / tile, position!.getY(k) / tile);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, material);
    m.position.y = y;
    m.receiveShadow = i === 0;
    m.userData.unshadowed = i === 1;
    m.renderOrder = ORDER.ground;
    return m;
  });
}

/** True for materials from `std`: shared by every venue, so kept when one is unloaded. */
export const isSharedMaterial = (m: THREE.Material): boolean =>
  [...materialCache.values()].includes(m as SceneryMaterial);

export function box(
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

export function ground(size: number, material: THREE.Material): THREE.Mesh {
  const g = new THREE.Mesh(new THREE.PlaneGeometry(size, size), material);
  g.rotation.x = -Math.PI / 2;
  g.receiveShadow = true;
  return g;
}

/**
 * The sun, or a gym's lights: from `pos` toward the middle of the court, with shadows `reach` metres
 * around it. `shade` is how dark they are: 1 = all the way.
 */
export function sunLight(
  color: number,
  intensity: number,
  pos: THREE.Vector3Tuple,
  { reach = 14, shade = 1 } = {},
): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(color, intensity);
  sun.position.set(...pos);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.intensity = shade;
  Object.assign(sun.shadow.camera, {
    left: -reach,
    right: reach,
    top: reach,
    bottom: -reach,
    near: 1,
    far: 120,
  });
  return sun;
}

/** A canvas texture, or null where there's no DOM (unit tests). */
export function canvasTexture(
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

/** How a scoreboard is made: a lit panel, carved driftwood, or a painted park sign. */
export type BoardStyle = 'panel' | 'driftwood' | 'park';
const BOARD_LOOKS: Readonly<
  Record<
    BoardStyle,
    { base: string; trim: string; title: string; font: string; plate: string; digits: string }
  >
> = {
  panel: {
    base: '#10241d',
    trim: '#e9e6dc',
    title: '#fff6dc',
    font: 'system-ui, sans-serif',
    plate: '#090d0b',
    digits: '#ffc83d',
  },
  driftwood: {
    base: '#a47c50',
    trim: '#5b3d22',
    title: '#fff3d2',
    font: 'Georgia, "Times New Roman", serif',
    plate: '#4b311b',
    digits: '#fff3d2',
  },
  park: {
    base: '#1f5a43',
    trim: '#f1e7c9',
    title: '#f7efd6',
    font: 'Georgia, "Times New Roman", serif',
    plate: '#f7f2e2',
    digits: '#20302a',
  },
};

/** Boards side by side with grain and knots, for the wooden scoreboards. */
function planks(c: CanvasRenderingContext2D, w: number, h: number, strength: number): void {
  const rand = seededRandom(7);
  const N = 5;
  for (let i = 0; i < N; i++) {
    const y = (i * h) / N;
    c.fillStyle = `rgba(${rand() < 0.5 ? '0,0,0' : '255,235,200'}, ${strength * (0.3 + rand() * 0.7)})`;
    c.fillRect(0, y, w, h / N);
    for (let k = 0; k < 16; k++) {
      c.strokeStyle = `rgba(30, 15, 5, ${strength * (0.5 + rand())})`;
      c.lineWidth = 1 + rand() * 2;
      const at = y + rand() * (h / N);
      c.beginPath();
      c.moveTo(0, at);
      c.bezierCurveTo(w * 0.3, at + rand() * 14 - 7, w * 0.6, at + rand() * 14 - 7, w, at);
      c.stroke();
    }
    c.fillStyle = 'rgba(20, 10, 4, 0.5)';
    c.fillRect(0, y - 2, w, 4);
  }
}

/** A venue's scoreboard: one picture, shown at both ends, redrawn when the score changes. */
export function scoreboard(
  title: string,
  style: BoardStyle = 'panel',
): {
  material: THREE.MeshBasicMaterial;
  set: (teams: readonly ScoreboardTeam[]) => void;
} {
  let ctx: CanvasRenderingContext2D | null = null;
  const tex = canvasTexture(1472, 400, (c) => (ctx = c));
  const look = BOARD_LOOKS[style];
  const material = new THREE.MeshBasicMaterial({ color: tex ? 0xffffff : look.base, map: tex });
  let shown = '';
  const set = (teams: readonly ScoreboardTeam[]) => {
    const key = JSON.stringify(teams);
    if (!ctx || !tex || key === shown) return;
    shown = key;
    const c = ctx;
    c.fillStyle = look.base;
    c.fillRect(0, 0, 1472, 400);
    if (style !== 'panel') planks(c, 1472, 400, style === 'driftwood' ? 0.16 : 0.07);
    c.strokeStyle = look.trim;
    c.lineWidth = style === 'panel' ? 8 : 14;
    c.strokeRect(10, 10, 1452, 380);
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    c.font = `bold 126px ${look.font}`;
    if (style === 'driftwood') {
      c.fillStyle = 'rgba(40, 22, 8, 0.75)'; // carved: a dark edge under the letters
      c.fillText(title, 740, 104, 1400);
    }
    c.fillStyle = look.title;
    c.fillText(title, 736, 98, 1400);
    teams.slice(0, 2).forEach((t, i) => {
      const x = i ? 1090 : 382;
      c.fillStyle = t.color;
      c.fillRect(x - 330, 180, 660, 190);
      c.fillStyle = '#ffffff';
      c.font = `bold 96px ${look.font}`;
      c.fillText(t.name.toUpperCase(), x - 130, 280, 330);
      c.fillStyle = look.plate;
      c.fillRect(x + 80, 192, 236, 166);
      c.fillStyle = look.digits;
      c.font =
        style === 'panel'
          ? 'bold 160px ui-monospace, Consolas, monospace'
          : 'bold 150px "Arial Black", system-ui, sans-serif'; // Georgia's numerals bob up and down
      c.fillText(String(t.score), x + 198, 283, 220);
      if (t.serving) {
        c.beginPath();
        c.arc(x - 296, 214, 16, 0, Math.PI * 2);
        c.fillStyle = '#ffe14d';
        c.fill();
      }
    });
    tex.needsUpdate = true;
  };
  set([]);
  return { material, set };
}

/** The picture side of a scoreboard, facing +z. Kept out of the merged scenery: it changes. */
export function scoreboardFace(material: THREE.Material, w: number, h: number): THREE.Mesh {
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  face.name = 'scoreboard';
  face.userData.dynamic = true;
  return face;
}

/** A built-in palm, for when the models haven't loaded. */
export function palm(
  x: number,
  z: number,
  height: number,
  lean: number,
  angle: number,
): THREE.Group {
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

/** Every mesh in a group stops (or starts) casting shadows. */
export function castShadows(o: THREE.Object3D, on: boolean): void {
  o.traverse((m) => {
    if ((m as THREE.Mesh).isMesh) m.castShadow = on;
  });
}

/** Painted basketball lines on a slab `2 * hw` by `2 * hl` metres, just above the ground. */
export function basketballLines(hw: number, hl: number, color: number, y: number): THREE.Mesh {
  const W = 0.06;
  const lines: THREE.BufferGeometry[] = [];
  const line = (...at: Parameters<typeof straight>) => lines.push(straight(...at));
  const arc = (r: number, x: number, z: number, from: number, sweep: number) =>
    lines.push(curve(W, r, x, z, from, sweep));
  for (const s of [-1, 1]) {
    line(W, 2 * hl, s * hw, 0);
    line(2 * hw, W, 0, s * hl);
    // The key, its free-throw circle, and the three-point line.
    line(W, 5.8, -1.83, s * (hl - 2.9));
    line(W, 5.8, 1.83, s * (hl - 2.9));
    line(3.66, W, 0, s * (hl - 5.8));
    arc(1.83, 0, s * (hl - 5.8), s > 0 ? 0 : Math.PI, Math.PI);
    arc(6.02, 0, s * (hl - 1.6), s > 0 ? 0 : Math.PI, Math.PI);
    line(W, 1.6, -6, s * (hl - 0.8));
    line(W, 1.6, 6, s * (hl - 0.8));
  }
  line(2 * hw, W, 0, 0);
  arc(1.83, 0, 0, 0, Math.PI * 2);
  const mesh = paintLines(lines, matte({ color }), y);
  mesh.receiveShadow = true;
  return mesh;
}

/** An outdoor hoop on a bent pole at (x, z), its board toward `yaw` (0 = +z). */
export function hoop(
  x: number,
  z: number,
  yaw: number,
  style: 'square' | 'fan',
  color = 0xf2f2ee,
): THREE.Group {
  const g = new THREE.Group();
  const steel = std(0x8d9296, { roughness: 0.5 });
  g.add(box(0.14, 3.3, 0.14, steel, 0, 1.65, -1.1));
  // The arm stops just behind the board: any longer and its end shows through the front.
  const arm = box(0.12, 0.12, 1.08, steel, 0, 3.4, -0.6);
  arm.rotation.x = -0.15;
  g.add(arm);
  if (style === 'square') {
    g.add(box(1.8, 1.05, 0.05, std(color), 0, 3.45, 0));
    g.add(box(0.6, 0.45, 0.06, std(0x2d6fb0), 0, 3.3, 0.005));
    g.add(box(0.52, 0.37, 0.07, std(color), 0, 3.3, 0.005));
  } else {
    const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.05, 20), std(color));
    fan.rotation.x = Math.PI / 2;
    fan.scale.set(1.1, 1, 0.8);
    fan.position.y = 3.4;
    g.add(fan);
  }
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.02, 6, 18), std(0xd9541e));
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, 3.05, 0.32);
  g.add(rim);
  g.position.set(x, 0, z);
  g.rotation.y = yaw;
  castShadows(g, true);
  return g;
}

let linkMaterial: SceneryMaterial | null = null;
/** Chain-link: a see-through diamond weave (plain and faint where there's no canvas). */
function chainLink(): SceneryMaterial {
  if (linkMaterial) return linkMaterial;
  const map = canvasTexture(64, 64, (c) => {
    c.clearRect(0, 0, 64, 64);
    c.strokeStyle = 'rgba(190,196,198,1)';
    c.lineWidth = 5;
    for (const [a, b] of [
      [0, 64],
      [64, 0],
    ] as const) {
      c.beginPath();
      c.moveTo(0, a);
      c.lineTo(64, b);
      c.stroke();
    }
  });
  if (map) map.wrapS = map.wrapT = THREE.RepeatWrapping;
  linkMaterial = std(map ? 0xffffff : 0xb9bfc1, {
    side: THREE.DoubleSide,
    transparent: true,
    opacity: map ? 0.55 : 0.15,
    depthWrite: false,
    flatShading: false,
    forceSinglePass: true, // or three re-prepares it twice every frame
  });
  linkMaterial.map = map;
  return linkMaterial;
}

/** A chain-link fence along the ground from one point to another. */
export function fence(
  [x0, z0]: readonly [number, number],
  [x1, z1]: readonly [number, number],
  height = 3,
): THREE.Group {
  const g = new THREE.Group();
  const post = std(0x8a9094, { roughness: 0.5 });
  const length = Math.hypot(x1 - x0, z1 - z0);
  const bays = Math.max(1, Math.round(length / 3));
  for (let i = 0; i <= bays; i++)
    g.add(box(0.07, height, 0.07, post, (i / bays) * length, height / 2, 0));
  for (const y of [height - 0.03, 0.08]) g.add(box(length, 0.05, 0.05, post, length / 2, y, 0));
  const plane = new THREE.PlaneGeometry(length, height);
  const uv = plane.attributes.uv!;
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, (uv.getX(i) * length) / 0.22, (uv.getY(i) * height) / 0.22);
  const mesh = new THREE.Mesh(plane, chainLink());
  mesh.position.set(length / 2, height / 2, 0);
  g.add(mesh);
  castShadows(g, false);
  g.position.set(x0, 0, z0);
  g.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
  return g;
}
