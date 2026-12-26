import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { beforeAll, describe, expect, it } from 'vitest';
import type { GameAssets } from '../../src/render/assets';
import { type ModelLook, ModelCharacter, buildFigure } from '../../src/render/modelCharacter';
import { STROKE_SIZE, strokePlans } from '../../src/render/strokePlan';
import {
  FIRST_TAU,
  LAST_TAU,
  P,
  type StrokeKind,
  bodyPose,
  strokePose,
  usualContact,
} from '../../src/render/strokes';
import { sideSign } from '../../src/sim/court';
import { Game, IDEAL_CONTACT } from '../../src/sim/game';
import { SIM_DT } from '../../src/sim/physics';

const KINDS = ['forehand', 'backhand', 'overhead', 'serve'] as const;
const at = (p: Float64Array, i: number) => [p[i]!, p[i + 1]!, p[i + 2]!] as const;
const gap = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

/** Balls to meet with each stroke: usual, low, wide and close. */
const balls = (kind: StrokeKind): [number, number, number][] => {
  const side = kind === 'backhand' ? -1 : 1;
  if (kind === 'overhead') return [[...usualContact(kind)], [0.3, 2.6, 0.4], [-0.4, 1.8, 0.2]];
  if (kind === 'serve') return [[0.2, 0.75, 0.4]];
  return [[...usualContact(kind)], [0.7 * side, 0.3, 0.6], [1.1 * side, 0.9, 0.1], [0, 1.2, 0.5]];
};

describe('strokes', () => {
  it('CHR-03 every stroke is smooth, finite and puts the paddle on the ball', () => {
    const out = bodyPose();
    for (const kind of KINDS)
      for (const ball of balls(kind))
        for (const [back, follow, lift] of Object.values(STROKE_SIZE)) {
          const s = { kind, tau: 0, back, follow, lift };
          expect(gap(at(strokePose(s, ball, out), P.face), ball), kind).toBeLessThan(1e-9);
          let prev: Float64Array | null = null;
          const step = 0.002;
          for (let tau = FIRST_TAU; tau <= LAST_TAU; tau += step) {
            const pose = strokePose({ ...s, tau }, ball, bodyPose());
            expect(pose.every(Number.isFinite)).toBe(true);
            // The paddle always points somewhere definite, with its face across it.
            const [tip, palm] = [at(pose, P.tip), at(pose, P.palm)];
            expect(Math.hypot(...tip)).toBeGreaterThan(0.2);
            const cross = Math.hypot(
              tip[1] * palm[2] - tip[2] * palm[1],
              tip[2] * palm[0] - tip[0] * palm[2],
              tip[0] * palm[1] - tip[1] * palm[0],
            );
            expect(cross, `${kind} ${tau.toFixed(2)}`).toBeGreaterThan(0.12);
            // Nothing jumps: no part faster than a real racket's 30 m/s.
            if (prev) expect(gap(at(pose, P.face), at(prev, P.face)) / step).toBeLessThan(30);
            prev = pose;
          }
        }
  });

  it('STR-01 the paddle is at its quickest around the strike, and the hips lead the shoulders', () => {
    for (const kind of KINDS) {
      const pose = (tau: number) =>
        strokePose({ kind, tau, back: 1, follow: 1, lift: 0 }, null, bodyPose());
      const speed = (tau: number) =>
        gap(at(pose(tau + 0.002), P.face), at(pose(tau - 0.002), P.face)) / 0.004;
      let top = 0;
      for (let tau = FIRST_TAU + 0.01; tau < LAST_TAU - 0.01; tau += 0.005)
        top = Math.max(top, speed(tau));
      expect(speed(0), kind).toBeGreaterThan(top * 0.7);
      expect(speed(0), kind).toBeGreaterThan(4);
      expect(speed(-0.16), kind).toBeLessThan(top * 0.5);
      if (kind === 'serve') continue;
      // Half way round, in order.
      const half = (i: number) => {
        const [a, b] = [pose(-0.16)[i]!, pose(0.12)[i]!];
        for (let tau = -0.16; ; tau += 0.002) if ((pose(tau)[i]! - a) / (b - a) >= 0.5) return tau;
      };
      expect(half(P.hips), kind).toBeLessThanOrEqual(half(P.chest) + 0.004);
    }
  });

  it('STR-02 a dink is a far smaller swing than a drive', () => {
    const travel = (shot: 'dink' | 'drive') => {
      const [back, follow, lift] = STROKE_SIZE[shot];
      let sum = 0;
      let prev: Float64Array | null = null;
      for (let tau = -0.16; tau <= LAST_TAU; tau += 0.01) {
        const p = strokePose({ kind: 'forehand', tau, back, follow, lift }, null, bodyPose());
        if (prev) sum += gap(at(p, P.face), at(prev, P.face));
        prev = p;
      }
      return sum;
    };
    expect(travel('dink')).toBeLessThan(travel('drive') * 0.5);
  });
});

