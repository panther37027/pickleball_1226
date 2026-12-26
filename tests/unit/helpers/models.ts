import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { GameAssets } from '../../../src/render/assets';

/** Assets with nothing in them, to fill in as a test needs. */
export const noAssets = (): GameAssets => ({
  manifest: { players: false, hair: [], nature: false, paddle: [], paddleSoft: null },
  bodies: null,
  skins: new Map(),
  hair: new Map(),
  clips: new Map(),
  nature: new Map(),
});

/** The real character models and animations, from public/assets. */
export async function loadBodies(): Promise<GameAssets> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  // No image decoding in Node: every texture is blank.
  loader.register((parser) => {
    parser.loadTextureImage = () => Promise.resolve(new THREE.Texture());
    return { name: 'blank-textures' };
  });
  const read = (f: string): Promise<GLTF> => {
    const b = readFileSync(`public/assets/players/${f}.glb`);
    return loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
  };
  const [male, maleLod, female, femaleLod, anims, hair] = await Promise.all(
    ['male', 'male_lod', 'female', 'female_lod', 'anims', 'hair'].map(read),
  );
  return {
    ...noAssets(),
    bodies: {
      male: { full: male!, lod: maleLod! },
      female: { full: female!, lod: femaleLod! },
    },
    hair: new Map(hair!.scenes.map((s) => [s.name, s])),
    clips: new Map(anims!.animations.map((c) => [c.name, c])),
  };
}
