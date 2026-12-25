import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { matte } from './venueKit';
import { COURT, HALF_LENGTH, HALF_WIDTH, netHeightAt } from '../sim/court';

export interface CourtColors {
  surface: number;
  kitchen: number;
  /** Run-off area painted around the court (outdoor courts); null for none. */
  apron: number | null;
}

/** A flat rectangle on the ground: `w` across, `d` long, centred on x, z. */
const flat = (w: number, d: number, x: number, z: number) =>
  new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, 0, z);

/** The shape in one colour, raised by `y`. */
function painted(g: THREE.BufferGeometry, color: number, y: number): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const n = g.attributes.position!.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g.translate(0, y, 0);
}

/** Court surface, kitchen tint, lines, net and posts. Built in code at regulation size. */
export function buildCourt(
  colors: CourtColors = { surface: 0x2f6fb0, kitchen: 0x3e86c9, apron: null },
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'court';

  // The run-off area, the playing surface and the kitchen (non-volley zone) across both sides, each
  // a hair above the last. All one piece: they're drawn every frame, everywhere.
  const paint = [
    ...(colors.apron === null
      ? []
      : [painted(flat(COURT.width + 6, COURT.length + 8, 0, 0), colors.apron, 0.001)]),
    painted(flat(COURT.width, COURT.length, 0, 0), colors.surface, 0.002),
    painted(flat(COURT.width, 2 * COURT.kitchenDepth, 0, 0), colors.kitchen, 0.003),
  ];
  const surface = new THREE.Mesh(
    mergeGeometries(paint),
    matte({ color: 0xffffff, vertexColors: true }),
  );
  surface.name = 'surface';
  surface.receiveShadow = true;
  group.add(surface);

  // Lines (drawn inside the court boundary; lines count as part of the area they bound)
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lw = COURT.lineWidth;
  const lines: THREE.BufferGeometry[] = [];
  const addLine = (...at: Parameters<typeof flat>) => lines.push(flat(...at));
  addLine(lw, COURT.length, -HALF_WIDTH + lw / 2, 0); // sidelines
  addLine(lw, COURT.length, HALF_WIDTH - lw / 2, 0);
  addLine(COURT.width, lw, 0, -HALF_LENGTH + lw / 2); // baselines
  addLine(COURT.width, lw, 0, HALF_LENGTH - lw / 2);
  for (const side of [1, -1]) {
    addLine(COURT.width, lw, 0, side * (COURT.kitchenDepth - lw / 2)); // kitchen lines
    const centerLen = HALF_LENGTH - COURT.kitchenDepth;
    addLine(lw, centerLen, 0, side * (COURT.kitchenDepth + centerLen / 2)); // centre lines
  }

  const marks = new THREE.Mesh(mergeGeometries(lines), lineMat);
  marks.name = 'lines';
  marks.position.y = 0.004;
  group.add(marks);

  // Net: a sagging mesh following netHeightAt(x)
  const postX = HALF_WIDTH + COURT.netPostOffset;
  const segments = 40;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const x = -postX + (2 * postX * i) / segments;
    positions.push(x, 0, 0, x, netHeightAt(x), 0);
    if (i < segments) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const netGeo = new THREE.BufferGeometry();
  netGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  netGeo.setIndex(indices);
  netGeo.computeVertexNormals();
  const net = new THREE.Mesh(
    netGeo,
    new THREE.MeshStandardMaterial({
      color: 0x111111,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      forceSinglePass: true, // or three re-prepares it twice every frame
    }),
  );
  net.name = 'net';
  group.add(net);

  // Net tape along the top
  const tapePts: THREE.Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const x = -postX + (2 * postX * i) / segments;
    tapePts.push(new THREE.Vector3(x, netHeightAt(x), 0));
  }
  const tape = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tapePts), 64, 0.02, 6, false),
    new THREE.MeshStandardMaterial({ color: 0xffffff }),
  );
  group.add(tape);

  // Posts
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x333333,
    metalness: 0.6,
    roughness: 0.4,
  });
  const height = COURT.netHeightPost + 0.05;
  const posts = new THREE.Mesh(
    mergeGeometries(
      [1, -1].map((side) =>
        new THREE.CylinderGeometry(0.03, 0.03, height, 12).translate(side * postX, height / 2, 0),
      ),
    ),
    postMat,
  );
  posts.castShadow = true;
  group.add(posts);

  return group;
}
