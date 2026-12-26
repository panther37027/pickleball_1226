/**
 * Still scenery, hundreds of props, put together into a handful of shapes: it's the number of
 * things to draw that keeps a slow computer busy, far more than their size.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CROWD_ATTRIBUTES, isCrowdMaterial } from './crowd';
import { lightAtCorners } from './farLight';
import { MATTE, SHADOW_REACH, matte } from './venueKit';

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
