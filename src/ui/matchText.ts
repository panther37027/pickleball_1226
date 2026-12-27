/**
 * What the screen says about a match: the score line, the prompts, whose controls are whose, and
 * the results. Pure (no DOM), so it can be tested.
 */
import { type Binding, keyName } from '../input/bindings';
import { type DeviceId, type PadInfo, type PadKind, padButtonNames } from '../input/devices';
import { cssColor } from '../render/color';
import { RING_COLOR_NAMES, ringCss } from '../render/playerMarks';
import type { Game } from '../sim/game';
import type { TeamId } from '../sim/rules';
import type { MatchStats } from '../sim/stats';
import type { Person } from './names';
import type { ReadyInfo, ResultsInfo } from './screens';
import { type GameSetup, TEAM_COLORS, TEAM_NAMES } from './setup';

export interface MatchInfo {
  game: Game;
  setup: GameSetup;
  /** Who's playing, by player. */
  people: readonly Person[];
}

/** What's printed on the keys and buttons people are using. */
export interface Controls {
  keysOf(dev: DeviceId): Readonly<Binding>;
  padKind(dev: DeviceId): PadKind;
}

/** Ids of the people (not CPUs) in a match, in player order. */
export const humanIds = (setup: GameSetup): number[] => Object.keys(setup.humanDevices).map(Number);
/** True when exactly one person is playing (so we can say "You"). */
const soloHuman = (setup: GameSetup) => humanIds(setup).length === 1;

/** Shirt colour for a player: the team's first colour, or its second for the second player. */
export function shirtOf(game: Game, id: number): number {
  const { team } = game.players[id]!;
  const nth = game.players.filter((q) => q.team === team && q.id < id).length;
  return TEAM_COLORS[team]![nth]!;
}

/** The colour of a player's team, whichever of its two shirts they have on. */
export const teamColorOf = (game: Game, id: number): number =>
  TEAM_COLORS[game.players[id]!.team]![0]!;

const isPad = (d: DeviceId) => d.startsWith('pad');
const padNumber = (d: DeviceId) => Number(d.slice(3)) + 1;
const deviceLabel = (d: DeviceId) =>
  d === 'touch' || d === 'kb1' ? 'P1' : d === 'kb2' ? 'P2' : `Pad ${padNumber(d)}`;

function teamLabel({ game, setup }: MatchInfo, team: TeamId): string {
  const who = game.players
    .filter((p) => p.team === team)
    .map((p) => {
      const d = setup.humanDevices[p.id];
      return d ? (soloHuman(setup) ? 'You' : deviceLabel(d)) : 'CPU';
    });
  if (who.length === 1 && who[0] === 'You') return 'You';
  const names = who.every((w) => w === 'CPU') ? 'CPU' : who.join(' + ');
  return `${TEAM_NAMES[team]} (${names})`;
}

const longMatch = (setup: GameSetup) => (setup.match.bestOf ?? 1) > 1;

/** The lines at the top: who's playing and the score, the call, and what just happened. */
export function hudText(m: MatchInfo): string {
  const { match, message } = m.game;
  const st = match.state;
  const near: TeamId = st.teamSide[0] === 'near' ? 0 : 1;
  const far: TeamId = near === 0 ? 1 : 0;
  const games = longMatch(m.setup) ? ` · games ${st.games[near]}–${st.games[far]}` : '';
  return [
    `${teamLabel(m, near)} ${st.score[near]} – ${st.score[far]} ${teamLabel(m, far)}${games}`,
    `Call "${match.scoreCall()}" · ${TEAM_NAMES[st.servingTeam]} serving`,
    message,
    ...(match.finalPoint && !st.over ? ['The next point ends the match'] : []),
  ].join('\n');
}

const moveKeys = (k: Readonly<Binding>) =>
  [k.up, k.left, k.down, k.right].map((code) => keyName(code)).join(' ');

function serveKeys(dev: DeviceId, c: Controls): string {
  if (dev === 'touch') return 'line up, then tap a shot';
  if (isPad(dev)) {
    const b = padButtonNames(c.padKind(dev));
    return `${b.dink} soft · ${b.drive} deep · ${b.lob} lob — stick to move and aim`;
  }
  const k = c.keysOf(dev);
  return (
    `${keyName(k.dink)} soft · ${keyName(k.drive)} deep · ${keyName(k.lob)} lob` +
    ` — ${moveKeys(k)} to move and aim`
  );
}

/** What to do next, for a person whose turn it is; empty when there's nothing to say. */
export function promptText({ game, setup }: MatchInfo, controls: Controls): string {
  const solo = soloHuman(setup);
  const deviceOf = (player: number | null) =>
    player === null ? undefined : setup.humanDevices[player];
  const serving = deviceOf(game.waitingServer());
  if (serving) {
    const who = solo ? 'Your serve' : `${deviceLabel(serving)} to serve`;
    return `${who}: ${serveKeys(serving, controls)}`;
  }
  const receiving = deviceOf(game.waitingReceiver());
  if (receiving) {
    const who = solo ? 'You receive' : `${deviceLabel(receiving)} to receive`;
    return `${who}: move left or right to get ready`;
  }
  if (game.phase === 'inPlay' && game.match.rally().shotsMade <= 2 && humanIds(setup).length)
    return 'Two-bounce rule: let the return and the third shot bounce';
  return '';
}

