/**
 * Hills all round the court are cut into slices by their bearing from it, like a cake, so what's
 * behind the camera isn't drawn. three.js judges what's in view by a ball round each object, which
 * for a slice a mile long is nearly always yes: `sliceCuller` uses a wedge that fits. (For smaller
 * things, like trees, drawing more pieces costs more than it saves.)
 */
import * as THREE from 'three';

const SLICES = 8;
/** Which slice a point on the ground is in. */
const sliceOf = (x: number, z: number): number =>
  Math.min(SLICES - 1, Math.floor((Math.atan2(x, -z) / (2 * Math.PI) + 0.5) * SLICES));

/** Cut an indexed shape into slices, each with only the points it needs. The look is unchanged. */
export function cutIntoSlices(g: THREE.BufferGeometry): THREE.BufferGeometry[] {
  const pos = g.attributes.position!;
  const index = g.index!;
  const faces: number[][] = Array.from({ length: SLICES }, () => []);
  for (let t = 0; t < index.count; t += 3) {
    const [a, b, c] = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    const x = pos.getX(a) + pos.getX(b) + pos.getX(c);
    const z = pos.getZ(a) + pos.getZ(b) + pos.getZ(c);
    faces[sliceOf(x, z)]!.push(a, b, c);
  }
  return faces
    .filter((f) => f.length > 0)
    .map((f) => {
      const used = [...new Set(f)];
      const at = new Map(used.map((n, i) => [n, i]));
      const out = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(g.attributes)) {
        const data = new Float32Array(used.length * a.itemSize);
        used.forEach((n, i) => {
          for (let k = 0; k < a.itemSize; k++) data[i * a.itemSize + k] = a.getComponent(n, k);
        });
        out.setAttribute(name, new THREE.BufferAttribute(data, a.itemSize));
      }
      out.setIndex(f.map((n) => at.get(n)!));
      return out;
    });
}

/** The corners of a wedge that holds the whole shape, or null if it goes too far round for one. */
export function wedge(g: THREE.BufferGeometry): THREE.Vector3[] | null {
  const pos = g.attributes.position!;
  const box = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
  const middle = Math.atan2(box.min.x + box.max.x, -(box.min.z + box.max.z));
  let half = 0;
  let near = Infinity;
  let far = 0;
  for (let i = 0; i < pos.count; i++) {
    const [x, z] = [pos.getX(i), pos.getZ(i)];
    const r = Math.hypot(x, z);
    near = Math.min(near, r);
    far = Math.max(far, r);
    const off = Math.atan2(x, -z) - middle;
    half = Math.max(half, Math.abs(Math.atan2(Math.sin(off), Math.cos(off))));
  }
  if (half > 1.3) return null;
  far /= Math.cos(half); // the straight far edge clears the curve
  return [near, far].flatMap((r) =>
    [-half, half].flatMap((a) =>
      [box.min.y, box.max.y].map(
        (y) => new THREE.Vector3(Math.sin(middle + a) * r, y, -Math.cos(middle + a) * r),
      ),
    ),
  );
}

/** Mark a mesh (standing in world space) as a slice, for `sliceCuller` to show and hide. */
export function markSlice(m: THREE.Mesh): void {
  const corners = wedge(m.geometry);
  if (!corners) return;
  m.userData.wedge = corners;
  m.frustumCulled = false;
}

/** Every slice in a venue, and a way to show only those the camera can see. Call before drawing. */
export function sliceCuller(group: THREE.Object3D): (camera: THREE.Camera) => void {
  const slices: THREE.Mesh[] = [];
  group.traverse((o) => {
    if (o.userData.wedge) slices.push(o as THREE.Mesh);
  });
  const view = new THREE.Frustum();
  const matrix = new THREE.Matrix4();
  return (camera) => {
    view.setFromProjectionMatrix(
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    for (const m of slices)
      m.visible = !view.planes.some((p) =>
        (m.userData.wedge as THREE.Vector3[]).every((c) => p.distanceToPoint(c) < 0),
      );
  };
}
