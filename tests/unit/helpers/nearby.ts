import * as THREE from 'three';

/**
 * Everything drawn at a location but the court itself, whose net and posts are meant to be there.
 * Not picked by size: still scenery is merged into a few big pieces, near and far together.
 */
export function solidParts(group: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  group.updateMatrixWorld(true);
  const visit = (o: THREE.Object3D) => {
    if (o.name === 'court' || !o.visible) return;
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
    o.children.forEach(visit);
  };
  visit(group);
  return out;
}

/**
 * The parts of some meshes that touch a box, as light meshes of their own. A location has hundreds
 * of thousands of triangles, and a ray is checked against each: leaving out the ones nowhere near
 * the rays gives the same answer in a fraction of the time.
 */
export function nearby(meshes: readonly THREE.Mesh[], box: THREE.Box3): THREE.Mesh[] {
  const tri = new THREE.Triangle();
  const bounds = new THREE.Box3();
  return meshes.flatMap((m) => {
    // Many copies in one, or many materials: as they are.
    if ((m as THREE.InstancedMesh).isInstancedMesh || Array.isArray(m.material)) return [m];
    if (!box.intersectsBox(bounds.setFromObject(m))) return [];
    const { position } = m.geometry.attributes;
    const { index } = m.geometry;
    const kept: number[] = [];
    const mirrored = m.matrixWorld.determinant() < 0;
    for (let i = 0; i < (index?.count ?? position!.count); i += 3) {
      const corners = [tri.a, tri.b, tri.c].map((v, k) =>
        v
          .fromBufferAttribute(position!, index ? index.getX(i + k) : i + k)
          .applyMatrix4(m.matrixWorld),
      );
      if (!box.intersectsBox(bounds.setFromPoints(corners))) continue;
      for (const v of mirrored ? corners.reverse() : corners) kept.push(v.x, v.y, v.z);
    }
    if (!kept.length) return [];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(kept, 3));
    const out = new THREE.Mesh(g, m.material);
    out.name = m.name;
    return [out];
  });
}
