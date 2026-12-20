import { describe, expect, it } from 'vitest';
import { P2_NUMPAD_KEYS } from '../../src/input/bindings';
import { DEFAULT_LOOKS, defaultSettings, p2KeysFor, parseSettings } from '../../src/ui/settings';
import {
  DEFAULT_SETUP,
  type SetupChoices,
  buildGameSetup,
  setupProblems,
} from '../../src/ui/setup';

const choices = (over: Partial<SetupChoices>): SetupChoices => ({
  ...DEFAULT_SETUP,
  slots: [...DEFAULT_SETUP.slots],
  ...over,
});

describe('match setup', () => {
  it('SET-01 default is you (keyboard P1) vs a Medium CPU in singles', () => {
    const g = buildGameSetup(choices({}));
    expect(g.slots).toEqual([{ kind: 'human' }, { kind: 'cpu', difficulty: 'medium' }]);
    expect(g.humanDevices).toEqual({ 0: 'kb1' });
    expect(g.camera).toBeNull();
  });

  it('SET-02 doubles with any mix of humans and CPUs in any position', () => {
    const g = buildGameSetup(
      choices({ format: 'doubles', slots: ['cpu-easy', 'kb2', 'pad0', 'cpu-hard'] }),
    );
    expect(g.slots.map((s) => s.kind)).toEqual(['cpu', 'human', 'human', 'cpu']);
    expect(g.humanDevices).toEqual({ 1: 'kb2', 2: 'pad0' });
  });

  it('SET-03 people on both teams get the side (broadcast) camera; teammates do not', () => {
    expect(
      buildGameSetup(choices({ slots: ['kb1', 'kb2', 'cpu-medium', 'cpu-medium'] })).camera,
    ).toBe('broadcast');
    expect(
      buildGameSetup(
        choices({ format: 'doubles', slots: ['kb1', 'kb2', 'cpu-medium', 'cpu-medium'] }),
      ).camera,
    ).toBeNull();
  });

  it('SET-04 a device picked twice is a problem; CPUs can repeat', () => {
    expect(
      setupProblems(choices({ slots: ['kb1', 'kb1', 'cpu-medium', 'cpu-medium'] })),
    ).toHaveLength(1);
    expect(
      setupProblems(
        choices({ format: 'doubles', slots: ['cpu-hard', 'cpu-hard', 'cpu-hard', 'cpu-hard'] }),
      ),
    ).toEqual([]);
    // Positions not in play (doubles-only slots during singles) are ignored.
    expect(setupProblems(choices({ slots: ['kb1', 'cpu-easy', 'kb1', 'kb1'] }))).toEqual([]);
  });

  it('SET-05 match options carry through', () => {
    const g = buildGameSetup(
      choices({ scoring: 'rally', pointsToWin: 15, bestOf: 3, venue: 'tropical' }),
    );
    expect(g.match).toEqual({ scoring: 'rally', pointsToWin: 15, bestOf: 3 });
    expect(g.venue).toBe('tropical');
  });
});

describe('settings', () => {
  it('SET-06 missing or broken saved settings fall back to defaults', () => {
    expect(parseSettings(null)).toEqual(defaultSettings());
    expect(parseSettings('not json')).toEqual(defaultSettings());
    const s = parseSettings(
      JSON.stringify({ volume: 7, camera: 'sideways', p2Layout: 'numpad', muted: true }),
    );
    expect(s.volume).toBe(1);
    expect(s.camera).toBe('chase');
    expect(s.p2Layout).toBe('numpad');
    expect(s.muted).toBe(true);
  });

  it('SET-07 picking the numpad layout gives Player 2 the numpad keys', () => {
    expect(p2KeysFor('numpad', defaultSettings().p2Keys)).toEqual(P2_NUMPAD_KEYS);
  });

  it('SET-08 saved player looks: valid ones are kept, broken ones fall back', () => {
    const s = parseSettings(
      JSON.stringify({
        looks: [
          { body: 'female', tone: 'dark', hair: 2, hairColor: 4 },
          { body: 'robot', tone: 'blue', hair: 99, hairColor: -3 },
        ],
      }),
    );
    expect(s.looks[0]).toEqual({ body: 'female', tone: 'dark', hair: 2, hairColor: 4 });
    expect(s.looks[1]).toEqual(DEFAULT_LOOKS[1]);
    expect(parseSettings(JSON.stringify({ looks: 'x' })).looks).toEqual(DEFAULT_LOOKS);
  });
});
