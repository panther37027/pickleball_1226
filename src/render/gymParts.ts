/**
 * Fittings of the Hillside gym, modelled on photos: the arched end window, green air ducts, silver
 * louvre, hoops on wall arms, sound panels and the tied-back curtain. Each stands against a wall
 * behind it (at z = 0, facing +z) with the floor at y = 0 unless it says otherwise.
 */
import * as THREE from 'three';
import { box, canvasTexture, matte, std } from './venueKit';

/** A shape from triangles listed corner by corner, seen only from their front. */
function sheet(corners: THREE.Vector3[], m: THREE.Material): THREE.Mesh {
  const g = new THREE.BufferGeometry().setFromPoints(corners);
  g.computeVertexNormals();
  return new THREE.Mesh(g, m);
}

const WINDOW = { width: 10, edge: 2.2, middle: 2.8, transom: 0.95, cols: 7 } as const;
/** How high the end window is at `x` from its middle: its top is one shallow arch. */
export const archTop = (x: number): number =>
  WINDOW.edge + (WINDOW.middle - WINDOW.edge) * (1 - ((2 * x) / WINDOW.width) ** 2);

/** The end window, its sill at y = 0: a short row of panes, and a tall one under the arch. */
export function archedWindow(glass: THREE.Material, bars: THREE.Material): THREE.Group {
  const { width, middle, transom, cols } = WINDOW;
  const o = new THREE.Group();
  o.name = 'arched-window';
  const steps = cols * 2;
  const at = (i: number) => (i / steps - 0.5) * width;
  const shape = new THREE.Shape([
    new THREE.Vector2(-width / 2, 0),
    new THREE.Vector2(width / 2, 0),
  ]);
  for (let i = steps; i >= 0; i--) shape.lineTo(at(i), archTop(at(i)));
  const pane = new THREE.ShapeGeometry(shape);
  // The view outside, once across the whole window.
  const { position, uv } = pane.attributes as Record<string, THREE.BufferAttribute>;
  for (let i = 0; i < position!.count; i++)
    uv!.setXY(i, position!.getX(i) / width + 0.5, position!.getY(i) / middle);
  const sheetOfGlass = new THREE.Mesh(pane, glass);
  sheetOfGlass.position.z = 0.03;
  o.add(sheetOfGlass);

  for (let c = 0; c <= cols; c++) {
    const x = (c / cols - 0.5) * width;
    const h = archTop(x);
    o.add(box(c % cols ? 0.14 : 0.22, h, 0.1, bars, x, h / 2, 0.05));
  }
  o.add(box(width + 0.22, 0.2, 0.1, bars, 0, 0, 0.05));
  o.add(box(width, 0.14, 0.1, bars, 0, transom, 0.05));
  for (let i = 0; i < steps; i++) {
    const [x0, x1] = [at(i), at(i + 1)];
    const [y0, y1] = [archTop(x0), archTop(x1)];
    const bar = box(Math.hypot(x1 - x0, y1 - y0) + 0.05, 0.2, 0.1, bars, 0, 0, 0.05);
    bar.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0.05);
    bar.rotation.z = Math.atan2(y1 - y0, x1 - x0);
    o.add(bar);
  }
  return o;
}

const DUCT = { radius: 0.6, out: 0.75 } as const;

/**
 * A fat green air duct, its drop at x = 0. `bend`: runs in from the left, its end cut on a slant,
 * and turns down to an open mouth. `into-wall`: comes straight down from the roof, then curves away
 * into the wall.
 */
