import { describe, expect, it } from 'vitest';
import {
  BOB,
  type Chosen,
  JONES_FARM_PEOPLE,
  KINDS,
  NAME_LISTS,
  NAME_MAX,
  NAME_SLOTS,
  RANDOM_NAMES,
  WAILUPE_PEOPLE,
  bobAt,
  cleanName,
  hasOwnPeople,
  lookIndex,
  personAt,
  reshufflePeople,
  suggest,
} from '../../src/ui/names';
import { parseSettings } from '../../src/ui/settings';
import { DEFAULT_SETUP, type SetupChoices, type VenueId } from '../../src/ui/setup';

const cpu = 'cpu-medium';
const nothing: Chosen = { names: ['', '', '', ''], genders: ['', '', '', ''] };
const setup = (over: Partial<SetupChoices>): SetupChoices => ({
  ...DEFAULT_SETUP,
  venue: 'tropical',
  ...over,
});
let r = 0.13;
const random = () => (r = (r * 9.7 + 0.31) % 1);

describe('names and genders', () => {
  it('NAM-01 random players are adults with names to suit, never repeated in a match, different each visit', () => {
    const all = Object.values(RANDOM_NAMES).flat();
    expect(new Set(all).size).toBe(all.length);
    const visits = new Set<string>();
    const seen = { male: 0, female: 0 };
    for (let i = 0; i < 100; i++) {
      const s = suggest(random);
      for (const venue of ['tropical', 'gym'] as const) {
        const people = [0, 1, 2, 3].map((p) => personAt(setup({ venue }), nothing, s, p));
        expect(new Set(people.map((p) => p.name)).size).toBe(NAME_SLOTS);
        for (const { name, kind } of people) {
          expect(['male', 'female']).toContain(kind); // children and older people by choice
          if (venue === 'tropical') seen[kind as 'male' | 'female']++;
          if (name !== BOB) expect(RANDOM_NAMES[NAME_LISTS[kind]]).toContain(name);
        }
      }
      visits.add(JSON.stringify(s));
    }
    expect(visits.size).toBeGreaterThan(90);
    expect(Math.min(seen.male, seen.female)).toBeGreaterThan(120); // both, about equally
    expect(suggest(() => 1).names.male.every(Boolean)).toBe(true); // the very end of the range
  });

  it('NAM-02 choosing man, woman, boy, girl, older man or older woman changes a random name to match, not a typed one', () => {
    expect(KINDS.map((k) => k.label)).toEqual([
      'Man',
      'Woman',
      'Boy',
      'Girl',
      'Older man',
      'Older woman',
    ]);
    const s = suggest(random);
    for (const { value } of KINDS) {
      const chosen: Chosen = { names: ['', 'Sky', '', ''], genders: [value, value, '', ''] };
      const first = personAt(setup({}), chosen, s, 0);
      expect(first.kind).toBe(value);
      expect(RANDOM_NAMES[NAME_LISTS[value]]).toContain(first.name);
      expect(personAt(setup({}), chosen, s, 1)).toEqual({ name: 'Sky', kind: value });
    }
  });

  it('NAM-06 at Jones Farm the four are always Brian, Dan, Prathamesh and Joe, all men, in any order', () => {
    const orders = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const s = suggest(random);
      const c = setup({ venue: 'jones-farm', format: 'doubles' });
      const people = [0, 1, 2, 3].map((p) => personAt(c, nothing, s, p));
      expect(people.map((p) => p.name).sort()).toEqual(['Brian', 'Dan', 'Joe', 'Prathamesh']);
      expect(people.every((p) => p.kind === 'male')).toBe(true);
      orders.add(people.map((p) => p.name).join());
      // Someone who types one of their names swaps places, so nobody appears twice.
      const typed = { ...nothing, names: ['dan', '', '', ''] };
      const names = [0, 1, 2, 3].map((p) => personAt(c, typed, s, p).name.toLowerCase());
      expect(names.sort()).toEqual(['brian', 'dan', 'joe', 'prathamesh']);
    }
    expect(orders.size).toBeGreaterThan(10);
    expect(JONES_FARM_PEOPLE).toHaveLength(4);
  });

  it('NAM-07 at Wailupe a random four of the regulars turn up, each the right age', () => {
    expect(WAILUPE_PEOPLE).toHaveLength(16);
    const kinds = Object.fromEntries(WAILUPE_PEOPLE.map((p) => [p.name, p.kind]));
    expect(kinds).toMatchObject({
      Bronson: 'male',
      'Uncle Carl': 'older-man',
      'Auntie Dorraine': 'older-woman',
      Kalena: 'female',
      Judith: 'girl',
      Zach: 'older-man',
    });
    const met = new Set<string>();
    let shuffled = 0;
    const c = setup({ venue: 'wailupe' });
    for (let i = 0; i < 200; i++) {
      const s = suggest(random);
      const people = [0, 1, 2, 3].map((p) => personAt(c, nothing, s, p));
      expect(new Set(people.map((p) => p.name)).size).toBe(4);
      for (const p of people) {
        expect(p.kind).toBe(kinds[p.name]);
        met.add(p.name);
      }
      // Renaming someone doesn't change who they are.
      const pat = personAt(c, { ...nothing, names: ['Pat', '', '', ''] }, s, 0);
      expect(pat).toEqual({ name: 'Pat', kind: people[0]!.kind });
      // A new line-up for them, and nobody else changes.
      const names = JSON.stringify([s.names, s.kinds]);
      const before = s.wailupe;
      reshufflePeople(s, random);
      if (JSON.stringify(before) !== JSON.stringify(s.wailupe)) shuffled++;
      expect(JSON.stringify([s.names, s.kinds])).toBe(names);
    }
    expect(met.size).toBe(16);
    expect(shuffled).toBeGreaterThan(150);
    expect(
      ['gym', 'tropical', 'wailupe', 'jones-farm'].map((v) => hasOwnPeople(v as VenueId)),
    ).toEqual([false, false, true, true]);
    for (const p of [...WAILUPE_PEOPLE, ...JONES_FARM_PEOPLE])
      expect(cleanName(p.name)).toBe(p.name); // they all fit
  });

  it('NAM-03 names and genders are tidied and saved; broken ones fall back to random', () => {
    expect(cleanName('  Dan   S ')).toBe('Dan S');
    expect(cleanName('x'.repeat(50))).toHaveLength(NAME_MAX);
    expect(cleanName('   ')).toBe('');
    const names = (v: unknown) => parseSettings(JSON.stringify({ names: v })).names;
    expect(names(['Dan', '', ' Mo ', 7])).toEqual(['Dan', '', 'Mo', '']);
    expect(names('Dan')).toEqual(['', '', '', '']);
    const genders = (v: unknown) => parseSettings(JSON.stringify({ genders: v })).genders;
    expect(genders(['older-man', 'robot', 3, 'male'])).toEqual(['older-man', '', '', 'male']);
    expect(genders(null)).toEqual(['', '', '', '']);
  });

  it('NAM-04 Bob is the suggestion for one computer player at the gym, and can be changed', () => {
    const at = (slots: SetupChoices['slots'], format: SetupChoices['format']) =>
      bobAt(setup({ format, slots, venue: 'gym' }));
    expect(at(['kb1', cpu, cpu, cpu], 'singles')).toBe(1);
    expect(at([cpu, 'kb1', cpu, cpu], 'singles')).toBe(0);
    expect(at([cpu, cpu, cpu, cpu], 'singles')).toBe(1);
    expect(at(['kb1', 'kb2', cpu, cpu], 'singles')).toBeNull(); // never a person
    expect(at(['kb1', cpu, cpu, cpu], 'doubles')).toBe(2); // an opponent
    expect(at(['kb1', cpu, 'kb2', 'pad0'], 'doubles')).toBe(1); // only a partner is left
    for (const venue of ['tropical', 'wailupe', 'jones-farm'] as const)
      expect(bobAt(setup({ venue }))).toBeNull();

    const s = suggest(random);
    const gym = setup({ venue: 'gym', format: 'singles' });
    const who = (over: Partial<Chosen>) => {
      const p = personAt(gym, { ...nothing, ...over }, s, 1);
      return [p.name, p.kind];
    };
    expect(who({})).toEqual([BOB, 'male']);
    expect(who({ names: ['', 'Al', '', ''] })).toEqual(['Al', 'male']);
    expect(who({ genders: ['', 'female', '', ''] })).toEqual([s.names.female[1], 'female']);
    expect([...Object.values(RANDOM_NAMES).flat()]).not.toContain(BOB); // just the one
  });

  it('NAM-05 people take player 1 or 2’s look from Options; computer players have their own', () => {
    const c = setup({ format: 'doubles', slots: ['kb2', cpu, 'kb1', cpu] });
    expect([0, 1, 2, 3].map((i) => lookIndex(c, i))).toEqual([1, null, 0, null]);
    const pads = setup({ format: 'doubles', slots: ['pad0', 'pad1', cpu, cpu] });
    expect([0, 1].map((i) => lookIndex(pads, i))).toEqual([0, 1]);
  });
});
