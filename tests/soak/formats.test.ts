/**
 * Whole games between computers (npm run soak). Not part of every push: run before releases and
 * after changing physics, shots or the AI. Each file runs on its own processor core.
 */
import { describe, expect, it } from 'vitest';
import type { Slot } from '../../src/sim/game';
import { cpu, playGame } from './playGame';

describe('soak: every format', () => {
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
});
