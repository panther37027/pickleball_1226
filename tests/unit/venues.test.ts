import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cameraTarget } from '../../src/render/cameraMath';
import type { GameAssets } from '../../src/render/assets';
import { VENUES, type VenueId, loadVenue } from '../../src/render/venues';
import { HALF_LENGTH, HALF_WIDTH } from '../../src/sim/court';
import { vec } from '../../src/sim/vec';

const IDS = Object.keys(VENUES) as VenueId[];

/** Meshes that could block a view: anything standing up off the ground (not floors, courts, sky or sea). */
function blockers(group: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    let a: THREE.Object3D | null = m;
    while (a) {
      if (a.name === 'court') return; // the net and posts are part of the court
      a = a.parent;
    }
    const box = new THREE.Box3().setFromObject(m);
    const size = box.getSize(new THREE.Vector3());
    if (box.max.y < 0.05) return; // flat on the ground
    if (size.x > 100 || size.z > 100) return; // sky dome, sea
    if (box.min.y < -0.5) return; // sea surface
    if (box.max.y - box.min.y < 0.02) return;
    out.push(m);
  });
  return out;
}

describe('venues', () => {
  it('VEN-01 every venue builds, with a name, a ball sound and an ambience', () => {
    for (const id of IDS) {
      const scene = new THREE.Scene();
      const v = loadVenue(scene, id, null);
      expect(v.id).toBe(id);
      expect(v.name.length).toBeGreaterThan(2);
      expect(['wood', 'court']).toContain(v.surface);
      expect(['gym', 'tropical']).toContain(v.ambience);
      expect(scene.children).toContain(v.group);
      v.update(1.5); // animation runs without errors
    }
  });

  it('VEN-05 the gym has a scoreboard under the windows at each end, and shows the score', () => {
    const v = loadVenue(new THREE.Scene(), 'gym', null);
    expect(v.name).toBe('Hillside Gymnasium');
    const boards: THREE.Vector3[] = [];
    v.group.updateMatrixWorld(true);
    v.group.traverse((o) => {
      if (o.name === 'scoreboard') boards.push(o.getWorldPosition(new THREE.Vector3()));
    });
    expect(boards.map((b) => Math.sign(b.z)).sort()).toEqual([-1, 1]);
    for (const b of boards) {
      expect(Math.abs(b.x)).toBeLessThan(0.01); // on the court's centre line
      expect(Math.abs(b.z)).toBeGreaterThan(HALF_LENGTH + 5);
    }
    const team = { name: 'Red', score: 10, serving: true, color: '#d7263d' };
    v.setScore?.([team, { ...team, name: 'Blue', serving: false }]);
    expect(v.setScore).toBeDefined();
  });

  it('VEN-02 switching venues removes the old one', () => {
    const scene = new THREE.Scene();
    const gym = loadVenue(scene, 'gym', null);
    const tropical = loadVenue(scene, 'tropical', gym);
    expect(scene.children).not.toContain(gym.group);
    expect(scene.children).toContain(tropical.group);
  });

  /** Stand-ins for the Quaternius beach props, with their real sizes (metres, before scaling). */
  function fakeNatureAssets(): GameAssets {
    const nature = new Map<string, THREE.Object3D>();
    const sizes: Record<string, [number, number]> = {
      PalmTree_1: [2.9, 4.45],
      PalmTree_2: [3.2, 2.87],
      PalmTree_3: [2.9, 3.9],
      PalmTree_4: [2.6, 3.47],
      Bush_1: [1.7, 1.2],
      Bush_2: [1.7, 1.2],
      Plant_1: [1.2, 0.5],
      Plant_2: [1.2, 0.5],
      Plant_3: [1.2, 0.5],
      Flowers: [0.6, 0.8],
      Grass: [0.4, 1],
      Rock_1: [0.5, 0.85],
      Rock_2: [0.8, 0.8],
      Rock_3: [0.8, 0.8],
      Rock_4: [0.8, 0.8],
    };
    for (const [name, [w, h]] of Object.entries(sizes)) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), new THREE.MeshStandardMaterial());
      m.geometry.translate(0, h / 2, 0);
      m.name = name;
      nature.set(name, m);
    }
    return {
      manifest: { players: false, hair: [], nature: true, paddle: [], paddleSoft: null },
      bodies: null,
      skins: new Map(),
      hair: new Map(),
      clips: new Map(),
      nature,
    };
  }

  it('VEN-03 nothing in any venue blocks a camera’s view of the court', () => {
    const targets = [
      vec(0, 0.5, 0),
      vec(HALF_WIDTH, 0.3, HALF_LENGTH),
      vec(-HALF_WIDTH, 0.3, HALF_LENGTH),
      vec(HALF_WIDTH, 0.3, -HALF_LENGTH),
      vec(-HALF_WIDTH, 0.3, -HALF_LENGTH),
      vec(0, 1.5, HALF_LENGTH - 1),
      vec(0, 1.5, -HALF_LENGTH + 1),
    ];
    const poses = [
      cameraTarget('broadcast', { focus: vec(0, 0, 6), ball: vec(0, 1, 0) }),
      cameraTarget('chase', { focus: vec(0, 0, HALF_LENGTH), ball: vec(0, 1, 0), side: 'near' }),
      cameraTarget('chase', {
        focus: vec(2, 0, HALF_LENGTH + 2),
        ball: vec(0, 1, 0),
        side: 'near',
      }),
      cameraTarget('chase', { focus: vec(0, 0, -HALF_LENGTH), ball: vec(0, 1, 0), side: 'far' }),
      cameraTarget('overview', { focus: vec(0, 0, 6), ball: vec(0, 1, 0) }),
      cameraTarget('overview', { focus: vec(0, 0, -6), ball: vec(0, 1, 0), side: 'far' }),
    ];
    // Built-in props, and the Quaternius props when they've loaded.
    for (const [id, assets] of IDS.flatMap(
      (i) =>
        [
          [i, null],
          [i, fakeNatureAssets()],
        ] as const,
    )) {
      const scene = new THREE.Scene();
      const v = loadVenue(scene, id, null, assets);
      const meshes = blockers(v.group);
      const ray = new THREE.Raycaster();
      for (const pose of poses) {
        const from = new THREE.Vector3(pose.pos.x, pose.pos.y, pose.pos.z);
        for (const t of targets) {
          const to = new THREE.Vector3(t.x, t.y, t.z);
          const dir = to.clone().sub(from);
          ray.set(from, dir.clone().normalize());
          ray.far = dir.length();
          const hits = ray.intersectObjects(meshes, false);
          expect(
            hits.map((h) => h.object.type),
            `${id}${assets ? ' (models)' : ''}: view from ${from.toArray().map((n) => n.toFixed(1))} to ${to.toArray()}`,
          ).toEqual([]);
        }
      }
    }
  });
});
