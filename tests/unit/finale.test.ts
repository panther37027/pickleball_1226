import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FINALE_ORBIT_TIME, finaleCamera } from '../../src/render/cameraMath';
import { Character } from '../../src/render/character';
import { Tears, castFinale, finaleAt, finalePose } from '../../src/render/finale';
import { VENUES, type VenueId, loadVenue } from '../../src/render/venues';
import { Game } from '../../src/sim/game';
import { MatchStats } from '../../src/sim/stats';
import { vec } from '../../src/sim/vec';
import { nearby, solidParts } from './helpers/nearby';

const doubles = [
  { pos: vec(1.3, 0, 7), won: true, end: 1 },
  { pos: vec(-1.6, 0, 6), won: true, end: 1 },
  { pos: vec(2, 0, -8), won: false, end: -1 },
  { pos: vec(-2, 0, -2), won: false, end: -1 },
];

describe('the end of a match', () => {
  it('STA-01 the stats match what happened on court', () => {
    const cpu = { kind: 'cpu', difficulty: 'medium' } as const;
    const game = new Game({ slots: [cpu, cpu], seed: 5, match: { scoring: 'rally' } });
    const stats = new MatchStats();
    let hits = 0;
    let faults = 0;
    while (game.phase !== 'over' && game.t < 75) {
      game.step();
      stats.add(game.events, (p) => game.players[p]!.team);
      hits += game.events.filter((e) => e.type === 'paddle').length;
      faults += game.events.filter((e) => e.type === 'rule' && e.event.type === 'fault').length;
    }
    const [a, b] = stats.teams;
    expect(faults).toBeGreaterThan(2);
    expect([a.points, b.points]).toEqual(game.match.state.score);
    expect([a.rallies, b.rallies]).toEqual(game.match.state.score); // rally scoring: the same
    expect(a.shots + b.shots).toBe(hits);
    expect(stats.rallies).toBe(faults);
    expect(stats.longest).toBeGreaterThan(1);
    expect(stats.longest).toBeLessThanOrEqual(hits);
    for (const t of [a, b]) {
      expect(t.soft + t.drives + t.lobs + t.smashes).toBeLessThanOrEqual(t.shots);
      expect(t.fastest).toBeGreaterThan(5);
    }
  });

  it('STA-02 shots are counted by kind and team, and the longest rally starts again each point', () => {
    const stats = new MatchStats();
    const hit = (player: number, shot: 'dink' | 'lob' | 'smash' | 'speedup', speed = 10) =>
      ({ type: 'paddle', player, shot, grade: 'perfect', speed }) as const;
    const fault = (team: 0 | 1) =>
      ({ type: 'rule', event: { type: 'fault', team, player: null, reason: 'out' } }) as const;
    stats.add([hit(0, 'dink'), hit(3, 'lob'), hit(1, 'smash', 21)], (p) => (p < 2 ? 0 : 1));
    stats.add([fault(1), hit(2, 'speedup'), fault(0)], (p) => (p < 2 ? 0 : 1));
    expect(stats.teams[0]).toMatchObject({
      shots: 2,
      soft: 1,
      smashes: 1,
      perfect: 2,
      fastest: 21,
    });
    expect(stats.teams[1]).toMatchObject({ shots: 2, lobs: 1, drives: 1, rallies: 1 });
    expect([stats.longest, stats.rallies]).toEqual([3, 2]);
  });

  it('END-01 winners dance and losers cry, each on their own side of the net, apart from each other', () => {
    for (const pick of [0, 1]) {
      const parts = castFinale(doubles, pick);
      expect(parts.slice(0, 2).map((p) => p.mood)).toEqual(['dance', 'dance']);
      expect(
        parts
          .slice(2)
          .map((p) => p.mood)
          .sort(),
      ).toEqual(['lie', 'sit']);
      parts.forEach((p, i) => {
        expect(Math.sign(p.to.z)).toBe(doubles[i]!.end);
        expect(finaleAt(p, 0)).toEqual({ feet: doubles[i]!.pos, settled: 0 });
        expect(finaleAt(p, 8)).toEqual({ feet: p.to, settled: 1 });
      });
      expect(Math.abs(parts[0]!.to.x - parts[1]!.to.x)).toBeGreaterThan(1.5);
      expect(Math.abs(parts[2]!.to.x - parts[3]!.to.x)).toBeGreaterThan(1.5);
    }
    const moods = [0, 1].map((pick) => castFinale(doubles.slice(1, 3), pick)[1]!.mood);
    expect(moods.sort()).toEqual(['lie', 'sit']); // singles: one or the other
  });

  it('END-02 the built-in figures get down and cry; tears fall once they have settled', () => {
    const parts = castFinale(doubles, 0);
    const look = { shirt: 1, shorts: 2, skin: 3, hair: 4, shoes: 5, style: 0 as const };
    const views = parts.map(() => new Character(look));
    const tears = new Tears(2);
    const drops = tears.group.children[0] as THREE.InstancedMesh;
    const flying = () => {
      const m = new THREE.Matrix4();
      let n = 0;
      for (let i = 0; i < drops.count; i++) {
        drops.getMatrixAt(i, m);
        if (new THREE.Vector3().setFromMatrixScale(m).x > 0) n++;
      }
      return n;
    };
    for (let t = 0; t < 8; t += 1 / 30) {
      parts.forEach((p, i) => {
        views[i]!.setFinale(finalePose(p, t));
        views[i]!.update(finaleAt(p, t).feet, vec(), t);
      });
      tears.update(
        views.slice(2),
        parts.slice(2).map((p) => finalePose(p, t)),
      );
      if (t < 0.1) expect(flying()).toBe(0);
    }
    // A trickle, not a fountain.
    expect(flying()).toBeGreaterThan(5);
    expect(flying()).toBeLessThanOrEqual(16);
    views.forEach((v, i) => {
      const y = v.eyes().y;
      if (parts[i]!.mood === 'dance') expect(y).toBeGreaterThan(1.3);
      else expect(y > 0.05 && y < 1.1, `${parts[i]!.mood}: ${y}`).toBe(true);
    });
    tears.dispose();
  });

  it('END-03 the camera circles the players and never passes through anything, at any location', () => {
    const ray = new THREE.Raycaster();
    const at = (i: number) => {
      const p = finaleCamera((i / 90) * FINALE_ORBIT_TIME).pos;
      return new THREE.Vector3(p.x, p.y, p.z);
    };
    expect(at(90).distanceTo(at(0))).toBeLessThan(1e-6);
    const path = new THREE.Box3()
      .setFromPoints(Array.from({ length: 90 }, (_, i) => at(i)))
      .expandByScalar(1);
    for (const id of Object.keys(VENUES) as VenueId[]) {
      const v = loadVenue(new THREE.Scene(), id, null);
      const close = nearby(solidParts(v.group), path);
      for (let i = 0; i < 90; i++) {
        const step = at(i + 1).sub(at(i));
        ray.set(at(i), step.clone().normalize());
        ray.far = step.length() + 0.4;
        expect(ray.intersectObjects(close, false).length, `${id} at step ${i}`).toBe(0);
      }
    }
  });
});
