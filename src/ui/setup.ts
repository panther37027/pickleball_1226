/**
 * Match setup: who plays each position, and how that becomes a game config.
 * Pure logic (no DOM) so it can be tested.
 */
import type { DeviceId } from '../input/devices';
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

/** The same with the team's name left off, for inside its box. */
export const SHIRT_NAMES = ['Red shirt', 'Yellow shirt', 'Blue shirt', 'Green shirt'] as const;

export const SCORING_CHOICES = [
  { value: 'sideout', label: 'Side-out (classic)' },
  { value: 'rally', label: 'Rally (every rally scores)' },
] as const;
export const POINTS_CHOICES = [
  { value: 5, label: '5 points' },
  { value: 11, label: '11 points' },
  { value: 15, label: '15 points' },
] as const;
export const MATCH_CHOICES = [
  { value: 1, label: '1 game' },
  { value: 3, label: 'Best of 3' },
] as const;
/** The match options in a few words, for when they're folded away. */
export const matchSummary = (c: Pick<SetupChoices, 'scoring' | 'pointsToWin' | 'bestOf'>): string =>
  [
    `${c.pointsToWin} points`,
    c.scoring === 'rally' ? 'rally scoring' : 'side-out scoring',
    c.bestOf === 3 ? 'best of 3' : '1 game',
  ].join(' · ');

/** What sits in a player position: a person on a device, or the CPU at a level. */
export type SlotChoice = DeviceId | `cpu-${Difficulty}`;

const CPU_CHOICES: readonly { value: SlotChoice; label: string }[] = [
  { value: 'cpu-easy', label: 'CPU · Easy' },
  { value: 'cpu-medium', label: 'CPU · Medium' },
  { value: 'cpu-hard', label: 'CPU · Hard' },
];
/** On a phone or tablet: one person, and the computer. */
export const TOUCH_SLOT_CHOICES: readonly { value: SlotChoice; label: string }[] = [
  { value: 'touch', label: 'You' },
  ...CPU_CHOICES,
];
export const SLOT_CHOICES: readonly { value: SlotChoice; label: string }[] = [
  { value: 'kb1', label: 'Player 1 (keyboard)' },
  { value: 'kb2', label: 'Player 2 (keyboard)' },
  { value: 'pad0', label: 'Gamepad 1' },
  { value: 'pad1', label: 'Gamepad 2' },
  { value: 'pad2', label: 'Gamepad 3' },
  { value: 'pad3', label: 'Gamepad 4' },
  ...CPU_CHOICES,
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
  pointsToWin: 5 | 11 | 15;
  bestOf: 1 | 3;
  venue: VenueId;
}

export const DEFAULT_SETUP: Readonly<SetupChoices> = {
  format: 'doubles',
  slots: ['kb1', 'cpu-medium', 'cpu-medium', 'cpu-medium'],
  scoring: 'sideout',
  pointsToWin: 11,
  bestOf: 1,
  venue: 'gym',
};

/** What Match setup starts with. On a phone or tablet the one person plays by touch. */
export const firstSetup = (touch: boolean): SetupChoices => ({
  ...DEFAULT_SETUP,
  slots: touch ? ['touch', ...DEFAULT_SETUP.slots.slice(1)] : [...DEFAULT_SETUP.slots],
});

/** Put someone in a position. The touch player can only be in one: they change places. */
export function pickSlot(c: SetupChoices, i: number, choice: SlotChoice): void {
  if (choice === 'touch') {
    const was = c.slots.indexOf('touch');
    if (was >= 0) c.slots[was] = c.slots[i]!;
  }
  c.slots[i] = choice;
}

/** Singles or doubles. The touch player keeps their team, and is never left out. */
export function pickFormat(c: SetupChoices, format: SetupChoices['format']): void {
  c.format = format;
  const at = c.slots.indexOf('touch');
  if (format === 'singles' && at > 1) {
    c.slots[at] = c.slots[1]!;
    c.slots[1] = 'touch';
  }
}

export interface GameSetup {
  slots: Slot[];
  /** Player id → device for each human. */
  humanDevices: Partial<Record<number, DeviceId>>;
  match: Partial<MatchConfig>;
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
  return {
    slots,
    humanDevices,
    match: { scoring: c.scoring, pointsToWin: c.pointsToWin, bestOf: c.bestOf },
    venue: c.venue,
  };
}
