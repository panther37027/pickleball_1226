import { type PhysicsParams } from './physics';
import { Game, type Slot } from './game';

/**
 * Play a few seconds of a match nobody sees. The browser makes code quick only once it has run a
 * while, so without this the first shots of the first point each held up a frame.
 */
export function rehearse(physics?: PhysicsParams): void {
  const cpu: Slot = { kind: 'cpu', difficulty: 'hard' };
  const game = new Game({ slots: [cpu, cpu, cpu, cpu], seed: 7, physics });
  let shots = 0;
  for (let i = 0; i < 120 * 30 && shots < 24; i++) {
    game.step();
    game.predictedLanding();
    shots += game.events.filter((e) => e.type === 'paddle').length;
  }
}
