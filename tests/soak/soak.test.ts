/**
 * Long-running AI-vs-AI checks (npm run soak). Not part of every push: run before releases
 * and after changing physics, shots or the AI.
 */
import { describe, expect, it } from 'vitest';
import type { Difficulty } from '../../src/sim/ai';
import { Game, type GameEvent, type Slot } from '../../src/sim/game';
import { isFiniteVec } from '../../src/sim/vec';

const cpu = (difficulty: Difficulty): Slot => ({ kind: 'cpu', difficulty });

function playGame(slots: Slot[], seed: number, scoring: 'sideout' | 'rally' = 'sideout') {
  const game = new Game({ slots, seed, match: { scoring } });
  const events: GameEvent[] = [];
  let maxRallyShots = 0;
  let rallyShots = 0;
  for (let i = 0; i < 120 * 3000 && game.phase !== 'over'; i++) {
    game.step();
    for (const e of game.events) {
      events.push(e);
      if (e.type === 'paddle') maxRallyShots = Math.max(maxRallyShots, ++rallyShots);
      if (e.type === 'rule' && e.event.type === 'fault') rallyShots = 0;
    }
    if (!isFiniteVec(game.ball.p)) throw new Error('NaN ball');
  }
  return { game, events, maxRallyShots };
}

describe('soak', () => {
  it('SOK-01..04 many games in every format finish with valid scores and no stuck rallies', () => {
    const configs: [Slot[], 'sideout' | 'rally'][] = [
      [[cpu('medium'), cpu('medium')], 'sideout'],
      [[cpu('hard'), cpu('easy')], 'rally'],
      [[cpu('medium'), cpu('medium'), cpu('medium'), cpu('medium')], 'sideout'],
    ];
    for (const [slots, scoring] of configs) {
      for (const seed of [1, 2, 3]) {
        const { game, events, maxRallyShots } = playGame(slots, seed, scoring);
        expect(game.phase).toBe('over');
        expect(maxRallyShots).toBeLessThan(200);
        const [a, b] = game.match.state.score;
        expect(Math.max(a, b)).toBeGreaterThanOrEqual(11);
        expect(Math.abs(a - b)).toBeGreaterThanOrEqual(2);
        const faults = events.filter((e) => e.type === 'rule' && e.event.type === 'fault').length;
        const points = events.filter(
          (e) => e.type === 'rule' && (e.event.type === 'pointWon' || e.event.type === 'rallyLost'),
        ).length;
        expect(points).toBe(faults); // exactly one outcome per rally
      }
    }
  }, 600_000);

  it('SOK-05 Medium vs Medium rallies average 4–16 shots', () => {
    let shots = 0;
    let rallies = 0;
    for (const seed of [21, 22, 23]) {
      const { events } = playGame([cpu('medium'), cpu('medium')], seed);
      shots += events.filter((e) => e.type === 'paddle').length;
      rallies += events.filter((e) => e.type === 'rule' && e.event.type === 'fault').length;
    }
    const avg = shots / rallies;
    expect(avg).toBeGreaterThan(4);
    expect(avg).toBeLessThan(16);
  }, 600_000);

  it('AI-01 Medium serves in at least 90% of the time', () => {
    let serves = 0;
    let faults = 0;
    for (const seed of [31, 32, 33]) {
      const { events } = playGame([cpu('medium'), cpu('medium')], seed);
      serves += events.filter((e) => e.type === 'paddle' && e.shot.startsWith('serve')).length;
      faults += events.filter(
        (e) => e.type === 'rule' && e.event.type === 'fault' && e.event.reason.startsWith('serve'),
      ).length;
    }
    expect(1 - faults / serves).toBeGreaterThan(0.9);
  }, 600_000);

  it('AI-05 Hard beats Easy in at least 8 of 10 games', () => {
    let wins = 0;
    for (let seed = 41; seed < 51; seed++) {
      const { game } = playGame([cpu('hard'), cpu('easy')], seed);
      if (game.match.state.winner === 0) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(8);
  }, 600_000);
});
