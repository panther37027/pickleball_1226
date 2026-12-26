/**
 * Whole games between computers (npm run soak). Not part of every push: run before releases and
 * after changing physics, shots or the AI. Each file runs on its own processor core.
 */
import { describe, expect, it } from 'vitest';
import { cpu, playGame } from './playGame';

describe('soak: levels', () => {
  it('AI-05 Hard beats Easy in at least 8 of 10 games', () => {
    let wins = 0;
    for (let seed = 41; seed < 51; seed++) {
      const { game } = playGame([cpu('hard'), cpu('easy')], seed);
      if (game.match.state.winner === 0) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(8);
  }, 600_000);
});