describe('which stroke', () => {
  it('STR-04 forehand, backhand or overhead by where the ball will be met, at either end', () => {
    const seen = new Map<string, Set<StrokeKind>>();
    for (const seed of [3, 4, 5]) {
      const cpu = { kind: 'cpu', difficulty: 'hard' } as const;
      const game = new Game({ slots: [cpu, cpu], seed });
      const plans = strokePlans(game);
      for (let i = 0; i < 40 / SIM_DT && game.phase !== 'over'; i++) {
        game.step();
        if (game.phase !== 'inPlay') continue;
        game.players.forEach((p, k) => {
          const next = game.expectedContact(k);
          if (!next || (p.swingButton && !p.swingConnected)) return;
          // The same ball, had the player been standing on one side of it or the other.
          const s = sideSign(game.sideOf(k));
          for (const right of [0.6, -0.6]) {
            const probe = strokePlans(game)[k]!;
            const real = { ...p.pos };
            p.pos.x = next.at.x - p.vel.x * 0.3 - right * s;
            const met = game.expectedContact(k);
            const stroke = met && probe.update(game.t, p.pos);
            const off = met && (met.at.x - p.pos.x) * s;
            Object.assign(p.pos, real);
            if (!stroke || Math.sign(off!) !== Math.sign(right) || Math.abs(off!) < 0.1) continue;
            const where = met.at.y > 1.7 ? 'high' : right > 0 ? 'right' : 'left';
            const key = `${where} ${s}`;
            seen.set(key, (seen.get(key) ?? new Set()).add(stroke.kind));
          }
          plans[k]!.update(game.t, p.pos);
        });
      }
    }
    for (const end of [1, -1]) {
      expect([...seen.get(`right ${end}`)!]).not.toContain('backhand');
      expect([...seen.get(`right ${end}`)!]).toContain('forehand');
      expect([...seen.get(`left ${end}`)!]).not.toContain('forehand');
      expect([...seen.get(`left ${end}`)!]).toContain('backhand');
    }
  });
});

describe('footwork', () => {
  it('AI-07 computers, and a person with movement help, take the shorter way: some balls on the backhand', () => {
    for (const person of [false, true]) {
      let hits = 0;
      let backhands = 0;
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        const cpu = { kind: 'cpu', difficulty: 'medium' } as const;
        const game = new Game({
          slots: [person ? { kind: 'human' } : cpu, cpu],
          seed,
          movementAssist: true,
        });
        for (let i = 0; i < 60 / SIM_DT && game.phase !== 'over'; i++) {
          // The person only presses the button; the help does the walking.
          const next = person ? game.expectedContact(0) : null;
          const press =
            game.waitingServer() === 0 || (next !== null && next.t - game.t < IDEAL_CONTACT);
          game.step(
            person ? [{ move: { x: 0, z: 0 }, dink: false, drive: press, lob: false }] : undefined,
          );
          for (const e of game.events) {
            if (e.type !== 'paddle' || e.player !== 0 || e.shot.startsWith('serve')) continue;
            const { at: b } = game.lastHit!;
            const p = game.players[0]!;
            const right = (b.x - p.pos.x) * sideSign(game.sideOf(0));
            hits++;
            if (right < 0) backhands++;
            if (!person && b.y > 1.8) expect(right).toBeGreaterThan(-0.5); // overheads stay overhead
          }
        }
      }
      expect(hits, String(person)).toBeGreaterThan(20);
      expect(backhands / hits, String(person)).toBeGreaterThan(0.08);
      expect(backhands / hits, String(person)).toBeLessThan(0.6);
    }
  });
});

