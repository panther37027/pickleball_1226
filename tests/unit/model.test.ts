import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { beforeAll, describe, expect, it } from 'vitest';
import type { GameAssets } from '../../src/render/assets';
import {
  type Figure,
  ModelCharacter,
  bakeFigure,
  buildFigure,
} from '../../src/render/modelCharacter';
import { loadVenue } from '../../src/render/venues';
import { vec } from '../../src/sim/vec';

/** The real character models and animations, loaded from public/assets. */
async function loadBodies(): Promise<GameAssets> {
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
  const [male, maleLod, female, femaleLod, anims] = await Promise.all(
    ['male', 'male_lod', 'female', 'female_lod', 'anims'].map(read),
  );
  return {
    manifest: { players: true, hair: [], nature: false, paddle: [], paddleSoft: null },
    bodies: {
      male: { full: male!, lod: maleLod! },
      female: { full: female!, lod: femaleLod! },
    },
    skins: new Map(),
    hair: new Map(),
    clips: new Map(anims!.animations.map((c) => [c.name, c])),
    nature: new Map(),
  };
}

const look = {
  body: 'male' as const,
  tone: 'light' as const,
  hair: null,
  hairColor: 0,
  shirt: 0xd7263d,
  shorts: 0x222222,
  shoes: 0xffffff,
};

describe('character models', () => {
  let assets: GameAssets;
  beforeAll(async () => {
    assets = await loadBodies();
  });

  /** Which way the chest points, in degrees from straight at the net (0), seen from above. */
  function chestYaw(fig: Figure): number {
    const l = fig.bones.get('upperarm_l')!.getWorldPosition(new THREE.Vector3());
    const r = fig.bones.get('upperarm_r')!.getWorldPosition(new THREE.Vector3());
    return (Math.atan2(r.z - l.z, r.x - l.x) * 180) / Math.PI;
  }

  it('CHR-09 the chest stays toward the net while the server steps side to side', () => {
    for (const serving of [true, false]) {
      const fig = buildFigure(assets, look)!;
      const c = new ModelCharacter(assets, fig);
      let x = 1.5;
      let t = 0;
      let worst = 0;
      for (let i = 0; i < 60 * 12; i++) {
        t += 1 / 60;
        // Step right for a second, stand, step left, stand.
        const leg = Math.floor(t) % 4;
        x += (leg === 0 ? 2.5 : leg === 2 ? -2.5 : 0) / 60;
        const hold = vec(x + 0.2, 1.08, 6.75);
        c.setServe(serving ? { hold, dropped: null } : null);
        c.update(vec(x, 0, 7.15), vec(x * 0.5, 0, 0), t, -Infinity, hold);
        worst = Math.max(worst, Math.abs(chestYaw(fig)));
      }
      expect(worst, serving ? 'serving' : 'receiving').toBeLessThan(30);
      c.dispose();
    }
  });

  it('END-04 the models sit or lie on the ground with their hands to their face, or dance', () => {
    for (const mood of ['sit', 'lie', 'dance'] as const)
      for (const still of [false, true]) {
        const fig = buildFigure(assets, look)!;
        const c = new ModelCharacter(assets, fig);
        for (let i = 0; i < 90; i++) {
          c.setFinale({ mood, settled: Math.min(1, i / 30), t: i / 30, still });
          c.update(vec(0, 0, 2.3), vec(), i / 30, -Infinity, vec(), still);
        }
        c.root.updateMatrixWorld(true);
        const at = (n: string) => fig.bones.get(n)!.getWorldPosition(new THREE.Vector3());
        const label = `${mood}${still ? ' (still)' : ''}`;
        const eyes = c.eyes();
        if (mood === 'dance') {
          expect(eyes.y, label).toBeGreaterThan(1.3);
          if (still) expect(at('hand_l').y, label).toBeGreaterThan(eyes.y);
        } else {
          expect(at('pelvis').y, label).toBeLessThan(0.25);
          expect(eyes.y, label).toBeLessThan(mood === 'lie' ? 0.45 : 0.95);
          for (const s of ['l', 'r']) {
            expect(at(`hand_${s}`).distanceTo(eyes), label).toBeLessThan(0.28);
            expect(at(`foot_${s}`).y, label).toBeGreaterThan(-0.02);
            expect(at(`foot_${s}`).y, label).toBeLessThan(0.25);
          }
        }
        // Back to normal when it's over.
        c.setFinale(null);
        for (let i = 0; i < 20; i++) c.update(vec(0, 0, 2.3), vec(), 3 + i / 30, -Infinity, vec());
        expect(c.eyes().y, label).toBeGreaterThan(1.3);
        c.dispose();
      }
  });

  it('VEN-08 spectators are baked with small hand and head movements, and arms that go up to cheer', () => {
    const parts = bakeFigure(
      assets,
      look,
      'Sitting_Talking_Loop',
      0.4,
      () => new THREE.Matrix4(),
      0.25,
    );
    // The body is the biggest part (the others are eyes and brows).
    const size = (m: THREE.Mesh) => m.geometry.attributes.position!.count;
    const g = parts.sort((a, b) => size(b) - size(a))[0]!.geometry;
    const pos = g.attributes.position!;
    const most = (name: string, from: number, to: number, axis?: 'y') => {
      const a = g.attributes[name]!;
      let max = 0;
      for (let i = 0; i < a.count; i++) {
        if (pos.getY(i) < from || pos.getY(i) > to) continue;
        max = Math.max(max, axis ? a.getY(i) : Math.hypot(a.getX(i), a.getY(i), a.getZ(i)));
      }
      return max;
    };
    const box = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
    const top = box.max.y;
    const sway = most('crowdSway', -9, 9);
    expect(sway).toBeGreaterThan(0.01); // the hands move
    expect(sway).toBeLessThan(0.4); // a little
    expect(most('crowdHead', top - 0.2, 9)).toBeGreaterThan(0.02); // the head turns
    expect(most('crowdHead', -9, top - 0.5)).toBeLessThan(0.01); // and nothing below the neck
    expect(most('crowdArms', -9, 9, 'y')).toBeGreaterThan(0.6); // hands well up
    expect(g.attributes.crowdSeed!.getX(0)).toBe(0.25);
  });

  it('VEN-10 a few people sit under the beach umbrellas, feet on the sand', () => {
    const v = loadVenue(new THREE.Scene(), 'tropical', null, assets);
    const seeds = new Set<number>();
    let lowest = Infinity;
    v.group.traverse((o) => {
      const g = (o as THREE.Mesh).geometry;
      const seed = g?.attributes.crowdSeed;
      if (!seed) return;
      for (let i = 0; i < seed.count; i++) seeds.add(seed.getX(i));
      g.computeBoundingBox();
      lowest = Math.min(lowest, g.boundingBox!.min.y);
    });
    expect(seeds.size).toBe(7);
    expect(Math.abs(lowest)).toBeLessThan(0.12);
  });
});
