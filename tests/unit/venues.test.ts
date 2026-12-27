import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { ORBIT_TIME, cameraTarget, orbitPose, switchCamera } from '../../src/render/cameraMath';
import { flightPath } from '../../src/render/helicopter';
import { janitorPath } from '../../src/render/janitor';
import { JET_TIME } from '../../src/render/jets';
import { terrainHeights } from '../../src/render/wailupe';
import { WAILUPE_TERRAIN } from '../../src/render/wailupeTerrain';
import type { GameAssets } from '../../src/render/assets';
import { VENUES, type VenueId, loadVenue } from '../../src/render/venues';
import { DOOR } from '../../src/render/gym';
import { hoop } from '../../src/render/venueKit';
import { archTop, archedWindow, duct, louvre, wallHoop } from '../../src/render/gymParts';
import { DAY_LENGTH, buildIsland, dayState } from '../../src/render/island';
import { crowdMotion, watchers } from '../../src/render/crowd';
import { watched } from '../../src/render/spectators';
import { MOST_WATCHERS } from '../../src/render/watchers';
import { HALF_LENGTH, HALF_WIDTH } from '../../src/sim/court';
import { vec } from '../../src/sim/vec';
import { loadBodies, noAssets } from './helpers/models';
import { nearby, solidParts } from './helpers/nearby';

const IDS = Object.keys(VENUES) as VenueId[];

