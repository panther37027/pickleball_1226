import type { Difficulty } from '../../src/sim/ai';
import { Game, type GameEvent, type Slot } from '../../src/sim/game';
import { isFiniteVec } from '../../src/sim/vec';

export const cpu = (difficulty: Difficulty): Slot => ({ kind: 'cpu', difficulty });

/** A whole game between computers, with everything that happened in it. */
export function playGame(slots: Slot[], seed: number, scoring: 'sideout' | 'rally' = 'sideout') {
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
