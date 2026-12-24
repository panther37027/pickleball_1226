/**
 * Match setup: who plays each position, and how that becomes a game config.
 * Pure logic (no DOM) so it can be tested.
 */
import type { DeviceId } from '../input/devices';
import type { CameraMode } from '../render/cameraMath';
import type { Difficulty } from '../sim/ai';
import type { Slot } from '../sim/game';
import type { MatchConfig } from '../sim/rules';

/** Team names, and each team's shirt colours (first player, second player in doubles). */
export const TEAM_NAMES = ['Red', 'Blue'] as const;
export const TEAM_COLORS: readonly (readonly [number, number])[] = [
  [0xd7263d, 0xf5c518], // red, yellow
  [0x1f6fd1, 0x2fa84f], // blue, green
];
/** Labels for each position on the setup screen. */
export const SLOT_NAMES_SINGLES = ['Red', 'Blue'];
export const SLOT_NAMES_DOUBLES = [
  'Red team · red shirt',
  'Red team · yellow shirt',
  'Blue team · blue shirt',
  'Blue team · green shirt',
];

/** What sits in a player position: a person on a device, or the CPU at a level. */
export type SlotChoice = DeviceId | `cpu-${Difficulty}`;

export const SLOT_CHOICES: readonly { value: SlotChoice; label: string }[] = [
  { value: 'kb1', label: 'Player 1 (keyboard)' },
  { value: 'kb2', label: 'Player 2 (keyboard)' },
  { value: 'pad0', label: 'Gamepad 1' },
  { value: 'pad1', label: 'Gamepad 2' },
  { value: 'pad2', label: 'Gamepad 3' },
  { value: 'pad3', label: 'Gamepad 4' },
  { value: 'cpu-easy', label: 'CPU · Easy' },
  { value: 'cpu-medium', label: 'CPU · Medium' },
  { value: 'cpu-hard', label: 'CPU · Hard' },
];

export type VenueId = 'gym' | 'tropical' | 'wailupe' | 'jones-farm';
export const VENUE_CHOICES: readonly { value: VenueId; label: string }[] = [
  { value: 'gym', label: 'Hillside Gymnasium' },
  { value: 'tropical', label: 'Tropical resort' },
  { value: 'wailupe', label: 'Wailupe Valley' },
  { value: 'jones-farm', label: 'Intel Jones Farm' },
];

export interface SetupChoices {
  format: 'singles' | 'doubles';
  /** Singles: [red, blue]. Doubles: [red team A, red team B, blue team A, blue team B]. */
  slots: SlotChoice[];
  scoring: MatchConfig['scoring'];
  pointsToWin: 11 | 15 | 21;
  bestOf: 1 | 3;
  venue: VenueId;
}

export const DEFAULT_SETUP: Readonly<SetupChoices> = {
  format: 'singles',
  slots: ['kb1', 'cpu-medium', 'cpu-medium', 'cpu-medium'],
  scoring: 'sideout',
  pointsToWin: 11,
  bestOf: 1,
  venue: 'gym',
};

export interface GameSetup {
  slots: Slot[];
  /** Player id → device for each human. */
  humanDevices: Partial<Record<number, DeviceId>>;
  match: Partial<MatchConfig>;
  /** Camera to start with: side view when people face each other on one screen. */
  camera: CameraMode | null;
  venue: VenueId;
}

/** The positions in play for this format: 2 for singles, 4 for doubles. */
export const positions = (c: SetupChoices): SlotChoice[] =>
  c.format === 'singles' ? [c.slots[0]!, c.slots[1]!] : c.slots.slice(0, 4);

/** Problems that stop the match from starting (empty = fine). */
export function setupProblems(c: SetupChoices): string[] {
  const problems: string[] = [];
  const used = new Map<string, number>();
  for (const s of positions(c)) {
    if (s.startsWith('cpu-')) continue;
    used.set(s, (used.get(s) ?? 0) + 1);
  }
  for (const [dev, n] of used) {
    if (n > 1)
      problems.push(
        `${SLOT_CHOICES.find((x) => x.value === dev)?.label ?? dev} is picked for ${n} players`,
      );
  }
  return problems;
}

export function buildGameSetup(c: SetupChoices): GameSetup {
  const slots: Slot[] = [];
  const humanDevices: Partial<Record<number, DeviceId>> = {};
  positions(c).forEach((choice, id) => {
    if (choice.startsWith('cpu-')) {
      slots.push({ kind: 'cpu', difficulty: choice.slice(4) as Difficulty });
    } else {
      slots.push({ kind: 'human' });
      humanDevices[id] = choice as DeviceId;
    }
  });
  const perTeam = c.format === 'singles' ? 1 : 2;
  const humansOnTeam = (team: number) =>
    slots.slice(team * perTeam, team * perTeam + perTeam).some((s) => s.kind === 'human');
  const versus = humansOnTeam(0) && humansOnTeam(1);
  return {
    slots,
    humanDevices,
    match: { scoring: c.scoring, pointsToWin: c.pointsToWin, bestOf: c.bestOf },
    camera: versus ? 'broadcast' : null,
    venue: c.venue,
  };
}
