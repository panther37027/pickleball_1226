import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type GameAssets, repairNormals } from '../../src/render/assets';
import { bakeFigure } from '../../src/render/crowd';
import { type Figure, type ModelLook, buildFigure } from '../../src/render/figure';
import { ModelCharacter } from '../../src/render/modelCharacter';
import { stillHands, withoutFingers } from '../../src/render/hands';
import { hatToday, isHatDay } from '../../src/render/partyHats';
import { Squad } from '../../src/render/squad';
import { VENUES, loadVenue } from '../../src/render/venues';
import { vec } from '../../src/sim/vec';
import { loadBodies } from './helpers/models';

const look = {
  body: 'male' as const,
  skin: 0xeabd9c,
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
  // An ordinary day, unless a test says otherwise: on New Year's Day 2027 everyone wears a hat.
  const onDay = (...day: [number, number, number]) =>
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(...day, 12) });
  beforeEach(() => void onDay(2027, 5, 1));
  afterEach(() => void vi.useRealTimers());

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
        c.update(vec(x, 0, 7.15), vec(x * 0.5, 0, 0), t);
        worst = Math.max(worst, Math.abs(chestYaw(fig)));
      }
      expect(worst, serving ? 'serving' : 'receiving').toBeLessThan(30);
      c.dispose();
    }
  });

  it('END-04 the models sit or lie on the ground with their hands to their face, or dance', () => {
    for (const mood of ['sit', 'lie', 'dance'] as const)
      for (const reduced of [false, true]) {
        const fig = buildFigure(assets, look)!;
        const c = new ModelCharacter(assets, fig);
        for (let i = 0; i < 90; i++) {
          c.setFinale({ mood, settled: Math.min(1, i / 30), t: i / 30 });
          c.update(vec(0, 0, 2.3), vec(), i / 30, reduced);
        }
        c.root.updateMatrixWorld(true);
        const at = (n: string) => fig.bones.get(n)!.getWorldPosition(new THREE.Vector3());
        const label = `${mood}${reduced ? ' (reduced motion)' : ''}`;
        const eyes = c.eyes();
        if (mood === 'dance') {
          expect(eyes.y, label).toBeGreaterThan(1.3);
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
        for (let i = 0; i < 20; i++) c.update(vec(0, 0, 2.3), vec(), 3 + i / 30);
        expect(c.eyes().y, label).toBeGreaterThan(1.3);
        c.dispose();
      }
  });

  it('AGE-01 children and older people: the right size, standing on the ground, and slimmer children', () => {
    const measure = (build?: ModelLook['build'], body: 'male' | 'female' = 'male') => {
      const fig = buildFigure(assets, { ...look, body, build })!;
      const c = new ModelCharacter(assets, fig);
      for (let i = 0; i < 30; i++) c.update(vec(0, 0, 2), vec(), i / 30);
      c.root.updateMatrixWorld(true);
      const at = (n: string) => fig.bones.get(n)!.getWorldPosition(new THREE.Vector3());
      const out = {
        eyes: c.eyes().y,
        ankles: Math.min(at('foot_l').y, at('foot_r').y),
        shoulders: at('upperarm_l').distanceTo(at('upperarm_r')),
        head: at('Head').distanceTo(c.eyes()),
        zeros: fig.meshes.reduce((n, mesh) => {
          const a = mesh.geometry.attributes.position!;
          for (let i = 0; i < a.count; i++) if (!Number.isFinite(a.getX(i))) n++;
          return n;
        }, 0),
      };
      c.dispose();
      return out;
    };
    const adult = measure();
    for (const [build, body, low, high] of [
      ['boy', 'male', 0.6, 0.85],
      ['girl', 'female', 0.6, 0.85],
      ['older-man', 'male', 0.85, 1],
      ['older-woman', 'female', 0.8, 1],
    ] as const) {
      const p = measure(build, body);
      expect(p.zeros, build).toBe(0);
      expect(p.eyes / adult.eyes, build).toBeGreaterThan(low);
      expect(p.eyes / adult.eyes, build).toBeLessThan(high);
      expect(Math.abs(p.ankles - adult.ankles * 0.8), build).toBeLessThan(0.06);
      if (build === 'boy' || build === 'girl') {
        expect(p.shoulders / adult.shoulders, build).toBeLessThan(0.7);
        expect(p.head / p.eyes, build).toBeGreaterThan(adult.head / adult.eyes); // bigger heads
      }
    }
  });

  it('VEN-18 at Wailupe neighbours in Hawaiian shirts sit cross-legged on the grass, off the court', () => {
    const v = loadVenue(new THREE.Scene(), 'wailupe', null, assets);
    const seeds = new Map<number, THREE.Box3>();
    let aloha = 0;
    const p = new THREE.Vector3();
    v.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const seed = mesh.geometry?.attributes.crowdSeed;
      if (!seed) return;
      if ((mesh.material as THREE.Material).defines?.USE_UV !== undefined) aloha++;
      const pos = mesh.geometry.attributes.position!;
      for (let i = 0; i < seed.count; i++) {
        const box = seeds.get(seed.getX(i)) ?? new THREE.Box3();
        seeds.set(seed.getX(i), box.expandByPoint(p.fromBufferAttribute(pos, i)));
      }
    });
    expect(aloha).toBeGreaterThan(0);
    expect(seeds.size).toBe(8);
    for (const box of seeds.values()) {
      expect(box.max.y).toBeLessThan(1.1); // sitting
      expect(Math.abs(box.min.y)).toBeLessThan(0.15); // on the ground
      expect(Math.min(Math.abs(box.min.x), Math.abs(box.max.x))).toBeGreaterThan(10);
    }
  });

  it('CHR-18 Bob is a little shorter and stouter than other older men, in a cap that fits his head', () => {
    const measure = (build: 'older-man' | 'bob') => {
      const fig = buildFigure(assets, { ...look, build, cap: 0x1c3f94, hair: 'Hair_Buzzed' })!;
      fig.model.updateMatrixWorld(true);
      const body = fig.meshes.find((m) =>
        /pickleball-body/.test((m.material as THREE.Material).name),
      )!;
      const joint = (n: string) => fig.bones.get(n)!.getWorldPosition(new THREE.Vector3());
      const [low, high] = [joint('pelvis').y, joint('spine_02').y];
      const p = new THREE.Vector3();
      const waist = new THREE.Box3();
      const head = new THREE.Box3();
      for (let i = 0; i < body.geometry.attributes.position!.count; i++) {
        body.getVertexPosition(i, p).applyMatrix4(body.matrixWorld);
        if (p.y > low && p.y < high && Math.abs(p.x) < 0.25) waist.expandByPoint(p);
        if (p.y > joint('Head').y + 0.1) head.expandByPoint(p);
      }
      const cap = new THREE.Box3().setFromObject(fig.bones.get('Head')!.getObjectByName('cap')!);
      return { waist: waist.getSize(new THREE.Vector3()), head, cap };
    };
    const [bob, other] = [measure('bob'), measure('older-man')];
    const shorter = bob.head.max.y / other.head.max.y;
    expect(shorter).toBeGreaterThan(0.88);
    expect(shorter).toBeLessThan(0.98);
    expect(bob.waist.z).toBeGreaterThan(other.waist.z * 1.08);
    // Over the top and both sides of the head, but not by much, with a peak out in front (+z).
    for (const { head, cap } of [bob, other]) {
      expect(cap.max.y - head.max.y).toBeGreaterThan(0);
      expect(cap.max.y - head.max.y).toBeLessThan(0.05);
      expect(cap.max.z - head.max.z).toBeGreaterThan(0.03);
      expect(cap.max.z - head.max.z).toBeLessThan(0.12);
      expect(Math.abs(cap.max.x + cap.min.x)).toBeLessThan(0.01);
    }
  });

  it('CHR-19 at the gym, whoever holds their hands up has a phone in both, and keeps hold of it', () => {
    const { group } = VENUES.gym(new THREE.Scene(), assets);
    const phones: THREE.Mesh[] = [];
    const bodies: THREE.Mesh[] = [];
    group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.geometry?.attributes.crowdSeed) return;
      if (m.name === 'phone') phones.push(m);
      else if (m.geometry.attributes.crowdSkin) bodies.push(m);
    });
    const people = phones.length / 2; // a case and a screen each
    expect(people).toBeGreaterThan(2);
    expect(people).toBeLessThan(bodies.length); // the others have their hands on their knees
    for (const { geometry } of phones) {
      const { position, crowdArms } = geometry.attributes;
      const n = position!.count;
      // Up in front of them, and further up with the arm for a cheer, still the same shape.
      const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
      const at = (i: number, up: boolean, v: THREE.Vector3) => {
        v.fromBufferAttribute(position!, i);
        return up ? v.add(b.fromBufferAttribute(crowdArms!, i)) : v;
      };
      const span = (up: boolean) =>
        at(0, up, a)
          .clone()
          .distanceTo(at(n - 1, up, new THREE.Vector3()));
      expect(span(true)).toBeCloseTo(span(false), 3);
      expect(crowdArms!.getY(0)).toBeGreaterThan(0.3);
      // A hand on either side of it.
      const seed = geometry.attributes.crowdSeed!.getX(0);
      const owner = bodies.find((m) => m.geometry.attributes.crowdSeed!.getX(0) === seed)!;
      const skin = owner.geometry.attributes.position!;
      const box = new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute);
      const middle = box.getCenter(new THREE.Vector3());
      const hands = [0, 0];
      for (let i = 0; i < skin.count; i++) {
        a.fromBufferAttribute(skin, i);
        // They face the court (+x), so left and right are along z.
        if (a.distanceTo(middle) < 0.13) hands[a.z < middle.z ? 0 : 1]!++;
      }
      expect(Math.min(...hands)).toBeGreaterThan(10);
    }
  });

  it('CHR-13 all the players are one thing to draw, with every point just where their own parts put it', () => {
    const looks: [ModelLook, number][] = [
      [{ ...look, hair: 'Hair_Buzzed' }, 1.05],
      [{ ...look, body: 'female', hair: 'Hair_Long' }, 0.93],
      [{ ...look, build: 'older-man', hair: 'Hair_SimpleParted', beard: true, glasses: true }, 1],
      [{ ...look, build: 'bob', hair: 'Hair_Buzzed', cap: 0x1c3f94 }, 1],
      [{ ...look, body: 'female', build: 'girl', hair: 'Hair_Buns' }, 1],
    ];
    const scene = new THREE.Scene();
    const players = looks.map(([l, tall]) => {
      const c = new ModelCharacter(assets, buildFigure(assets, l)!);
      c.root.scale.set(1.08, tall, 1.08);
      scene.add(c.root);
      return c;
    });
    const parts = (casts: boolean) =>
      players.flatMap((c) =>
        [...c.skinned, ...c.solid.map((s) => s.mesh)].filter((m) => m.castShadow === casts),
      );
    const each = [...parts(true), ...parts(false)];
    const { mesh } = new Squad(players);
    scene.add(mesh);
    expect(each.length).toBeGreaterThan(20); // as many draws as before
    for (const crying of [false, true]) {
      players.forEach((c, i) => {
        c.setFinale(crying ? { mood: 'sit', settled: 1, t: 1 } : null);
        for (let k = 0; k < 12; k++) c.update(vec(i - 1.5, 0, 4 + k * 0.02), vec(), k / 30);
      });
      scene.updateMatrixWorld(true);
      mesh.skeleton.update();
      const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
      let at = 0;
      let worst = 0;
      for (const m of each) {
        // A paddle that's been dropped is drawn where it lies.
        const solid = players.flatMap((c) => c.solid).find((s) => s.mesh === m);
        const place = typeof solid?.joint === 'function' ? solid.joint() : m;
        for (let i = 0; i < m.geometry.attributes.position!.count; i++, at++) {
          m.getVertexPosition(i, a).applyMatrix4(place.matrixWorld);
          mesh.getVertexPosition(at, b);
          worst = Math.max(worst, a.distanceTo(b));
        }
      }
      expect(at).toBe(mesh.geometry.attributes.position!.count);
      expect(worst, String(crying)).toBeLessThan(0.0005); // metres
    }
    // Nothing else of theirs is drawn as well.
    for (const c of players)
      c.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) expect(o.visible).toBe(false);
      });
    // A few dozen joints between them, and only a few pictures.
    expect(mesh.skeleton.bones.length).toBeLessThan(130);
  });

  it('CHR-21 silly hats come out on January 1, 2027 only', () => {
    expect(isHatDay(new Date(2026, 11, 31, 23, 59, 59))).toBe(false);
    expect(isHatDay(new Date(2027, 0, 1, 0, 0, 0))).toBe(true);
    expect(isHatDay(new Date(2027, 0, 1, 23, 59, 59))).toBe(true);
    expect(isHatDay(new Date(2027, 0, 2, 0, 0, 0))).toBe(false);
    expect(isHatDay(new Date(2028, 0, 1, 12))).toBe(false);
    expect(hatToday(2)).toBeUndefined();

    const wearers = () => {
      const seeds = new Set<number>();
      VENUES.gym(new THREE.Scene(), assets).group.traverse((o) => {
        const m = o as THREE.Mesh;
        const seed = m.name === 'party-hat' && m.geometry.attributes.crowdSeed;
        if (seed) seeds.add(seed.getX(0));
      });
      return seeds.size;
    };
    expect(wearers()).toBe(0);
    onDay(2027, 0, 1);
    expect(hatToday(2)).toBe(2);
    expect(wearers()).toBeGreaterThan(10);
  });

  it('CHR-22 every hat sits on top of the head, whoever wears it, and stays there', () => {
    const people: ModelLook[] = [
      look,
      { ...look, hair: 'Hair_Buzzed' },
      { ...look, body: 'female', hair: 'Hair_Buns' },
      { ...look, body: 'female', hair: 'Hair_Long' },
      { ...look, build: 'boy', hair: 'Hair_SimpleParted' },
      { ...look, build: 'bob', hair: 'Hair_Buzzed', cap: 0x1c3f94 },
    ];
    for (const person of people)
      for (const partyHat of [0, 1, 2, 3]) {
        const c = new ModelCharacter(assets, buildFigure(assets, { ...person, partyHat })!);
        const hat = c.skinned.find((m) => m.name === 'party-hat')!;
        // Seen from the head, however the body moves.
        const inHead = () => {
          c.root.updateMatrixWorld(true);
          const head = hat.skeleton.bones[0]!;
          const box = new THREE.Box3();
          const v = new THREE.Vector3();
          for (let i = 0; i < hat.geometry.attributes.position!.count; i++)
            box.expandByPoint(
              head.worldToLocal(hat.getVertexPosition(i, v).applyMatrix4(hat.matrixWorld)),
            );
          return box;
        };
        const before = inHead();
        const size = before.getSize(new THREE.Vector3());
        expect(before.min.y).toBeGreaterThan(0.08); // above the eyes
        expect(before.min.y).toBeLessThan(0.3); // not floating
        expect(Math.max(size.x, size.y, size.z)).toBeLessThan(0.45);
        for (let k = 0; k < 10; k++) c.update(vec(k * 0.1, 0, 4), vec(), k / 30);
        const after = inHead();
        expect(after.min.distanceTo(before.min)).toBeLessThan(0.001);
        expect(after.max.distanceTo(before.max)).toBeLessThan(0.001);
      }
  });

  it('CHR-14 fingers fixed to the hand look the same, with 26 joints a player instead of 66', () => {
    const idle = assets.clips.get('Idle_Loop')!;
    for (const [body, build] of [
      ['male', undefined],
      ['female', 'older-woman'],
    ] as const) {
      /** Every point of the body, with one hand turned, as the graphics card would place it. */
      const points = (still: boolean) => {
        const hair = body === 'male' ? 'Hair_Buzzed' : 'Hair_Buns';
        const fig = buildFigure(assets, { ...look, body, build, hair })!;
        if (still) stillHands(fig, idle);
        const mixer = new THREE.AnimationMixer(fig.model);
        mixer.clipAction(still ? withoutFingers(idle) : idle).play();
        mixer.setTime(0.7);
        fig.bones.get('hand_r')!.rotateX(0.6);
        fig.model.updateMatrixWorld(true);
        const v = new THREE.Vector3();
        const at = fig.meshes.flatMap((m) =>
          Array.from({ length: m.geometry.attributes.position!.count }, (_, i) =>
            m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld).toArray(),
          ),
        );
        return { at, joints: Math.max(...fig.meshes.map((m) => m.skeleton.bones.length)) };
      };
      const [before, after] = [points(false), points(true)];
      expect(before.joints).toBeGreaterThan(60);
      expect(after.joints).toBeLessThan(28);
      let worst = 0;
      let off = 0;
      before.at.forEach((p, i) => {
        const q = after.at[i]!;
        const d = Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!);
        worst = Math.max(worst, d);
        if (d > 0.001) off++;
      });
      // Metres: only a few points where the wrist bends differ at all.
      expect(off).toBeLessThan(before.at.length * 0.01);
      expect(worst).toBeLessThan(0.008);
    }
  });

  it('CHR-12 the bodies carry the coordinates that place their painted skin, faces included', () => {
    for (const body of ['male', 'female'] as const)
      for (const detail of ['full', 'lod'] as const) {
        const spread = new THREE.Box2();
        const p = new THREE.Vector2();
        assets.bodies![body][detail].scene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh || !/Superhero/.test((mesh.material as THREE.Material).name)) return;
          const uv = mesh.geometry.attributes.uv;
          expect(uv, `${body} ${detail}`).toBeDefined();
          for (let i = 0; i < uv!.count; i++) spread.expandByPoint(p.set(uv!.getX(i), uv!.getY(i)));
        });
        const size = spread.getSize(new THREE.Vector2());
        expect(Math.min(size.x, size.y), `${body} ${detail}`).toBeGreaterThan(0.5);
      }
  });

  it('CHR-11 no point on a face is missing its shading direction (they drew black)', () => {
    for (const body of ['male', 'female'] as const) {
      const g = assets.bodies![body].full.scene;
      let fixed = 0;
      g.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        repairNormals(mesh.geometry);
        const n = mesh.geometry.attributes.normal!;
        for (let i = 0; i < n.count; i++) {
          expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeGreaterThan(0.5);
          fixed++;
        }
      });
      expect(fixed).toBeGreaterThan(1000);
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
    const turns = (from: number, to: number) => {
      const a = g.attributes.crowdHead!;
      const w = Array.from({ length: a.count }, (_, i) => i)
        .filter((i) => pos.getY(i) > from && pos.getY(i) < to)
        .map((i) => a.getZ(i));
      return [Math.min(...w), Math.max(...w)];
    };
    expect(turns(top - 0.12, 9)[0]).toBeGreaterThan(0.95); // the whole head turns
    expect(turns(-9, top - 0.5)[1]).toBeLessThan(0.05); // and nothing below the neck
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