describe('strokes in play', () => {
  let assets: GameAssets;
  beforeAll(async () => {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.register((parser) => {
      parser.loadTextureImage = () => Promise.resolve(new THREE.Texture());
      return { name: 'blank-textures' };
    });
    const read = (f: string): Promise<GLTF> => {
      const b = readFileSync(`public/assets/players/${f}.glb`);
      return loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
    };
    const [male, female, anims] = await Promise.all(['male', 'female', 'anims'].map(read));
    assets = {
      manifest: { players: true, hair: [], nature: false, paddle: [], paddleSoft: null },
      bodies: { male: { full: male!, lod: male! }, female: { full: female!, lod: female! } },
      skins: new Map(),
      hair: new Map(),
      clips: new Map(anims!.animations.map((c) => [c.name, c])),
      nature: new Map(),
    };
  });

  it('STR-03 in real rallies the paddle meets the ball, on the right side, without jumping', () => {
    const look: ModelLook = {
      body: 'male',
      skin: 0xeabd9c,
      hair: null,
      hairColor: 0,
      shirt: 0,
      shorts: 0,
      shoes: 0,
    };
    const looks: ModelLook[] = [
      look,
      { ...look, body: 'female' },
      { ...look, build: 'boy' },
      { ...look, body: 'female', build: 'older-woman' },
    ];
    const hits: {
      kind: StrokeKind;
      shot: string;
      gap: number;
      right: number;
      y: number;
      who: number;
    }[] = [];
    const moves: number[] = [];
    for (const seed of [1, 2]) {
      const cpu = { kind: 'cpu', difficulty: 'medium' } as const;
      const game = new Game({ slots: [cpu, cpu, cpu, cpu], seed });
      const plans = strokePlans(game);
      const views = looks.map((l) => new ModelCharacter(assets, buildFigure(assets, l)!));
      const last = views.map(() => new THREE.Vector3());
      const was: (THREE.Vector3 | null)[] = views.map(() => null);
      for (let i = 0; i < 60 / SIM_DT && game.phase !== 'over'; i++) {
        game.step();
        const hitter = game.events.some((e) => e.type === 'paddle') ? game.lastHit!.player : -1;
        // Every other step, like a 60 Hz screen, and whenever the ball is struck.
        if (i % 2 && hitter < 0) continue;
        game.players.forEach((p, k) => {
          const view = views[k]!;
          const face = { x: 0, y: 0, z: 0 };
          plans[k]!.facing(game.t, p.pos, game.phase === 'inPlay' ? game.ball.p : face, face);
          const stroke = plans[k]!.update(game.t, p.pos);
          view.setStroke(stroke);
          view.update(p.pos, face, game.t);
          view.root.updateMatrixWorld(true);
          const c = view.paddleFace(last[k]!);
          if (game.phase !== 'inPlay') was[k] = null;
          else {
            const own = c.clone().sub(new THREE.Vector3(p.pos.x, 0, p.pos.z));
            if (was[k]) moves.push(own.distanceTo(was[k]!));
            was[k] = own;
          }
          if (k !== hitter) return;
          const b = game.lastHit!.at;
          hits.push({
            kind: stroke!.kind,
            shot: game.lastHit!.shot,
            gap: c.distanceTo(new THREE.Vector3(b.x, b.y, b.z)),
            right: (b.x - p.pos.x) * sideSign(game.sideOf(k)),
            y: b.y,
            who: k,
          });
        });
      }
      for (const v of views) v.dispose();
    }
    const sorted = (a: number[]) => [...a].sort((x, y) => x - y);
    const part = (a: number[], q: number) => sorted(a)[Math.floor((a.length - 1) * q)]!;
    expect(hits.length).toBeGreaterThan(40);
    const gaps = hits.map((h) => h.gap);
    expect(part(gaps, 0.5)).toBeLessThan(0.05);
    expect(part(gaps, 0.9)).toBeLessThan(0.2);
    for (const h of hits) {
      if (h.kind === 'forehand' && h.shot.startsWith('serve') === false)
        expect(h.right).toBeGreaterThan(-0.3);
      if (h.kind === 'backhand') expect(h.right).toBeLessThan(0.3);
    }
    const share = hits.filter((h) => h.kind === 'backhand').length / hits.length;
    expect(share).toBeGreaterThan(0.08);
    // Metres in a frame. Only a swing started far too late is quicker than this.
    expect(part(moves, 0.999)).toBeLessThan(0.35);
  });
});
