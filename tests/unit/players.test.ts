import { describe, expect, it } from 'vitest';
import { AIController, AI_LEVELS, type Difficulty } from '../../src/sim/ai';
import { COURT } from '../../src/sim/court';
import { type Actions, CONTACT_END, Game, NO_ACTIONS, PLAYER_MAX_SPEED } from '../../src/sim/game';
import { SIM_DT } from '../../src/sim/physics';
import { createRng } from '../../src/sim/rng';

const cpu = (difficulty: Difficulty) => ({ kind: 'cpu', difficulty }) as const;
const human = { kind: 'human' } as const;

/** A person (player 1) facing a computer's serve, with the ball just struck and no help moving. */
function facingServe(): Game {
  const game = new Game({ slots: [cpu('medium'), human], seed: 3, movementAssist: false });
  while (game.phase === 'preServe') game.step();
  expect(game.phase).toBe('inPlay');
  return game;
}
const press = (a: Partial<Actions>): (Actions | undefined)[] => [
  undefined,
  { ...NO_ACTIONS, ...a },
];

describe('a person on court', () => {
  it('PLY-01 running builds up quickly to top speed and no further, diagonals included, and stops quickly', () => {
    for (const move of [
      { x: 0, z: -1 },
      { x: 1, z: 1 }, // both keys at once
      { x: 0.5, z: 0 }, // half way on a stick
    ]) {
      const game = facingServe();
      const p = game.players[1]!;
      const speed = () => Math.hypot(p.vel.x, p.vel.z);
      const top = Math.min(1, Math.hypot(move.x, move.z)) * PLAYER_MAX_SPEED;
      let t = 0;
      let before = 0;
      for (; t < 0.4; t += SIM_DT) {
        game.step(press({ move }));
        expect(speed()).toBeLessThanOrEqual(top + 1e-9);
        expect(speed()).toBeGreaterThanOrEqual(before - 1e-9);
        expect(speed() - before).toBeLessThan(0.2); // no jolt
        before = speed();
      }
      expect(speed()).toBeCloseTo(top, 6);
      for (t = 0; speed() > 0; t += SIM_DT) {
        game.step();
        expect(t).toBeLessThan(0.3);
      }
    }
  });

  it('PLY-03 a swing with the ball out of reach misses once, and the ball flies on as if nobody swung', () => {
    const [swung, stood] = [facingServe(), facingServe()];
    swung.step(press({ drive: true }));
    stood.step();
    let misses = 0;
    for (let t = SIM_DT; t < CONTACT_END + 0.1; t += SIM_DT) {
      swung.step();
      stood.step();
      misses += swung.events.filter((e) => e.type === 'whiff' && e.player === 1).length;
      expect(swung.events.some((e) => e.type === 'paddle')).toBe(false);
      expect(swung.ball.p).toEqual(stood.ball.p);
    }
    expect(misses).toBe(1);
  });
});

describe('computer players', () => {
  it('AI-03 each level reacts to a shot after its own delay, and never sooner', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const game = new Game({ slots: [cpu('hard'), cpu('hard')], seed: 11 });
      // Someone else deciding for player 1, watching the same game: only their timing matters.
      const watcher = new AIController(1, level, createRng(2));
      const waits: number[] = [];
      let hit: { t: number; reacted: boolean } | null = null;
      for (let i = 0; i < 90 / SIM_DT && game.phase !== 'over'; i++) {
        game.step();
        if (game.phase !== 'inPlay') hit = null;
        if (game.events.some((e) => e.type === 'paddle'))
          hit = game.lastHit!.player === 0 ? { t: game.t, reacted: false } : null;
        const { move } = watcher.decide(game, game.players[1]!);
        // Until they've read the shot they only drift, at half pace.
        if (!hit || hit.reacted || Math.hypot(move.x, move.z) <= 0.5 + 1e-9) continue;
        hit.reacted = true;
        waits.push(game.t - hit.t);
      }
      const { reaction } = AI_LEVELS[level];
      expect(waits.length, level).toBeGreaterThan(5);
      expect(Math.min(...waits), level).toBeGreaterThanOrEqual(reaction - 1e-9);
      expect(Math.min(...waits), level).toBeLessThan(reaction + 2 * SIM_DT);
    }
  });

  it('AI-02 once the third shot is past, both partners on each team move up to the kitchen line', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      let long = 0;
      let up = 0;
      for (const seed of [1, 2, 3]) {
        const game = new Game({ slots: Array.from({ length: 4 }, () => cpu(level)), seed });
        /** How close each team has had both players to the net at once this rally. */
        let closest = [99, 99];
        for (let i = 0; i < 100 / SIM_DT && game.phase !== 'over'; i++) {
          const shots = game.match.rally().shotsMade;
          game.step();
          if (game.phase === 'inPlay' && shots >= 3)
            closest = closest.map((z, team) =>
              Math.min(
                z,
                Math.max(
                  ...game.players.filter((p) => p.team === team).map((p) => Math.abs(p.pos.z)),
                ),
              ),
            );
          if (!game.events.some((e) => e.type === 'rule' && e.event.type === 'fault')) continue;
          if (shots >= 5) {
            long += 2;
            up += closest.filter((z) => z < COURT.kitchenDepth + 1).length;
          }
          closest = [99, 99];
        }
      }
      expect(long, level).toBeGreaterThan(10);
      expect(up / long, level).toBeGreaterThanOrEqual(0.8);
    }
  });
});