export function duct(kind: 'bend' | 'into-wall'): THREE.Group {
  const green = std(0x1f6350, { flatShading: false, roughness: 0.5 });
  const { radius, out } = DUCT;
  const v = (x: number, y: number, z: number = out) => new THREE.Vector3(x, y, z);
  const path = new THREE.CurvePath<THREE.Vector3>();
  // A quarter circle, as near as a cubic curve gets.
  const K = 0.5523;
  const elbow = (a: THREE.Vector3, corner: THREE.Vector3, b: THREE.Vector3) =>
    path.add(
      new THREE.CubicBezierCurve3(a, a.clone().lerp(corner, K), b.clone().lerp(corner, K), b),
    );
  const START = -3;
  if (kind === 'bend') {
    path.add(new THREE.LineCurve3(v(START - radius, 6.6), v(-1.35, 6.6)));
    elbow(v(-1.35, 6.6), v(0, 6.6), v(0, 5.25));
    path.add(new THREE.LineCurve3(v(0, 5.25), v(0, 2.6)));
  } else {
    path.add(new THREE.LineCurve3(v(0, 9), v(0, 3.8)));
    elbow(v(0, 3.8), v(0, 3.05), v(0, 3.05, 0));
    path.add(new THREE.LineCurve3(v(0, 3.05, 0), v(0, 3.05, -0.1)));
  }
  const o = new THREE.Group();
  o.name = `duct-${kind}`;
  const tube = new THREE.TubeGeometry(path, 48, radius, 18);
  o.add(new THREE.Mesh(tube, green));
  const seam = (at: THREE.Vector3, along: THREE.Vector3) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.03, 6, 20), green);
    ring.position.copy(at);
    ring.lookAt(at.clone().add(along));
    o.add(ring);
  };
  if (kind === 'bend') {
    // The slanted end: the underside reaches further left than the top.
    const slant = (y: number) => START + (y - 6.6) * 0.9;
    const p = tube.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setX(i, Math.max(p.getX(i), slant(p.getY(i))));
    const rim = Array.from({ length: 18 }, (_, i) => {
      const a = (i / 18) * Math.PI * 2;
      const y = 6.6 + radius * Math.sin(a);
      return v(slant(y), y, out + radius * Math.cos(a));
    });
    const middle = v(START, 6.6);
    o.add(
      sheet(
        rim.flatMap((q, i) => [middle, rim[(i + 1) % 18]!, q]),
        green,
      ),
    );
    seam(v(-1.35, 6.6), v(1, 0, 0));
    const mouth = new THREE.Mesh(new THREE.CircleGeometry(radius - 0.05, 18), std(0x1d2224));
    mouth.position.copy(v(0, 2.59));
    mouth.rotation.x = Math.PI / 2;
    o.add(mouth);
    for (const y of [5.25, 3.9, 2.62]) seam(v(0, y), v(0, 1, 0));
  } else for (const y of [6.4, 5.1, 3.8]) seam(v(0, y), v(0, 1, 0));
  return o;
}

/**
 * Closed silver slats as a picture, each catching the light and shading the top of the next. The
 * lines between them are finer than a pixel from the court: as solid slats, every line came out a
 * different darkness, while a picture is blended evenly.
 */
export function slatPaint(): THREE.Material {
  const N = 9;
  const map = canvasTexture(32, 512, (ctx) => {
    const tall = 512 / N;
    for (let i = 0; i < N; i++) {
      const shade = ctx.createLinearGradient(0, i * tall, 0, (i + 1) * tall);
      shade.addColorStop(0, '#b4c0cb');
      shade.addColorStop(0.25, '#e2ebf5');
      shade.addColorStop(0.7, '#f6faff');
      shade.addColorStop(0.85, '#a3aeb9');
      shade.addColorStop(1, '#808b96');
      ctx.fillStyle = shade;
      ctx.fillRect(0, i * tall, 32, tall + 1);
    }
  });
  const paint = new THREE.MeshLambertMaterial({ color: 0xd3dce2, map });
  if (map) paint.color.setRGB(1.15, 1.25, 1.42); // bright, and cool enough to stay silver in warm light
  return paint;
}

/** The slats (see slatPaint) in a dark frame that stands out from the wall. Middle at y = 0. */
export function louvre(slats: THREE.Material): THREE.Group {
  const o = new THREE.Group();
  o.name = 'louvre';
  const frame = std(0x2a2723);
  o.add(box(1.5, 1.9, 0.08, frame, 0, 0, 0.04));
  for (const x of [-0.75, 0.75]) o.add(box(0.08, 1.98, 0.24, frame, x, 0, 0.12));
  for (const y of [-0.95, 0.95]) o.add(box(1.58, 0.08, 0.24, frame, 0, y, 0.12));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 1.82), slats);
  face.position.z = 0.18;
  o.add(face);
  return o;
}

/** Regulation: the ring's height, and from the backboard to its middle. */
const RING = { height: 3.05, out: 0.38, radius: 0.23 } as const;