/** The controls for one device, as rows of (action, key or button). */
function controlRows(dev: DeviceId, c: Controls): [string, string][] {
  if (dev === 'touch')
    return [
      ['Move and aim', 'Left thumb: drag'],
      ['Soft (dink, drop)', 'Dink'],
      ['Hard (drive, smash)', 'Drive'],
      ['High', 'Lob'],
    ];
  if (isPad(dev)) {
    const b = padButtonNames(c.padKind(dev));
    return [
      ['Move and aim', 'Left stick or D-pad'],
      ['Dink / drop', b.dink],
      ['Drive / smash', b.drive],
      ['Lob', b.lob],
      ['Pause', b.pause],
    ];
  }
  const k = c.keysOf(dev);
  return [
    ['Move and aim', moveKeys(k)],
    ['Dink / drop', keyName(k.dink)],
    ['Drive / smash', keyName(k.drive)],
    ['Lob', keyName(k.lob)],
    ['Pause', 'P or Esc'],
  ];
}

/** The controls screen before a match: a card for each person. */
export function readyInfo(m: MatchInfo, controls: Controls, pads: readonly PadInfo[]): ReadyInfo {
  const deviceName = (dev: DeviceId) => {
    if (dev === 'kb1') return 'Player 1 · keyboard';
    if (dev === 'kb2') return 'Player 2 · keyboard';
    const pad = pads.find((p) => `pad${p.index}` === dev);
    return `Gamepad ${padNumber(dev)}${pad ? ` · ${pad.label}` : ''}`;
  };
  return {
    players: humanIds(m.setup).map((id, n) => {
      const dev = m.setup.humanDevices[id]!;
      const device = deviceName(dev);
      return {
        name: `${m.people[id]!.name} · ${dev === 'touch' ? 'You' : soloHuman(m.setup) ? `You (${device})` : device}`,
        team: `${TEAM_NAMES[m.game.players[id]!.team]} team`,
        shirt: cssColor(shirtOf(m.game, id)),
        ring: ringCss(n),
        ringName: RING_COLOR_NAMES[n % RING_COLOR_NAMES.length]!,
        rows: controlRows(dev, controls),
      };
    }),
  };
}

const MPH = 2.23694;

/** The end of a match: who won, and every number worth showing. */
export function resultsInfo({ game, setup, people }: MatchInfo, stats: MatchStats): ResultsInfo {
  const st = game.match.state;
  const w = st.winner ?? 0;
  const l: TeamId = w === 0 ? 1 : 0;
  const names = (t: TeamId) =>
    game.players
      .filter((p) => p.team === t)
      .map((p) => people[p.id]!.name)
      .join(' & ');
  const both = (f: (t: MatchStats['teams'][number]) => number): [number, number] => [
    f(stats.teams[0]),
    f(stats.teams[1]),
  ];
  const headline = () => {
    if (!soloHuman(setup)) return `${names(w)} ${game.players.length > 2 ? 'win' : 'wins'}!`;
    return game.players[humanIds(setup)[0]!]!.team === w ? 'You win!' : 'You lose this one';
  };
  const detail = () => {
    const score = `${st.score[w]}–${st.score[l]}`;
    if (longMatch(setup))
      return `${names(w)} beat ${names(l)}, ${st.games[w]}–${st.games[l]} in games. Last game ${score}.`;
    if (st.score[w] === st.score[l])
      return `${names(w)} and ${names(l)} finished ${score}. The last point decided it.`;
    return `${names(w)} beat ${names(l)}, ${score}.`;
  };
  return {
    headline: headline(),
    detail: detail(),
    teams: ([0, 1] as const).map((t) => ({
      name: names(t),
      color: cssColor(TEAM_COLORS[t]![0]!),
    })),
    rows: [
      { label: 'Points', values: both((t) => t.points) },
      { label: 'Rallies won', values: both((t) => t.rallies) },
      { label: 'Shots', values: both((t) => t.shots) },
      { label: 'Dinks and drops', values: both((t) => t.soft) },
      { label: 'Drives', values: both((t) => t.drives) },
      { label: 'Lobs', values: both((t) => t.lobs) },
      { label: 'Smashes', values: both((t) => t.smashes) },
      { label: 'Perfect timing', values: both((t) => t.perfect) },
      { label: 'Fastest shot', values: both((t) => Math.round(t.fastest * MPH)), unit: ' mph' },
    ],
    facts: [
      { label: 'rallies', value: stats.rallies },
      { label: 'shots in the longest', value: stats.longest },
      { label: 'played', value: Math.max(1, Math.round(game.t / 60)), unit: ' min' },
    ],
  };
}
