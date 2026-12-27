import { describe, expect, it } from 'vitest';
import { scoreWords } from '../../src/audio/scoreCall';
import { P1_KEYS, P2_LAPTOP_KEYS } from '../../src/input/bindings';
import { Game, NO_ACTIONS } from '../../src/sim/game';
import { MatchStats } from '../../src/sim/stats';
import {
  type Controls,
  type MatchInfo,
  hudText,
  promptText,
  readyInfo,
  resultsInfo,
  shirtOf,
  teamColorOf,
} from '../../src/ui/matchText';
import { DEFAULT_SETUP, type SetupChoices, buildGameSetup } from '../../src/ui/setup';

const NAMES = ['Ann', 'Ben', 'Cy', 'Di'];
const controls: Controls = {
  keysOf: (d) => (d === 'kb1' ? P1_KEYS : P2_LAPTOP_KEYS),
  padKind: () => 'switch-pro',
};
function match(c: Partial<SetupChoices>): MatchInfo {
  const setup = buildGameSetup({ ...DEFAULT_SETUP, ...c });
  const game = new Game({ slots: setup.slots, match: setup.match, seed: 1 });
  return { game, setup, people: NAMES.map((name) => ({ name, kind: 'male' })) };
}
const singles = (a: SetupChoices['slots'][0], b: SetupChoices['slots'][0], c = {}) =>
  match({ format: 'singles', slots: [a, b, 'cpu-easy', 'cpu-easy'], ...c });

