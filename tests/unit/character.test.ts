import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Character, holdWeight } from '../../src/render/character';
import {
  CELEBRATE_STYLES,
  bodyMaterial,
  clothingColors,
  swingPose,
} from '../../src/render/modelCharacter';
import {
  BODY_RANGE,
  RING_COLORS,
  applyBodyShape,
  bodyShape,
  ringColor,
} from '../../src/render/playerMarks';
import { CPU_SKINS, PAINTED_SKIN, SKINS } from '../../src/render/skin';
import { createRng } from '../../src/sim/rng';
import { TEAM_COLORS } from '../../src/ui/setup';
import { buildPaddle } from '../../src/render/paddle';
import { vec } from '../../src/sim/vec';

const look = {
  shirt: 0xf28c28,
  shorts: 0x222222,
  skin: 0xc68642,
  hair: 0x111111,
  shoes: 0xffffff,
  style: 1 as const,
};

function finitePose(c: Character): boolean {
  let ok = true;
  c.root.traverse((o) => {
    for (const v of [
      o.position.x,
      o.position.y,
      o.position.z,
      o.rotation.x,
      o.rotation.y,
      o.rotation.z,
    ]) {
      if (!Number.isFinite(v)) ok = false;
    }
  });
  return ok;
}

describe('character', () => {
  it('CHR-01 runs, swings (forehand, backhand, overhead) and celebrates with finite poses', () => {
    const c = new Character(look);
    let t = 0;
    // Run across the court
    for (let i = 0; i < 60; i++) {
      t += 1 / 60;
      c.update(vec(i * 0.07, 0, 5), vec(0, 1, 0), t, -Infinity, vec(0, 1, 0));
    }
    expect(finitePose(c)).toBe(true);
    // Forehand, backhand, overhead swings
    for (const ball of [vec(1, 0.9, 4), vec(-1, 0.9, 4), vec(0, 2.3, 4)]) {
      const start = t;
      for (let i = 0; i < 25; i++) {
        t += 1 / 60;
        c.update(vec(0, 0, 5), vec(0, 1, 0), t, start, ball);
        expect(finitePose(c)).toBe(true);
      }
    }
    // Every reaction to a point, won or lost, with and without reduced motion.
    for (const win of [true, false])
      for (let style = 0; style < CELEBRATE_STYLES; style++)
        for (const reduced of [false, true]) {
          c.celebrate(win, t, style);
          for (let i = 0; i < 70; i++)
            c.update(vec(0, 0, 5), vec(0, 1, 0), (t += 1 / 60), -1, vec(0, 1, 0), reduced);
          expect(finitePose(c)).toBe(true);
        }
  });

  it('CHR-08 serving: the free hand holds the ball, then lets go; every pose is finite', () => {
    const hold = vec(0.2, 1.08, 6.7);
    expect(holdWeight(null)).toBe(0);
    expect(holdWeight({ hold, dropped: null })).toBe(1);
    expect(holdWeight({ hold, dropped: 0.1 })).toBeLessThan(1);
    expect(holdWeight({ hold, dropped: 0.5 })).toBe(0);
    const c = new Character(look);
    const pose = (dropped: number | null, t: number, swing = -Infinity) => {
      c.setServe({ hold, dropped });
      c.update(vec(0, 0, 7.1), vec(0, 0, 0), t, swing, hold);
      expect(finitePose(c)).toBe(true);
    };
    for (let i = 0; i < 30; i++) pose(null, i / 60);
    for (let i = 0; i < 20; i++) pose(i / 60, 0.5 + i / 60, 0.62);
    c.setServe(null);
    c.update(vec(0, 0, 7.1), vec(0, 0, 0), 1, 0.62, hold);
    expect(finitePose(c)).toBe(true);
  });

  it('CHR-02 faces what it is looking at', () => {
    const c = new Character(look);
    c.update(vec(0, 0, 5), vec(0, 1, 0), 0.1, -Infinity, vec(0, 1, 0));
    // Model faces -z; looking from z=5 toward the origin means no turn.
    expect(Math.abs(c.root.rotation.y)).toBeLessThan(1e-6);
    c.update(vec(0, 0, 5), vec(5, 1, 5), 0.2, -Infinity, vec(0, 1, 0));
    expect(c.root.rotation.y).toBeCloseTo(-Math.PI / 2, 5);
  });

  it('CHR-03 model swings are smooth: finite, no jumps, and through the contact pose', () => {
    for (const kind of ['forehand', 'backhand', 'overhead', 'serve'] as const) {
      let prev = swingPose(kind, 0);
      for (let i = 1; i <= 100; i++) {
        const pose = swingPose(kind, i / 100);
        for (const d of [pose.upper, pose.fore]) {
          expect(d.every(Number.isFinite)).toBe(true);
          expect(Math.hypot(...d)).toBeCloseTo(1, 3);
        }
        // Each 1% step turns the arm by well under 15 degrees.
        const dot = pose.upper.reduce((a, v, k) => a + v * prev.upper[k]!, 0);
        expect(dot).toBeGreaterThan(Math.cos((15 * Math.PI) / 180));
        prev = pose;
      }
    }
  });

  it('CHR-04 clothes are painted by bone: shirt, shorts, socks and shoes; skin elsewhere', () => {
    // A stick figure: one vertex per bone, each moved fully by its bone.
    const names = [
      'pelvis',
      'spine_02',
      'Head',
      'upperarm_r',
      'lowerarm_r',
      'thigh_l',
      'calf_l',
      'foot_l',
    ];
    const at: Record<string, [number, number, number]> = {
      pelvis: [0, 1, 0],
      spine_02: [0, 1.3, 0],
      Head: [0, 1.7, 0],
      upperarm_r: [0.2, 1.45, 0],
      lowerarm_r: [0.5, 1.45, 0],
      thigh_l: [-0.1, 0.95, 0],
      calf_l: [-0.1, 0.5, 0],
      foot_l: [-0.1, 0.08, 0],
    };
    const bones = names.map((n) => {
      const b = new THREE.Bone();
      b.name = n;
      b.position.set(...at[n]!);
      return b;
    });
    const root = new THREE.Group();
    bones.forEach((b) => root.add(b));
    root.updateMatrixWorld(true);
    // Vertices: chest, head, upper arm near the shoulder, forearm, thigh top, shin, ankle, foot.
    const verts: [string, [number, number, number]][] = [
      ['spine_02', [0, 1.3, 0.1]],
      ['Head', [0, 1.75, 0.1]],
      ['upperarm_r', [0.25, 1.45, 0]],
      ['lowerarm_r', [0.6, 1.45, 0]],
      ['thigh_l', [-0.1, 0.9, 0]],
      ['calf_l', [-0.1, 0.4, 0]],
      ['calf_l', [-0.1, 0.12, 0]],
      ['foot_l', [-0.1, 0.03, 0.1]],
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        verts.flatMap(([, p]) => p),
        3,
      ),
    );
    g.setAttribute(
      'skinIndex',
      new THREE.Uint16BufferAttribute(
        verts.flatMap(([b]) => [names.indexOf(b), 0, 0, 0]),
        4,
      ),
    );
    g.setAttribute(
      'skinWeight',
      new THREE.Float32BufferAttribute(
        verts.flatMap(() => [1, 0, 0, 0]),
        4,
      ),
    );
    const mesh = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial());
    mesh.bind(new THREE.Skeleton(bones));
    const look = {
      body: 'male' as const,
      skin: 0xeabd9c,
      hair: null,
      hairColor: 0,
      shirt: 0xff0000,
      shorts: 0x0000ff,
      shoes: 0x00ff00,
    };
    const c = clothingColors(mesh, look);
    const which = (i: number) => {
      if (c[i * 4 + 3] === 0) return 'skin';
      const [r, gg, b] = [c[i * 4]!, c[i * 4 + 1]!, c[i * 4 + 2]!];
      if (r > 0.9 && gg < 0.1 && b < 0.1) return 'shirt';
      if (b > 0.9 && r < 0.1) return 'shorts';
      if (gg > 0.9 && r < 0.1) return 'shoe';
      return 'sock';
    };
    expect(verts.map((_, i) => which(i))).toEqual([
      'shirt',
      'skin',
      'shirt',
      'skin',
      'shorts',
      'skin',
      'sock',
      'shoe',
    ]);
  });

  it('CHR-05 the paddle is real-sized and legal: ~16 x 7.5 in, length ≤ 17 in, length + width ≤ 24 in', () => {
    const { group } = buildPaddle();
    const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
    const inch = 0.0254;
    expect(size.y / inch).toBeGreaterThan(15.5);
    expect(size.y / inch).toBeLessThanOrEqual(17);
    expect(size.x / inch).toBeGreaterThan(7);
    expect((size.x + size.y) / inch).toBeLessThanOrEqual(24);
    expect(size.z).toBeLessThan(0.04); // thickest part is the handle's butt cap
  });
});