describe('venues', () => {
  let assetsWithPeople: GameAssets;
  beforeAll(async () => {
    assetsWithPeople = await loadBodies();
  });

  it('VEN-01 every venue builds, with a name, a ball sound and an ambience', () => {
    for (const id of IDS) {
      const scene = new THREE.Scene();
      const v = loadVenue(scene, id, null);
      expect(v.id).toBe(id);
      expect(v.name.length).toBeGreaterThan(2);
      expect(['wood', 'court']).toContain(v.surface);
      expect(['gym', 'tropical', 'wailupe', 'campus']).toContain(v.ambience);
      expect(scene.children).toContain(v.group);
      v.update(1.5); // animation runs without errors
    }
  });

  it.each([
    ['gym', 'Hillside Gymnasium'],
    ['tropical', 'Tropical resort'],
    ['wailupe', 'Wailupe Valley'],
    ['jones-farm', 'Intel Jones Farm'],
  ] as const)('VEN-05 %s has a scoreboard at each end, and shows the score', (id, name) => {
    const v = loadVenue(new THREE.Scene(), id, null);
    expect(v.name).toBe(name);
    const boards: THREE.Vector3[] = [];
    v.group.updateMatrixWorld(true);
    v.group.traverse((o) => {
      if (o.name === 'scoreboard') boards.push(o.getWorldPosition(new THREE.Vector3()));
    });
    expect(boards.map((b) => Math.sign(b.z)).sort()).toEqual([-1, 1]);
    for (const b of boards) {
      // On the court's centre line; at Wailupe the hoop is in the way there, so it's to the right.
      if (id === 'wailupe') expect(b.x * -Math.sign(b.z)).toBeCloseTo(6, 1);
      else expect(Math.abs(b.x)).toBeLessThan(0.01);
      expect(Math.abs(b.z)).toBeGreaterThan(HALF_LENGTH + 5);
    }
    const team = { name: 'Red', score: 10, serving: true, color: '#d7263d' };
    v.setScore([team, { ...team, name: 'Blue', serving: false }]);
  });

  it('VEN-06 the beach sun rises from the sea, crosses the sky, sets and comes round again, smoothly', () => {
    const N = 960;
    let ups = 0;
    let downs = 0;
    let prev = dayState(0);
    for (let i = 1; i <= N; i++) {
      const s = dayState(i / N);
      expect(s.sun.length()).toBeCloseTo(1, 6);
      expect(s.sun.z).toBeLessThan(0); // beyond the far baseline, where the cameras look
      expect(s.sun.distanceTo(prev.sun)).toBeLessThan(0.02); // no jumps, midnight included
      for (const k of [s.day, s.dusk]) expect(k >= 0 && k <= 1).toBe(true);
      if (prev.elevation < 0 && s.elevation >= 0) {
        ups++;
        expect(s.sun.x).toBeLessThan(0); // up on the left
      }
      if (prev.elevation >= 0 && s.elevation < 0) {
        downs++;
        expect(s.sun.x).toBeGreaterThan(0); // down on the right
      }
      prev = s;
    }
    expect([ups, downs]).toEqual([1, 1]);
  });

  it('VEN-07 the beach has sea, drifting clouds, yuccas (no blob bushes) and rare whales of both kinds', () => {
    const scene = new THREE.Scene();
    const v = loadVenue(scene, 'tropical', null, fakeNatureAssets());
    const names: string[] = [];
    v.group.traverse((o) => names.push(o.name));
    for (const n of ['sky', 'sea', 'clouds', 'whales']) expect(names).toContain(n);
    expect(names.filter((n) => n === 'yucca').length).toBeGreaterThan(10);
    expect(names.some((n) => n.startsWith('Bush'))).toBe(false);

    // People under umbrellas, and faint shadows.
    expect(names.filter((n) => n === 'umbrella').length).toBe(4);
    let light: THREE.DirectionalLight | null = null;
    v.group.traverse((o) => {
      if ((o as THREE.DirectionalLight).isDirectionalLight) light = o as THREE.DirectionalLight;
    });
    expect(light!.shadow.intensity).toBeLessThan(0.6);

    const island = buildIsland(new THREE.Scene());
    const before = island.state();
    // Coming back from a pause, the sky carries on from where it was.
    island.update(5);
    island.update(5000);
    expect(island.state().phase).toBeCloseTo(before.phase, 2);
    let whales = 0;
    const kinds = new Set<string>();
    let t = 5000;
    let last: string | null = null;
    for (let i = 0; i < 10 * 3600; i++) {
      island.update((t += 0.1));
      const w = island.state().whale;
      if (w && !last) {
        whales++;
        kinds.add(w);
      }
      last = w;
    }
    // An hour: a whale every three to seven minutes.
    expect(whales).toBeGreaterThanOrEqual(8);
    expect(whales).toBeLessThanOrEqual(19);
    expect([...kinds].sort()).toEqual(['breach', 'fluke']);
    expect(island.state().clouds).toBeGreaterThan(1);
    expect(DAY_LENGTH).toBeGreaterThanOrEqual(180); // slowly
  });

  it.each(['gym', 'tropical', 'wailupe', 'jones-farm'] as const)(
    'VEN-09 the %s spectators cheer when asked, then settle',
    (id) => {
      const v = loadVenue(new THREE.Scene(), id, null);
      const cheer = crowdMotion.crowdCheer;
      let t = 0;
      const run = (s: number) => {
        for (let i = 0; i < s * 60; i++) v.update((t += 1 / 60));
      };
      run(1);
      expect(cheer.value).toBe(0);
      v.cheer!();
      run(1);
      expect(cheer.value).toBe(1);
      run(5);
      expect(cheer.value).toBe(0);
    },
  );

  it('VEN-11 Wailupe has its real ridges: high ground on both sides, a gap up the valley, the sea behind', () => {
    const { azimuths, radii } = WAILUPE_TERRAIN;
    const h = terrainHeights();
    expect(h.length).toBe(azimuths * radii.length);
    const scene = new THREE.Scene();
    loadVenue(scene, 'wailupe', null);
    scene.updateMatrixWorld(true);
    // The land is in slices, so the part behind the camera isn't drawn.
    const slices = scene.getObjectByName('valley')!.children as THREE.Mesh[];
    expect(slices.length).toBeGreaterThan(4);
    const pos = mergeGeometries(slices.map((m) => m.geometry)).attributes.position!;
    /** The skyline's height in degrees, looking `deg` right of straight up the valley. */
    const skyline = (deg: number) => {
      let best = -90;
      for (let i = 0; i < pos.count; i++) {
        const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        const a = (Math.atan2(x, -z) * 180) / Math.PI;
        if (Math.abs(((a - deg + 540) % 360) - 180) > 2) continue;
        best = Math.max(best, (Math.atan2(y - 2, Math.hypot(x, z)) * 180) / Math.PI);
      }
      return best;
    };
    const ahead = skyline(0);
    expect(skyline(-80)).toBeGreaterThan(ahead + 6);
    expect(skyline(80)).toBeGreaterThan(ahead + 6);
    expect(skyline(-170)).toBeLessThan(3); // down to the water
    expect(Math.min(...h)).toBeLessThan(-40);
    // Flat where the lawn is.
    for (let i = 0; i < pos.count; i++)
      if (Math.hypot(pos.getX(i), pos.getZ(i)) < 55)
        expect(Math.abs(pos.getY(i))).toBeLessThan(0.6);
  });

  it('VEN-22 only scenery out of reach of shadows is lit at its corners, and a location left behind gives back its shadow picture', () => {
    const scene = new THREE.Scene();
    let previous: ReturnType<typeof loadVenue> | null = null;
    for (const id of IDS) {
      let returned = 0;
      const lights = previous ? 1 : 0;
      previous?.group.traverse((o) => {
        const { isDirectionalLight, shadow } = o as THREE.DirectionalLight;
        if (!isDirectionalLight) return;
        shadow.map = new THREE.WebGLRenderTarget(4, 4);
        shadow.map.addEventListener('dispose', () => returned++);
      });
      previous = loadVenue(scene, id, previous, fakeNatureAssets());
      expect(returned, id).toBeGreaterThanOrEqual(lights);
      let far = 0;
      previous.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || Array.isArray(m.material)) return;
        if (m.material.customProgramCacheKey() !== 'light-at-corners') return;
        far++;
        expect(m.receiveShadow || m.castShadow, id).toBe(false);
        expect(m.geometry.attributes.color, id).toBeDefined();
      });
      expect(far, id).toBeGreaterThan(0);
    }
  });

  it('VEN-21 Wailupe leaves out only the hills behind the camera', () => {
    const scene = new THREE.Scene();
    const v = loadVenue(scene, 'wailupe', null);
    scene.updateMatrixWorld(true);
    const slices = scene.getObjectByName('valley')!.children as THREE.Mesh[];
    const triangles = (m: THREE.Mesh) => m.geometry.index!.count / 3;
    const p = new THREE.Vector3();
    const poses = [
      cameraTarget('chase', { focus: vec(1, 0, 6), ball: vec() }),
      cameraTarget('broadcast', { focus: vec(), ball: vec() }),
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => orbitPose((ORBIT_TIME * i) / 8)),
      ...[0.2, 0.4, 0.6, 0.8].map((k) => switchCamera(k)),
    ];
    for (const { pos, look, fov } of poses) {
      const camera = new THREE.PerspectiveCamera(fov, 16 / 9, 0.1, 9000);
      camera.position.set(pos.x, pos.y, pos.z);
      camera.lookAt(look.x, look.y, look.z);
      camera.updateMatrixWorld();
      v.cull!(camera);
      const shown = slices.filter((m) => m.visible).reduce((n, m) => n + triangles(m), 0);
      expect(shown).toBeLessThan(slices.reduce((n, m) => n + triangles(m), 0) * 0.75);
      // No hidden slice has a point on screen.
      let onScreen = 0;
      for (const m of slices.filter((s) => !s.visible)) {
        const at = m.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < at.count; i++) {
          p.fromBufferAttribute(at, i).project(camera);
          if (Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1) onScreen++;
        }
      }
      expect(onScreen).toBe(0);
    }
  });

  it.each([
    ['gym', 'janitor'],
    ['wailupe', 'parakeets'],
    ['jones-farm', 'helicopter'],
  ] as const)(
    'VEN-16 at %s the %s comes by every five to ten minutes, right across, and is hidden between',
    (id, name) => {
      // The event alone: an hour and a half of the whole scenery would take too long.
      const { rare } = loadVenue(new THREE.Scene(), id, null);
      expect(rare!.name).toBe(name);
      const starts: number[] = [];
      let t = 0;
      rare!.onStart = (seconds, direction) => {
        expect(seconds).toBe(rare!.seconds);
        expect(Math.abs(direction)).toBe(1);
        starts.push(t);
      };
      for (let i = 0; i < 10 * 5400; i++) {
        rare!.update((t += 0.1));
        expect(rare!.group.visible).toBe(rare!.active);
      }
      expect(starts.length).toBeGreaterThanOrEqual(8);
      expect(starts.length).toBeLessThanOrEqual(18);
      for (let i = 1; i < starts.length; i++) {
        const gap = starts[i]! - starts[i - 1]! - rare!.seconds;
        expect(gap).toBeGreaterThan(299);
        expect(gap).toBeLessThan(601);
      }
    },
  );

  it('VEN-17 the janitor keeps off the court, and the helicopter stays low but over the roofs', () => {
    const path = janitorPath(17, -DOOR);
    for (let i = 0; i <= 200; i++) {
      const p = path.getPointAt(i / 200);
      if (Math.abs(p.z) < HALF_LENGTH + 3.5) expect(p.x).toBeLessThan(-HALF_WIDTH - 3); // players go 2.5 m wide
      expect(p.x).toBeGreaterThan(-8.5); // and clear of the bleachers
    }
    const at = new THREE.Vector3();
    let lowest = Infinity;
    for (const direction of [1, -1] as const)
      for (let i = 0; i <= 300; i++) {
        flightPath(i / 300, direction, at);
        lowest = Math.min(lowest, at.y);
        // Between the maples' crowns and the court; over the buildings (12 m) and trees beyond.
        expect(at.x).toBeLessThan(-16);
        if (Math.abs(at.z) > 50) expect(at.y).toBeGreaterThan(15);
      }
    expect(lowest).toBeGreaterThan(5); // well clear of people and the net
    expect(lowest).toBeLessThan(8);
  });

  it('VEN-19 nothing pokes out of the front of a basketball backboard', () => {
    const onWall = wallHoop(2);
    onWall.position.z = -2;
    for (const [style, g, steel] of [
      ['square', hoop(0, 0, 0, 'square'), 0x8d9296],
      ['fan', hoop(0, 0, 0, 'fan'), 0x8d9296],
      ['on a wall', onWall, 0x1d2224],
    ] as const) {
      g.updateMatrixWorld(true);
      const ray = new THREE.Raycaster();
      for (let x = -0.55; x <= 0.55; x += 0.05)
        for (let y = 3; y <= 3.9; y += 0.05) {
          ray.set(new THREE.Vector3(x, y, 2), new THREE.Vector3(0, 0, -1));
          const hit = ray.intersectObject(g, true)[0];
          if (!hit || hit.point.z < -0.1) continue; // past the edge of the board
          const { color } = (hit.object as THREE.Mesh).material as THREE.MeshStandardMaterial;
          expect(color.getHex(), `${style} at ${x.toFixed(2)}, ${y.toFixed(2)}`).not.toBe(steel);
        }
    }
  });

  it('VEN-25 every location’s spectators watch the ball, and none of them share a place', () => {
    for (const id of IDS) {
      const v = loadVenue(new THREE.Scene(), id, null, assetsWithPeople);
      const places = new Set<number>();
      const seeds = new Set<number>();
      v.group.traverse((o) => {
        const s = (o as THREE.Mesh).geometry?.attributes.crowdSeed;
        for (let i = 0; i < (s?.count ?? 0); i++) {
          seeds.add(s!.getX(i));
          places.add(s!.getY(i));
        }
      });
      expect(places.size, id).toBeGreaterThan(3);
      expect(places.size, id).toBe(seeds.size);
      expect(Math.max(...places), id).toBeLessThan(MOST_WATCHERS);
      watched.x = 0;
      watched.z = 7;
      let t = 0;
      for (let i = 0; i < 100; i++) v.update((t += 1 / 60));
      const at = [...places].map((p) => watchers.turns[p]!);
      watched.z = -7;
      for (let i = 0; i < 100; i++) v.update((t += 1 / 60));
      const moved = [...places].filter((p, i) => Math.abs(watchers.turns[p]! - at[i]!) > 0.1);
      expect(moved.length, id).toBeGreaterThan(places.size / 2);
    }
  });

  it('VEN-23 the gym is fitted out as in the photos', () => {
    const size = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);
    const mat = new THREE.MeshBasicMaterial();
    // The end window's top is an arch: highest in the middle, the same on both sides.
    const window = size(archedWindow(mat, mat));
    expect(archTop(0)).toBeGreaterThan(archTop(5) + 0.4);
    expect(archTop(-3)).toBeCloseTo(archTop(3), 6);
    expect(window.max.y).toBeGreaterThan(archTop(0));
    // The left duct's end is slanted: its underside reaches further left than its top.
    const tube = (duct('bend').children[0] as THREE.Mesh).geometry.attributes.position!;
    const leftmost = (low: number, high: number) => {
      let x = Infinity;
      for (let i = 0; i < tube.count; i++)
        if (tube.getY(i) > low && tube.getY(i) < high) x = Math.min(x, tube.getX(i));
      return x;
    };
    expect(leftmost(6, 6.2)).toBeLessThan(leftmost(7, 7.3) - 0.5);
    // The right one ends in the wall.
    expect(size(duct('into-wall')).min.z).toBeLessThan(0);
    // The doors are past both ducts.
    for (const kind of ['bend', 'into-wall'] as const) {
      const drop = size(duct(kind)); // stands at 6.6 m
      expect(DOOR - 0.85).toBeGreaterThan(6.6 + drop.max.x);
    }
    // The louvre is closed: no gaps in its slats, which stand out from the wall.
    const slats = louvre(mat);
    slats.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    for (let y = -0.85; y <= 0.85; y += 0.01) {
      ray.set(new THREE.Vector3(0, y, 2), new THREE.Vector3(0, 0, -1));
      expect(ray.intersectObject(slats, true)[0]!.point.z, y.toFixed(2)).toBeGreaterThan(0.12);
    }

    // Before merging, so each fitting is still its own object.
    const { group } = VENUES.gym(new THREE.Scene(), null);
    group.updateMatrixWorld(true);
    const all = (name: string) => {
      const out: THREE.Object3D[] = [];
      group.traverse((o) => void (o.name === name && out.push(o)));
      return out;
    };
    const sides = (names: THREE.Object3D[]) =>
      names.map((o) => Math.sign(size(o).getCenter(new THREE.Vector3()).x)).sort();
    expect(sides(all('curtain'))).toEqual([-1, 1]);
    for (const c of all('curtain')) {
      const middle = size(c).getCenter(new THREE.Vector3());
      expect(Math.abs(middle.z)).toBeLessThan(0.1); // in line with the net
      expect(Math.abs(middle.x)).toBeGreaterThan(12); // at the wall
    }
    const pads = sides(all('wall-pad'));
    expect(pads.filter((s) => s < 0).length).toBe(pads.filter((s) => s > 0).length);
    expect(pads.length).toBeGreaterThan(10);
    // One blue pad across each end wall, with no gaps to break up from far off.
    expect(all('end-pad')).toHaveLength(2);
    for (const p of all('end-pad')) {
      expect(size(p).getSize(new THREE.Vector3()).x).toBeCloseTo(6.96);
      const { x, y } = size(p).getCenter(new THREE.Vector3());
      expect([x, y]).toEqual([expect.closeTo(0), expect.closeTo(1.2)]); // the middle of the pale part
      // Sloping edges like the side walls' pads: some of it faces up, down and to each side.
      const ways = (o: THREE.Object3D) => {
        const n = (o as THREE.Mesh).geometry.attributes.normal!;
        return new Set(
          Array.from(
            { length: n.count },
            (_, i) =>
              `${Math.sign(Math.round(n.getX(i) * 9))} ${Math.sign(Math.round(n.getY(i) * 9))}`,
          ),
        );
      };
      expect(ways(p).size).toBe(5);
      expect(ways(p)).toEqual(ways(all('wall-pad')[0]!));
    }
    // Hoops: out from the wall (x = 13) on short arms, past the ends of the bleachers.
    expect(all('hoop')).toHaveLength(4);
    for (const h of all('hoop')) {
      const b = size(h);
      const reach = Math.min(Math.abs(b.min.x), Math.abs(b.max.x));
      expect(reach).toBeLessThan(11);
      expect(reach).toBeGreaterThan(10);
      expect(Math.min(Math.abs(b.min.z), Math.abs(b.max.z))).toBeGreaterThan(11); // past their end
    }
  });

  it('VEN-24 the gym curtain on the near side is never drawn from the side view, and always from inside', () => {
    const scene = new THREE.Scene();
    const v = loadVenue(scene, 'gym', null);
    scene.updateMatrixWorld(true);
    const near = v.group.getObjectByName('curtain')!; // the other is merged with the scenery
    expect(near.getWorldPosition(new THREE.Vector3()).x).toBeGreaterThan(12);
    const drawn = ({ pos }: { pos: { x: number; y: number; z: number } }) => {
      const camera = new THREE.PerspectiveCamera();
      camera.position.set(pos.x, pos.y, pos.z);
      camera.updateMatrixWorld();
      v.cull!(camera);
      return near.visible;
    };
    for (const z of [-12, -5, 0, 5, 12])
      expect(drawn(cameraTarget('broadcast', { focus: vec(), ball: vec(0, 1, z) }))).toBe(false);
    for (const side of ['near', 'far'] as const)
      expect(drawn(cameraTarget('chase', { focus: vec(2, 0, 6), ball: vec(), side }))).toBe(true);
    for (let i = 0; i < 16; i++) {
      expect(drawn(orbitPose((ORBIT_TIME * i) / 16))).toBe(true);
      expect(drawn(switchCamera(i / 16))).toBe(true);
    }
  });

  it('VEN-14 Jones Farm: the volleyball net runs across its court, and people on the benches have laptops', () => {
    // Before merging, so each prop is still its own object.
    const v = VENUES['jones-farm'](new THREE.Scene(), null);
    v.group.updateMatrixWorld(true);
    const laptops: THREE.Vector3[] = [];
    const nets: THREE.Vector3[] = [];
    v.group.traverse((o) => {
      const at = o.getWorldPosition(new THREE.Vector3());
      if (o.name === 'laptop') laptops.push(at);
      if (!(o as THREE.Mesh).isMesh || Math.abs(at.x + 20.5) > 0.1 || at.y < 1.5) return;
      const size = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
      if (Math.max(size.x, size.z) < 12) nets.push(size);
    });
    expect(nets.length).toBeGreaterThan(0);
    for (const s of nets) expect(s.x).toBeGreaterThan(s.z * 10);
    expect(laptops).toHaveLength(6);
    expect(laptops.filter((p) => Math.abs(p.x + 11.1) < 0.3)).toHaveLength(4); // court benches
  });

  it('VEN-15 Wailupe has a flowing stream between the court and the road, and plantation houses', () => {
    const v = VENUES.wailupe(new THREE.Scene(), null);
    v.group.updateMatrixWorld(true);
    const water = v.group.getObjectByName('stream-water') as THREE.Mesh;
    const box = new THREE.Box3().setFromObject(water);
    expect(box.max.x).toBeLessThan(-15.5); // clear of the court and its wall
    expect(box.min.x).toBeGreaterThan(-20.7); // and of the road
    expect(box.max.z - box.min.z).toBeGreaterThan(90);
    const time = (water.material as THREE.ShaderMaterial).uniforms.time!;
    v.update(1);
    v.update(1.05);
    expect(time.value).toBeCloseTo(0.05, 5);
    let houses = 0;
    v.group.traverse((o) => {
      if (o.name === 'plantation-house') houses++;
    });
    expect(houses).toBe(4);
  });

  it.each([
    ['title view', (k: number) => orbitPose(k * ORBIT_TIME)],
    ['camera changing ends', (k: number) => switchCamera(k)],
  ] as const)('VEN-12 the %s never passes through anything, at any location', (_, pose) => {
    const ray = new THREE.Raycaster();
    const pts = Array.from({ length: 90 }, (_, i) => {
      const p = pose(i / 90).pos;
      return new THREE.Vector3(p.x, p.y, p.z);
    });
    const path = new THREE.Box3().setFromPoints(pts).expandByScalar(1);
    for (const id of IDS) {
      const v = loadVenue(new THREE.Scene(), id, null);
      const meshes = nearby(solidParts(v.group), path);
      pts.forEach((p, i) => {
        const dir = pts[(i + 1) % pts.length]!.clone().sub(p);
        ray.set(p, dir.clone().normalize());
        ray.far = dir.length() + 0.4;
        expect(ray.intersectObjects(meshes, false).length, `${id} at step ${i}`).toBe(0);
      });
    }
  });

  it('VEN-13 jets cross the sky over Jones Farm now and then, and say when they start', () => {
    const v = loadVenue(new THREE.Scene(), 'jones-farm', null);
    const jets = v.jets!;
    const starts: number[] = [];
    let t = 0;
    jets.onStart = (seconds, direction) => {
      expect(seconds).toBe(JET_TIME);
      expect(Math.abs(direction)).toBe(1);
      starts.push(t);
    };
    const jet = jets.group.children[0]!;
    let flown = 0;
    let was = false;
    for (let i = 0; i < 10 * 1800; i++) {
      v.update((t += 0.1), 0);
      expect(jet.visible).toBe(jets.flying);
      if (jets.flying) {
        flown += 0.1;
        expect(jet.position.y).toBeGreaterThan(35); // well over the roofs
      }
      if (was && !jets.flying) expect(Math.abs(jet.position.x)).toBeGreaterThan(400); // right across
      was = jets.flying;
    }
    // Half an hour: one every minute and a half to three minutes.
    expect(starts.length).toBeGreaterThanOrEqual(9);
    expect(starts.length).toBeLessThanOrEqual(21);
    expect(flown / starts.length).toBeLessThan(JET_TIME + 1);
    for (let i = 1; i < starts.length; i++)
      expect(starts[i]! - starts[i - 1]!).toBeGreaterThan(JET_TIME + 70);
    // Coming back from a long pause doesn't send a rush of them.
    const n = starts.length;
    v.update(t + 5000, 0);
    v.update(t + 5000.1, 0);
    expect(starts.length).toBeLessThanOrEqual(n + 1);
    expect(loadVenue(new THREE.Scene(), 'gym', null).jets).toBeUndefined();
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
    return { ...noAssets(), nature };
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
    const views = new THREE.Box3().setFromPoints(
      [...targets, ...poses.map((p) => p.pos)].map((p) => new THREE.Vector3(p.x, p.y, p.z)),
    );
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
      const meshes = nearby(solidParts(v.group), views);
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

  it('VEN-20 still scenery is a few pieces to draw, and only what is near the court looks for shadows', () => {
    for (const id of IDS) {
      const v = loadVenue(new THREE.Scene(), id, null, fakeNatureAssets());
      let still = 0;
      let far = 0;
      for (const o of v.group.children) {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m.userData.dynamic) continue;
        still++;
        const b = new THREE.Box3().setFromObject(m);
        const reach = b.min.x < 16 && b.max.x > -16 && b.min.z < 16 && b.max.z > -16;
        if (!reach) far++;
        if (!reach) expect(m.receiveShadow || m.castShadow, id).toBe(false);
      }
      expect(still, id).toBeLessThanOrEqual(45);
      expect(far + still, id).toBeGreaterThan(3);
    }
  });
});
