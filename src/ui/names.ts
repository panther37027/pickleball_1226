/**
 * Who's who: a man or woman with a random name for each position, or that location's own people,
 * unless someone has chosen otherwise. Pure logic, so it can be tested.
 */
import { type SetupChoices, buildGameSetup, positions } from './setup';

/** Who a player can be, as saved in settings, with the label in Match setup. */
export const KINDS = [
  { value: 'male', label: 'Man' },
  { value: 'female', label: 'Woman' },
  { value: 'boy', label: 'Boy' },
  { value: 'girl', label: 'Girl' },
  { value: 'older-man', label: 'Older man' },
  { value: 'older-woman', label: 'Older woman' },
] as const;
export type Kind = (typeof KINDS)[number]['value'];
export const isKind = (v: unknown): v is Kind => KINDS.some((k) => k.value === v);

export interface Person {
  name: string;
  kind: Kind;
}

type NameList = 'female' | 'male' | 'olderFemale' | 'olderMale';
/** Where each kind's random names come from. */
export const NAME_LISTS: Readonly<Record<Kind, NameList>> = {
  male: 'male',
  boy: 'male',
  female: 'female',
  girl: 'female',
  'older-man': 'olderMale',
  'older-woman': 'olderFemale',
};

export const RANDOM_NAMES: Readonly<Record<NameList, readonly string[]>> = {
  olderFemale: ['Agnes', 'Beatrice', 'Dolores', 'Edith', 'Florence', 'Harriet', 'Mabel', 'Ruth'],
  olderMale: ['Albert', 'Clarence', 'Ernest', 'Frank', 'Harold', 'Norman', 'Stanley', 'Walter'],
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

/** The regulars at Intel Jones Farm, all four of them in a random order. */
export const JONES_FARM_PEOPLE: readonly Person[] = ['Brian', 'Dan', 'Prathamesh', 'Joe'].map(
  (name) => ({ name, kind: 'male' }),
);
/** The regulars at Wailupe: a random few turn up. */
export const WAILUPE_PEOPLE: readonly Person[] = [
  { name: 'Bob', kind: 'male' },
  { name: 'Bronson', kind: 'male' },
  { name: 'Uncle Carl', kind: 'older-man' },
  { name: 'Auntie Dorraine', kind: 'older-woman' },
  { name: 'Kalena', kind: 'female' },
  { name: 'Kedge', kind: 'male' },
  { name: 'Judith', kind: 'girl' },
  { name: 'Daisy', kind: 'girl' },
  { name: 'Auntie Libby', kind: 'older-woman' },
  { name: 'Auntie Lorena', kind: 'older-woman' },
  { name: 'Noe', kind: 'female' },
  { name: 'Sabrina', kind: 'female' },
  { name: 'Uncle Stacey', kind: 'older-man' },
  { name: 'Taipo', kind: 'older-woman' },
  { name: 'Tracey', kind: 'female' },
  { name: 'Zach', kind: 'older-man' },
];

export const NAME_MAX = 18;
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
  /** Adults: everywhere but the locations with people of their own. */
  kinds: ('male' | 'female')[];
  names: Record<NameList, string[]>;
  jonesFarm: Person[];
  wailupe: Person[];
}

/** What people have chosen, by position ('' = take the suggestion). */
export interface Chosen {
  names: readonly string[];
  genders: readonly (Kind | '')[];
}

/** Locations with their own people: names and kinds chosen elsewhere don't carry over to them. */
export const hasOwnPeople = (venue: SetupChoices['venue']): boolean =>
  venue === 'jones-farm' || venue === 'wailupe';

/** Who a location suggests for a position. */
function suggested(c: SetupChoices, chosen: Chosen, s: Suggestions, i: number): Person {
  const cast = c.venue === 'jones-farm' ? s.jonesFarm : c.venue === 'wailupe' ? s.wailupe : null;
  if (cast) {
    // If someone has typed this person's name for themselves, they've swapped places.
    const typed = chosen.names.findIndex((n) => n.toLowerCase() === cast[i]!.name.toLowerCase());
    return cast[typed >= 0 && typed !== i && typed < positions(c).length ? typed : i]!;
  }
  if (bobAt(c) === i) return { name: BOB, kind: 'male' };
  return { name: s.names[s.kinds[i]!][i]!, kind: s.kinds[i]! };
}

/** Who plays position `i`. */
export function personAt(c: SetupChoices, chosen: Chosen, s: Suggestions, i: number): Person {
  const who = suggested(c, chosen, s, i);
  const kind = chosen.genders[i] || who.kind;
  // Someone changed into another kind of person gets a name to match.
  const name = kind === who.kind ? who.name : s.names[NAME_LISTS[kind]][i]!;
  return { name: chosen.names[i] || name, kind };
}

/** A new random line-up for the locations with their own people; everyone else stays as they were. */
export function reshufflePeople(s: Suggestions, random: () => number): void {
  const { jonesFarm, wailupe } = suggest(random);
  s.jonesFarm = jonesFarm;
  s.wailupe = wailupe;
}

/** Random adults with names set aside for each position, none repeated, and each location's people. */
export function suggest(random: () => number): Suggestions {
  const draw = <T>(list: readonly T[]) => {
    const left = [...list];
    return Array.from(
      { length: NAME_SLOTS },
      () => left.splice(Math.min(left.length - 1, Math.floor(random() * left.length)), 1)[0]!,
    );
  };
  return {
    kinds: Array.from({ length: NAME_SLOTS }, () => (random() < 0.5 ? 'female' : 'male')),
    names: {
      female: draw(RANDOM_NAMES.female),
      male: draw(RANDOM_NAMES.male),
      olderFemale: draw(RANDOM_NAMES.olderFemale),
      olderMale: draw(RANDOM_NAMES.olderMale),
    },
    jonesFarm: draw(JONES_FARM_PEOPLE),
    wailupe: draw(WAILUPE_PEOPLE),
  };
}
