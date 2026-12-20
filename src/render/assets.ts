/**
 * Loads the packed model files from public/assets (made by `npm run assets` from the Quaternius
 * downloads). Everything is optional: whatever fails to load, the game draws with its built-in
 * shapes instead, so a missing file never stops a match.
 */
import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export type BodyId = 'male' | 'female';
export type SkinTone = 'light' | 'dark';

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
        ...(['male_light', 'male_dark', 'female_light', 'female_dark'] as const).map((k) =>
          texture(`players/${k}.webp`).then((t) => t && out.skins.set(k, t)),
        ),
      ]).then(([male, maleLod, female, femaleLod, anims]) => {
        const m = male as GLTF | null;
        const ml = maleLod as GLTF | null;
        const f = female as GLTF | null;
        const fl = femaleLod as GLTF | null;
        const a = anims as GLTF | null;
        if (m && ml && f && fl && a && out.skins.size === 4) {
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
  return out;
}