describe('player marks', () => {
  it('CHR-06 body variety: heights and builds differ within range; variety 0 makes everyone the same', () => {
    const rng = createRng(5);
    const shapes = Array.from({ length: 400 }, () => bodyShape(rng, 1));
    for (const s of shapes) {
      expect(Math.abs(s.height - 1)).toBeLessThanOrEqual(BODY_RANGE.height + 1e-9);
      expect(Math.abs(s.build - 1)).toBeLessThanOrEqual(BODY_RANGE.build + 1e-9);
    }
    expect(new Set(shapes.map((s) => s.height.toFixed(4))).size).toBeGreaterThan(300);
    // Twice the variety, twice the spread (same random draws).
    const a = bodyShape(createRng(9), 1);
    const b = bodyShape(createRng(9), 2);
    expect(b.height - 1).toBeCloseTo((a.height - 1) * 2, 9);
    expect(bodyShape(createRng(9), 0)).toEqual({ height: 1, build: 1 });
    expect(bodyShape(createRng(9), 50)).toEqual(b); // capped at 2
    const g = new THREE.Group();
    applyBodyShape(g, { height: 1.05, build: 1.1 });
    expect(g.scale.y).toBeCloseTo(1.05);
    expect(g.scale.x).toBeCloseTo(1.155);
    expect(g.scale.z).toBeCloseTo(1.155);
  });

  it('CHR-07 each person in a match gets their own ring colour, unlike any team shirt', () => {
    const four = [0, 1, 2, 3].map(ringColor);
    expect(new Set(four).size).toBe(4);
    expect(four).toEqual([...RING_COLORS]);
    for (const c of four) expect(TEAM_COLORS.flat()).not.toContain(c);
  });

  it('CHR-10 computer players are fair to tan, each different; people can pick any tone', () => {
    const light = (c: number) => new THREE.Color(c).getHSL({ h: 0, s: 0, l: 0 }).l;
    const all = SKINS.map((s) => light(s.color));
    expect([...all].sort((a, b) => b - a)).toEqual(all); // listed lightest first
    expect(new Set(all).size).toBe(all.length);
    expect(CPU_SKINS).toBeGreaterThanOrEqual(4); // enough for doubles
    // Every one of them lighter than the skin painted on the models, which everybody used to have.
    for (const l of all.slice(0, CPU_SKINS)) expect(l).toBeGreaterThan(light(PAINTED_SKIN) + 0.03);
    for (const s of SKINS) expect(bodyMaterial(null, s.color).userData.skin).toBe(s.color);
  });
});