describe('what the screen says', () => {
  it('TXT-01 the score line: “You” for one person, each device for more, and games in a longer match', () => {
    const alone = singles('kb1', 'cpu-hard');
    expect(hudText(alone)).toBe('You 0 – 0 Blue (CPU)\nCall "0-0" · Red serving\n');
    const pair = match({ slots: ['kb1', 'cpu-easy', 'kb2', 'pad1'], bestOf: 3 });
    expect(hudText(pair).split('\n')[0]).toBe('Red (P1 + CPU) 0 – 0 Blue (P2 + Pad 2) · games 0–0');
    pair.game.match.finalPoint = true;
    expect(hudText(pair)).toContain('\nThe next point ends the match');
    // The near team comes first, whoever that is.
    const { match: m } = alone.game;
    while (m.state.teamSide[0] === 'near') m.awardRally(0);
    expect(hudText(alone)).toMatch(/^Blue \(CPU\) 0 – 6 You\n/);
  });

  it('TXT-02 the prompt: how to serve, get ready to receive, or let it bounce; nothing for CPUs', () => {
    expect(promptText(singles('kb1', 'cpu-easy'), controls)).toBe(
      'Your serve: V soft · B deep · N lob — W A S D to move and aim',
    );
    expect(promptText(singles('cpu-easy', 'kb2'), controls)).toBe(
      'You receive: move left or right to get ready',
    );
    expect(promptText(singles('pad0', 'kb1'), controls)).toBe(
      'Pad 1 to serve: B soft · Y deep · X lob — stick to move and aim',
    );
    expect(promptText(singles('cpu-easy', 'cpu-easy'), controls)).toBe('');
    const playing = singles('kb1', 'cpu-easy');
    playing.game.step([{ ...NO_ACTIONS, drive: true }]);
    while (playing.game.phase === 'preServe') playing.game.step();
    expect(promptText(playing, controls)).toMatch(/^Two-bounce rule/);
  });

  it('TXT-05 by touch: what to tap instead of keys, and one card, for you', () => {
    const m = match({ slots: ['touch', 'cpu-easy', 'cpu-easy', 'cpu-easy'] });
    expect(hudText(m).split('\n')[0]).toBe('Red (You + CPU) 0 – 0 Blue (CPU)');
    expect(promptText(m, controls)).toBe('Your serve: line up, then tap a shot');
    const { players } = readyInfo(m, controls, []);
    expect(players).toHaveLength(1);
    expect(players[0]!.name).toBe('Ann · You');
    expect(players[0]!.rows.map(([, how]) => how)).toEqual([
      'Left thumb: drag',
      'Dink',
      'Drive',
      'Lob',
    ]);
  });

  it('TXT-06 partners wear different shirts, but share their team’s colour', () => {
    const { game } = match({});
    const each = (f: typeof shirtOf) => [0, 1, 2, 3].map((id) => f(game, id));
    expect(new Set(each(shirtOf)).size).toBe(4);
    const [red, blue] = [each(shirtOf)[0], each(shirtOf)[2]];
    expect(each(teamColorOf)).toEqual([red, red, blue, blue]);
  });

  it('TXT-03 the controls screen has a card for each person with their own keys or buttons', () => {
    const m = match({ slots: ['kb1', 'cpu-easy', 'cpu-easy', 'pad1'] });
    const pads = [{ index: 1, kind: 'switch-pro', label: 'Switch Pro Controller' }] as const;
    const [one, two, ...rest] = readyInfo(m, controls, pads).players;
    expect(rest).toEqual([]);
    expect(one).toMatchObject({
      name: 'Ann · Player 1 · keyboard',
      team: 'Red team',
      shirt: '#d7263d',
      ring: '#ffffff',
      ringName: 'White',
    });
    expect(one!.rows[0]).toEqual(['Move and aim', 'W A S D']);
    expect(two).toMatchObject({
      name: 'Di · Gamepad 2 · Switch Pro Controller',
      team: 'Blue team',
      shirt: '#2fa84f', // the second player's
      ringName: 'Pink',
    });
    expect(two!.rows.map(([, button]) => button)).toEqual([
      'Left stick or D-pad',
      'B',
      'Y',
      'X',
      '+',
    ]);
    const [you] = readyInfo(singles('kb1', 'cpu-easy'), controls, []).players;
    expect(you!.name).toBe('Ann · You (Player 1 · keyboard)');
  });

  it('TXT-04 the results: who won, by how much, in words that fit who was playing', () => {
    const over = (m: MatchInfo, winner: 0 | 1, loserFirst = 0) => {
      for (let i = 0; i < loserFirst; i++) m.game.match.awardRally(winner ? 0 : 1);
      while (!m.game.match.state.over) m.game.match.awardRally(winner);
      return resultsInfo(m, new MatchStats());
    };
    const rally = { scoring: 'rally' } as const;
    expect(over(singles('kb1', 'cpu-easy', rally), 0, 3)).toMatchObject({
      headline: 'You win!',
      detail: 'Ann beat Ben, 11–3.',
    });
    expect(over(singles('kb1', 'cpu-easy', rally), 1).headline).toBe('You lose this one');
    expect(over(singles('kb1', 'kb2', rally), 1).headline).toBe('Ben wins!');
    const doubles = over(match({ ...rally, slots: ['kb1', 'kb2', 'cpu-easy', 'cpu-easy'] }), 0);
    expect(doubles.headline).toBe('Ann & Ben win!');
    expect(doubles.teams.map((t) => t.name)).toEqual(['Ann & Ben', 'Cy & Di']);
    expect(over(singles('kb1', 'cpu-easy', { ...rally, bestOf: 3 }), 0).detail).toBe(
      'Ann beat Ben, 2–0 in games. Last game 11–0.',
    );
    const level = singles('kb1', 'cpu-easy', rally);
    level.game.match.awardRally(1);
    level.game.match.finalPoint = true;
    expect(over(level, 0).detail).toBe('Ann and Ben finished 1–1. The last point decided it.');
  });

  it('SND-07 the score is called in words', () => {
    expect(scoreWords('4-2-1')).toBe('four, two, one');
    expect(scoreWords('0-0-2')).toBe('zero, zero, two');
    expect(scoreWords('20-21')).toBe('twenty, 21');
  });
});
