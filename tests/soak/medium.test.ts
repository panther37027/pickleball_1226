/**
 * Whole games between computers (npm run soak). Not part of every push: run before releases and
 * after changing physics, shots or the AI. Each file runs on its own processor core.
 */
import { describe, expect, it } from 'vitest';
import { cpu, playGame } from './playGame';

describe('soak: Medium against Medium', () => {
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
});
