/**
 * Who's who: a random gender for each position and a random name to go with it, unless someone
 * has chosen their own. Pure logic, so it can be tested.
 */
import type { BodyId } from '../render/assets';
import { type SetupChoices, buildGameSetup, positions } from './setup';

type Body = BodyId;

export const RANDOM_NAMES: Readonly<Record<Body, readonly string[]>> = {
  female: [
    'Ava',
    'Bella',
    'Carmen',
    'Daisy',
    'Elena',
    'Fiona',
    'Grace',
    'Hana',
    'Iris',
    'Jade',
    'Kiara',
    'Leilani',
    'Maya',
    'Nora',
    'Olivia',
    'Priya',
    'Rosa',
    'Sofia',
    'Tessa',
    'Zoe',
  ],
  male: [
    'Aaron',
    'Ben',
    'Carlos',
    'Diego',
    'Ethan',
    'Felix',
    'George',
    'Hugo',
    'Ivan',
    'Jamal',
    'Kai',
    'Leo',
    'Marcus',
    'Nate',
    'Omar',
    'Pedro',
    'Raj',
    'Sam',
    'Theo',
    'Victor',
  ],
};

export const NAME_MAX = 14;
/** Positions that can have a name: four, as in doubles. */
export const NAME_SLOTS = 4;

/** What was typed, tidied: single spaces, not too long. Empty means "use the random name". */
export const cleanName = (raw: string): string =>
  [...raw.replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('').trim();

/** Whose look (player 1's or player 2's, from Options) a position uses, or null for a CPU. */
export function lookIndex(c: SetupChoices, position: number): 0 | 1 | null {
  const devices = buildGameSetup(c).humanDevices;
  const dev = devices[position];
  if (!dev) return null;
  if (dev === 'kb1') return 0;
  if (dev === 'kb2') return 1;
  return (Object.keys(devices).indexOf(String(position)) % 2) as 0 | 1;
}

/**
 * Bob, a man, is the suggestion for one computer player at the gym (an opponent if there is one).
 * Only a default: his name and gender can be changed like anyone's. Null where he isn't.
 */
export const BOB = 'Bob';
export function bobAt(c: SetupChoices): number | null {
  if (c.venue !== 'gym') return null;
  const all = positions(c);
  const team = (i: number) => Math.floor((i * 2) / all.length);
  const isCpu = (i: number) => all[i]!.startsWith('cpu-');
  const person = all.findIndex((_, i) => !isCpu(i));
  const cpus = all.map((_, i) => i).filter(isCpu);
  return cpus.find((i) => team(i) !== team(Math.max(0, person))) ?? cpus[0] ?? null;
}

/** One visit's random suggestions for each position, used where nothing has been chosen. */
export interface Suggestions {
  genders: Body[];
  names: Record<Body, string[]>;
}

/** What people have chosen, by position ('' = take the suggestion). */
export interface Chosen {
  names: readonly string[];
  genders: readonly (Body | '')[];
}

export const genderAt = (c: SetupChoices, chosen: Chosen, s: Suggestions, i: number): Body =>
  chosen.genders[i] || (bobAt(c) === i ? 'male' : s.genders[i]!);

export function nameAt(c: SetupChoices, chosen: Chosen, s: Suggestions, i: number): string {
  if (chosen.names[i]) return chosen.names[i];
  const gender = genderAt(c, chosen, s, i);
  return bobAt(c) === i && gender === 'male' ? BOB : s.names[gender][i]!;
}

/** Random genders, and a male and a female name set aside for each position, none repeated. */
export function suggest(random: () => number): Suggestions {
  const draw = (list: readonly string[]) => {
    const left = [...list];
    return Array.from(
      { length: NAME_SLOTS },
      () => left.splice(Math.min(left.length - 1, Math.floor(random() * left.length)), 1)[0]!,
    );
  };
  return {
    genders: Array.from({ length: NAME_SLOTS }, () => (random() < 0.5 ? 'female' : 'male')),
    names: { female: draw(RANDOM_NAMES.female), male: draw(RANDOM_NAMES.male) },
  };
}
