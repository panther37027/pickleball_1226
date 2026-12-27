import { describe, expect, it, vi } from 'vitest';
import { P1_KEYS, P2_LAPTOP_KEYS, P2_NUMPAD_KEYS } from '../../src/input/bindings';
import { DEFAULT_LOOKS, defaultSettings, p2KeysFor, parseSettings } from '../../src/ui/settings';
import {
  DEFAULT_SETUP,
  SLOT_NAMES_DOUBLES,
  SLOT_NAMES_SINGLES,
  TEAM_COLORS,
  TEAM_NAMES,
  type SetupChoices,
  buildGameSetup,
  setupProblems,
  POINTS_CHOICES,
  matchSummary,
} from '../../src/ui/setup';

const choices = (over: Partial<SetupChoices>): SetupChoices => ({
  ...DEFAULT_SETUP,
  slots: [...DEFAULT_SETUP.slots],
  ...over,
});

describe('match setup', () => {
  it('SET-01 default is doubles: you (keyboard P1) and a Medium CPU against two more', () => {
    const g = buildGameSetup(choices({}));
    const cpu = { kind: 'cpu', difficulty: 'medium' };
    expect(DEFAULT_SETUP.format).toBe('doubles');
    expect(g.slots).toEqual([{ kind: 'human' }, cpu, cpu, cpu]);
    expect(g.humanDevices).toEqual({ 0: 'kb1' });
  });

  it('SET-02 doubles with any mix of humans and CPUs in any position', () => {
    const g = buildGameSetup(
      choices({ format: 'doubles', slots: ['cpu-easy', 'kb2', 'pad0', 'cpu-hard'] }),
    );
    expect(g.slots.map((s) => s.kind)).toEqual(['cpu', 'human', 'human', 'cpu']);
    expect(g.humanDevices).toEqual({ 1: 'kb2', 2: 'pad0' });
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
    expect(
      setupProblems(choices({ format: 'singles', slots: ['kb1', 'cpu-easy', 'kb1', 'kb1'] })),
    ).toEqual([]);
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
      JSON.stringify({ volume: 7, camera: 'broadcast', p2Layout: 'numpad', muted: true }),
    );
    expect(s.volume).toBe(1);
    expect(s).not.toHaveProperty('camera'); // older versions saved a starting camera
    expect(s.p2Layout).toBe('numpad');
    expect(s.muted).toBe(true);
  });

  it('SET-13 reduced motion follows the computer unless the player sets it, whatever an older version saved', () => {
    const saved = (s: object) => parseSettings(JSON.stringify(s)).reducedMotion;
    expect(saved({ reducedMotion: true })).toBe(false); // a copy from the first visit
    expect(saved({ reducedMotion: true, motionChosen: true })).toBe(true);
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    expect(saved({ reducedMotion: false })).toBe(true);
    expect(saved({ reducedMotion: false, motionChosen: true })).toBe(false);
    vi.unstubAllGlobals();
  });

  it('SET-07 picking the numpad layout gives Player 2 the numpad keys', () => {
    expect(p2KeysFor('numpad')).toEqual(P2_NUMPAD_KEYS);
  });

  it('SET-12 keys are fixed: keys saved by older versions, and the custom layout, are ignored', () => {
    const old = parseSettings(
      JSON.stringify({ p1Keys: { ...P1_KEYS, lob: 'KeyJ' }, p2Layout: 'custom', volume: 0.5 }),
    );
    expect(old).toEqual({ ...defaultSettings(), volume: 0.5 });
    expect(p2KeysFor(old.p2Layout)).toEqual(P2_LAPTOP_KEYS);
  });

  it('SET-08 saved player looks: valid ones are kept, broken ones fall back', () => {
    const s = parseSettings(
      JSON.stringify({
        looks: [
          { skin: 5, hair: 2, hairColor: 4 },
          { skin: 42, tone: 'dark', hair: 99, hairColor: -3 },
        ],
      }),
    );
    expect(s.looks[0]).toEqual({ skin: 5, hair: 2, hairColor: 4 });
    expect(s.looks[1]).toEqual(DEFAULT_LOOKS[1]);
    expect(parseSettings(JSON.stringify({ looks: 'x' })).looks).toEqual(DEFAULT_LOOKS);
  });

  it('SET-09 frame rate, body variety and the controls screen: saved values kept, broken ones fall back', () => {
    const d = defaultSettings();
    expect(d.showPerf).toBe(false);
    expect(d.bodyVariety).toBe(1);
    expect(d.controlsPopup).toBe(true);
    const s = parseSettings(
      JSON.stringify({ showPerf: true, bodyVariety: 0.5, controlsPopup: false }),
    );
    expect([s.showPerf, s.bodyVariety, s.controlsPopup]).toEqual([true, 0.5, false]);
    expect(parseSettings(JSON.stringify({ bodyVariety: 9 })).bodyVariety).toBe(2);
    expect(parseSettings(JSON.stringify({ bodyVariety: -1 })).bodyVariety).toBe(0);
    const bad = parseSettings(
      JSON.stringify({ showPerf: 'yes', bodyVariety: 'x', controlsPopup: 1 }),
    );
    expect([bad.showPerf, bad.bodyVariety, bad.controlsPopup]).toEqual([false, 1, true]);
  });

  it('SET-10 teams are red/yellow and blue/green, with every position named', () => {
    expect(TEAM_NAMES).toEqual(['Red', 'Blue']);
    expect(TEAM_COLORS.flat()).toHaveLength(4);
    expect(new Set(TEAM_COLORS.flat()).size).toBe(4);
    // Red, yellow: red channel high. Blue: blue channel highest. Green: green channel highest.
    const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255] as const;
    const [red, yellow] = TEAM_COLORS[0]!.map(rgb);
    const [blue, green] = TEAM_COLORS[1]!.map(rgb);
    expect(red![0]).toBeGreaterThan(red![1] * 3);
    expect(yellow![0]).toBeGreaterThan(200);
    expect(yellow![1]).toBeGreaterThan(150);
    expect(blue![2]).toBeGreaterThan(Math.max(blue![0], blue![1]));
    expect(green![1]).toBeGreaterThan(Math.max(green![0], green![2]));
    expect(SLOT_NAMES_SINGLES).toHaveLength(2);
    expect(SLOT_NAMES_DOUBLES).toHaveLength(4);
  });

  it('SET-16 games go to 5, 11 or 15 (11 to start with), and the options read well folded away', () => {
    expect(POINTS_CHOICES.map((o) => o.value)).toEqual([5, 11, 15]);
    expect(matchSummary(DEFAULT_SETUP)).toBe('11 points · side-out scoring · 1 game');
    expect(matchSummary({ scoring: 'rally', pointsToWin: 5, bestOf: 3 })).toBe(
      '5 points · rally scoring · best of 3',
    );
  });
});
