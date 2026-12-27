/**
 * Venues: everything around the court: sky, lights, ground, court colours, props, and the
 * sounds that go with it. Each is built in code in its own file, with Quaternius models (a seated
 * crowd, palms and plants at the beach) when they have loaded.
 *
 * Camera rule: nothing may stand between the cameras and the court. The broadcast
 * camera sits near (24, 6, 0); chase and overview cameras sit behind each baseline.
 * tests/unit/venues.test.ts checks this for every venue.
 */
import * as THREE from 'three';
import type { AmbienceKind, Surface } from '../audio/sfx';
import type { GameAssets } from './assets';
import { isCrowdMaterial, watchers } from './crowd';
import { buildGym } from './gym';
import { type IslandScene, isYuccaMaterial } from './island';
import type { Jets } from './jets';
import { buildJonesFarm } from './jonesFarm';
import { mergeStatic } from './mergeStatic';
import type { RareEvent } from './rareEvent';
import { sliceCuller } from './slices';
import { buildTropical } from './tropical';
import { type ScoreboardTeam, isSharedMaterial } from './venueKit';
import { buildWailupe } from './wailupe';

export type VenueId = 'gym' | 'tropical' | 'wailupe' | 'jones-farm';

/** What a location's builder makes. */
export interface VenueScene {
  group: THREE.Group;
  /**
   * Animate anything that moves (sea, sky, crowd). t = seconds; `heading` is the way the camera
   * looks (radians, 0 = -z), so rare sights happen where they can be seen.
   */
  update(t: number, heading?: number): void;
  /** The spectators cheer, if there are any. */
  cheer?(): void;
  /** The beach's sky, sea and whales. */
  island?: IslandScene;
  /** Planes that fly over now and then. */
  jets?: Jets;
  /** A sight that comes round every five to ten minutes (the beach has its whales). */
  rare?: RareEvent;
  /** Show the score on the venue's scoreboards. Cheap to call every frame. */
  setScore(teams: readonly ScoreboardTeam[]): void;
  /** Hide scenery the camera can't see, or shouldn't. Call before drawing. */
  cull?(camera: THREE.Camera): void;
}

export interface VenueHandle extends VenueScene {
  id: VenueId;
  name: string;
  /** The ball sound on this floor. */
  surface: Surface;
  ambience: AmbienceKind;
}

/** Stands in for a location until it's built. */
export const emptyVenue = (id: VenueId): VenueHandle => ({
  id,
  name: '',
  group: new THREE.Group(),
  surface: 'court',
  ambience: id === 'jones-farm' ? 'campus' : id,
  update: () => {},
  setScore: () => {},
});

export const VENUES: Readonly<
  Record<VenueId, (scene: THREE.Scene, assets: GameAssets | null) => VenueHandle>
> = {
  gym: (scene, assets) => ({
    id: 'gym',
    name: 'Hillside Gymnasium',
    surface: 'wood',
    ambience: 'gym',
    ...buildGym(scene, assets),
  }),
  tropical: (scene, assets) => ({
    id: 'tropical',
    name: 'Tropical resort',
    surface: 'court',
    ambience: 'tropical',
    ...buildTropical(scene, assets),
  }),
  wailupe: (scene, assets) => ({
    id: 'wailupe',
    name: 'Wailupe Valley',
    surface: 'court',
    ambience: 'wailupe',
    ...buildWailupe(scene, assets),
  }),
  'jones-farm': (scene, assets) => ({
    id: 'jones-farm',
    name: 'Intel Jones Farm',
    surface: 'court',
    ambience: 'campus',
    ...buildJonesFarm(scene, assets),
  }),
};

/** Swap the venue in a scene: removes the old one's objects and returns the new one. */
export function loadVenue(
  scene: THREE.Scene,
  id: VenueId,
  previous: VenueHandle | null,
  assets: GameAssets | null = null,
): VenueHandle {
  if (previous) {
    scene.remove(previous.group);
    previous.group.traverse((o) => {
      const light = o as THREE.DirectionalLight;
      if (light.isDirectionalLight) light.dispose(); // its shadow picture is a big one
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (o as THREE.SkinnedMesh).skeleton?.dispose(); // the janitor's joints
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        if (isSharedMaterial(mat)) continue; // shared, reused
        if (isCrowdMaterial(mat) || isYuccaMaterial(mat) || mat.userData.fromAssets) continue; // shared with loaded models
        (mat as THREE.MeshStandardMaterial).map?.dispose();
        mat.dispose();
      }
    });
  }
  watchers.clear();
  const v = VENUES[id](scene, assets);
  mergeStatic(v.group);
  const own = v.cull;
  const slices = sliceCuller(v.group);
  v.cull = (camera) => {
    own?.(camera);
    slices(camera);
  };
  return v;
}
