/**
 * Loads the packed model files from public/assets (made by `npm run assets` from the Quaternius
 * downloads). Everything is optional: whatever fails to load, the game draws with its built-in
 * shapes instead, so a missing file never stops a match.
 */
import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export type BodyId = 'male' | 'female';

export interface Manifest {
  players: boolean;
  hair: string[];
  nature: boolean;
  paddle: string[];
  paddleSoft: string | null;
  /** Set on the claude.ai preview, which serves each model as base64 inside a .glb.json file. */
  modelSuffix?: string;
}

export interface GameAssets {
  manifest: Manifest;
  /** Full-detail bodies for the players, lighter ones for the crowd. */
  bodies: Record<BodyId, { full: GLTF; lod: GLTF }> | null;
  skins: Map<string, THREE.Texture>;
  /** Hairstyles by name, each a scene with one mesh skinned to the head bone. */
  hair: Map<string, THREE.Object3D>;
  clips: Map<string, THREE.AnimationClip>;
  /** Beach props by name (PalmTree_1, Rock_2…), each a static mesh. */
  nature: Map<string, THREE.Object3D>;
}

export const assetBase = (): string =>
  `${(import.meta.env?.BASE_URL as string | undefined) ?? '/'}assets/`;

let promise: Promise<GameAssets | null> | null = null;
let loaded: GameAssets | null = null;

/** The assets if they have finished loading, else null. */
export function getAssets(): GameAssets | null {
  return loaded;
}

/** Start loading (once). Resolves to null if the manifest itself can't be read. */
export function loadAssets(base = assetBase()): Promise<GameAssets | null> {
  promise ??= doLoad(base).then((a) => (loaded = a));
  return promise;
}

async function doLoad(base: string): Promise<GameAssets | null> {
  let manifest: Manifest;
  try {
    const res = await fetch(`${base}manifest.json`);
    if (!res.ok) return null;
    manifest = (await res.json()) as Manifest;
  } catch {
    return null;
  }
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = async (file: string): Promise<GLTF | null> => {
    try {
      if (!manifest.modelSuffix) return await loader.loadAsync(`${base}${file}`);
      // Preview page: the model's bytes come wrapped in JSON as base64 (see build-preview.mjs).
      const res = await fetch(`${base}${file}${manifest.modelSuffix}`);
      const { glb } = (await res.json()) as { glb: string };
      const bin = Uint8Array.from(atob(glb), (c) => c.charCodeAt(0));
      return await loader.parseAsync(bin.buffer, base);
    } catch {
      return null;
    }
  };
  const texLoader = new THREE.TextureLoader();
  const texture = (file: string) =>
    texLoader
      .loadAsync(`${base}${file}`)
      .then((t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.flipY = false; // glTF UV convention
        return t;
      })
      .catch(() => null);

  const out: GameAssets = {
    manifest,
    bodies: null,
    skins: new Map(),
    hair: new Map(),
    clips: new Map(),
    nature: new Map(),
  };

  const jobs: Promise<unknown>[] = [];
  if (manifest.players) {
    jobs.push(
      Promise.all([
        gltf('players/male.glb'),
        gltf('players/male_lod.glb'),
        gltf('players/female.glb'),
        gltf('players/female_lod.glb'),
        gltf('players/anims.glb'),
        ...(['male', 'female'] as const).map((k) =>
          texture(`players/${k}_light.webp`).then((t) => t && out.skins.set(k, t)),
        ),
      ]).then(([male, maleLod, female, femaleLod, anims]) => {
        const m = male as GLTF | null;
        const ml = maleLod as GLTF | null;
        const f = female as GLTF | null;
        const fl = femaleLod as GLTF | null;
        const a = anims as GLTF | null;
        if (m && ml && f && fl && a && out.skins.size === 2) {
          out.bodies = { male: { full: m, lod: ml }, female: { full: f, lod: fl } };
          for (const c of a.animations) out.clips.set(c.name, c);
        }
      }),
    );
  }
  if (manifest.hair.length) {
    jobs.push(
      gltf('players/hair.glb').then((g) => {
        g?.scenes.forEach((s) => out.hair.set(s.name, s));
      }),
    );
  }
  if (manifest.nature) {
    jobs.push(
      gltf('nature/beach.glb').then((g) => {
        g?.scene.children.forEach((c) => out.nature.set(c.name, c));
      }),
    );
  }
  await Promise.all(jobs);
  const people = [out.bodies?.male, out.bodies?.female].flatMap((b) => (b ? [b.full, b.lod] : []));
  for (const root of [...people.map((g) => g.scene), ...out.hair.values()])
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) repairNormals((o as THREE.Mesh).geometry);
    });
  return out;
}

/**
 * Some points in the character files have no shading direction (a zero normal), which draws them
 * black: under the nose, on the eyebrows, over the eyes. Work those out from the triangles.
 */
export function repairNormals(g: THREE.BufferGeometry): void {
  const pos = g.attributes.position;
  const old = g.attributes.normal;
  if (!pos || !old) return;
  const empty = (i: number) => Math.hypot(old.getX(i), old.getY(i), old.getZ(i)) < 0.5;
  const bad: number[] = [];
  for (let i = 0; i < pos.count; i++) if (empty(i)) bad.push(i);
  if (!bad.length) return;
  const fresh = smoothNormals(pos, g.index);
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) out.set([old.getX(i), old.getY(i), old.getZ(i)], i * 3);
  for (const i of bad) out.set(fresh.subarray(i * 3, i * 3 + 3), i * 3);
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
}

type Points = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/** The first copy of each point: texture seams split points into several. */
export function firstCopies(pos: Points): Int32Array {
  const first = new Int32Array(pos.count);
  const seen = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i)},${pos.getY(i)},${pos.getZ(i)}`;
    first[i] = seen.get(key) ?? i;
    if (first[i] === i) seen.set(key, i);
  }
  return first;
}

/** Normals worked out from the triangles, the same for every copy of a point. */
export function smoothNormals(
  pos: Points,
  index: THREE.BufferAttribute | null,
  first = firstCopies(pos),
): Float32Array {
  const sum = new Float64Array(pos.count * 3);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const count = index ? index.count : pos.count;
  for (let t = 0; t < count; t += 3) {
    const tri = [0, 1, 2].map((k) => (index ? index.getX(t + k) : t + k));
    a.fromBufferAttribute(pos, tri[0]!);
    b.fromBufferAttribute(pos, tri[1]!).sub(a);
    c.fromBufferAttribute(pos, tri[2]!).sub(a);
    b.cross(c);
    for (const i of tri) {
      const j = first[i]! * 3;
      sum[j]! += b.x;
      sum[j + 1]! += b.y;
      sum[j + 2]! += b.z;
    }
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const j = first[i]! * 3;
    const l = Math.hypot(sum[j]!, sum[j + 1]!, sum[j + 2]!);
    if (l > 0) out.set([sum[j]! / l, sum[j + 1]! / l, sum[j + 2]! / l], i * 3);
    else out[i * 3 + 1] = 1;
  }
  return out;
}