/** A white fan-shaped backboard held `reach` metres out from the wall, with a ring and net. */
export function wallHoop(reach: number): THREE.Group {
  const o = new THREE.Group();
  o.name = 'hoop';
  const steel = std(0x1d2224);
  const fan = new THREE.Shape();
  fan.moveTo(-0.42, 0);
  fan.lineTo(0.42, 0);
  fan.bezierCurveTo(0.68, 0.12, 0.72, 0.4, 0.64, 0.62);
  fan.bezierCurveTo(0.5, 1.12, -0.5, 1.12, -0.64, 0.62);
  fan.bezierCurveTo(-0.72, 0.4, -0.68, 0.12, -0.42, 0);
  const board = new THREE.Mesh(
    new THREE.ExtrudeGeometry(fan, { depth: 0.04, bevelEnabled: false, curveSegments: 8 }),
    std(0xf2f2ee),
  );
  board.position.set(0, RING.height - 0.15, reach - 0.04);
  o.add(board);
  const z = reach + RING.out;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(RING.radius, 0.018, 6, 18), std(0xd9541e));
  ring.rotation.x = Math.PI / 2;
  ring.position.set(0, RING.height, z);
  o.add(ring, box(0.12, 0.05, RING.out - RING.radius, std(0xd9541e), 0, RING.height, reach + 0.08));
  // The net: strings crossing as they narrow.
  const N = 9;
  const white = std(0xf4f4f0);
  for (let i = 0; i < N; i++)
    for (const turn of [1, -1]) {
      const a = (i / N) * Math.PI * 2;
      const b = a + turn * 0.9;
      const top = new THREE.Vector3(Math.sin(a) * 0.225, 0, Math.cos(a) * 0.225);
      const foot = new THREE.Vector3(Math.sin(b) * 0.13, -0.42, Math.cos(b) * 0.13);
      const string = box(0.012, top.distanceTo(foot), 0.012, white, 0, 0, 0);
      string.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        top.clone().sub(foot).normalize(),
      );
      string.position.copy(top).add(foot).multiplyScalar(0.5);
      string.position.add(ring.position);
      o.add(string);
    }
  // Two pairs of arms from plates on the wall, with a brace across each side.
  const back = reach - 0.06; // just behind the board
  for (const x of [-0.32, 0.32]) {
    for (const y of [3.15, 3.6]) o.add(box(0.06, 0.06, back, steel, x, y, back / 2));
    o.add(box(0.14, 0.8, 0.05, steel, x, 3.38, 0.025));
    const brace = box(0.04, 0.04, Math.hypot(back, 0.45), steel, x, 3.375, back / 2);
    brace.rotation.x = Math.atan2(0.45, back);
    o.add(brace);
  }
  for (const y of [3.15, 3.6]) o.add(box(0.7, 0.06, 0.06, steel, 0, y, back - 0.02));
  return o;
}

/**
 * A padded sound panel, its middle at the origin, seen only from inside the room: a face with
 * edges sloping back to the wall.
 */
export function wallPad(w: number, h: number, m: THREE.Material): THREE.Mesh {
  const ring = (inset: number, z: number) =>
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([x, y]) => new THREE.Vector3(x! * (w / 2 - inset), y! * (h / 2 - inset), z));
  const [back, front] = [ring(0, 0), ring(0.1, 0.05)];
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => [
    ...[a, b, c],
    ...[a, c, d],
  ];
  const corners = quad(front[0]!, front[1]!, front[2]!, front[3]!);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    corners.push(...quad(back[i]!, back[j]!, front[j]!, front[i]!));
  }
  const pad = sheet(corners, m);
  pad.name = 'wall-pad';
  return pad;
}

/** The curtain's outline from the floor up: height, half width, and what it's made of. */
const CURTAIN: readonly [y: number, r: number, cloth: 'blue' | 'net'][] = [
  [0.03, 0.58, 'blue'],
  [0.9, 0.5, 'blue'],
  [2, 0.4, 'blue'], // tied
  [2.35, 0.48, 'blue'],
  [2.9, 0.52, 'net'],
  [4.2, 0.6, 'net'],
  [5.3, 0.68, 'blue'], // a band where it's gathered
  [5.45, 0.68, 'net'],
  [6.9, 0.5, 'net'],
];

/**
 * The divider curtain pulled back to the wall and tied: brown netting over a blue skirt, in folds,
 * in one piece with its colours on its points. Only the half that faces the room is there.
 */
export function curtain(): THREE.Mesh {
  const cloth = { blue: new THREE.Color(0x2a66d0), net: new THREE.Color(0xab9a76) };
  const N = 28;
  const HALF = 1.4; // radians either way from facing the room
  const at = (y: number, r: number, i: number) => {
    const a = (i / N) * 2 * HALF - HALF;
    const fold = r * (1 + 0.09 * Math.cos(a) * Math.cos(i * Math.PI * 0.5));
    return new THREE.Vector3(Math.sin(a) * fold, y, Math.cos(a) * fold);
  };
  const corners: THREE.Vector3[] = [];
  const colors: number[] = [];
  for (let k = 0; k + 1 < CURTAIN.length; k++) {
    const [y0, r0, what] = CURTAIN[k]!;
    const [y1, r1] = CURTAIN[k + 1]!;
    for (let i = 0; i < N; i++) {
      const [a, b, c, d] = [at(y0, r0, i), at(y0, r0, i + 1), at(y1, r1, i + 1), at(y1, r1, i)];
      corners.push(a, b, c, a, c, d);
      for (let n = 0; n < 6; n++) colors.push(...cloth[what].toArray());
    }
  }
  const o = sheet(corners, matte({ vertexColors: true }));
  o.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  o.name = 'curtain';
  return o;
}
