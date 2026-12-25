import { describe, expect, it } from 'vitest';
import {
  BOB,
  type Chosen,
  NAME_MAX,
  NAME_SLOTS,
  RANDOM_NAMES,
  bobAt,
  cleanName,
  genderAt,
  lookIndex,
  nameAt,
  suggest,
} from '../../src/ui/names';
import { parseSettings } from '../../src/ui/settings';
import { DEFAULT_SETUP, type SetupChoices } from '../../src/ui/setup';

const cpu = 'cpu-medium';
const nothing: Chosen = { names: ['', '', '', ''], genders: ['', '', '', ''] };
const setup = (over: Partial<SetupChoices>): SetupChoices => ({
  ...DEFAULT_SETUP,
  venue: 'wailupe',
  ...over,
});
let r = 0.13;
const random = () => (r = (r * 9.7 + 0.31) % 1);

describe('names and genders', () => {
  it('NAM-01 random names suit the gender, never repeat in a match, and differ between visits', () => {
    const both = RANDOM_NAMES.female.filter((n) => RANDOM_NAMES.male.includes(n));
    expect(both).toEqual([]);
    const visits = new Set<string>();
    const seen = { male: 0, female: 0 };
    for (let i = 0; i < 100; i++) {
      const s = suggest(random);
      expect(new Set([...s.names.female, ...s.names.male]).size).toBe(NAME_SLOTS * 2);
      for (let p = 0; p < NAME_SLOTS; p++) {
        const gender = genderAt(setup({}), nothing, s, p);
        seen[gender]++;
        expect(RANDOM_NAMES[gender]).toContain(nameAt(setup({}), nothing, s, p));
      }
      visits.add(JSON.stringify(s));
    }
    expect(visits.size).toBeGreaterThan(90);
    expect(Math.min(seen.male, seen.female)).toBeGreaterThan(120); // both, about equally
    expect(suggest(() => 1).names.male.every(Boolean)).toBe(true); // the very end of the range
  });

  it('NAM-02 choosing a gender changes a random name to match, and leaves a typed one alone', () => {
    const s = suggest(random);
    for (const gender of ['male', 'female'] as const) {
      const chosen: Chosen = { names: ['', 'Sky', '', ''], genders: [gender, gender, '', ''] };
      expect(genderAt(setup({}), chosen, s, 0)).toBe(gender);
      expect(nameAt(setup({}), chosen, s, 0)).toBe(s.names[gender][0]);
      expect(nameAt(setup({}), chosen, s, 1)).toBe('Sky');
    }
  });

  it('NAM-03 names and genders are tidied and saved; broken ones fall back to random', () => {
    expect(cleanName('  Dan   S ')).toBe('Dan S');
    expect(cleanName('x'.repeat(50))).toHaveLength(NAME_MAX);
    expect(cleanName('   ')).toBe('');
    const names = (v: unknown) => parseSettings(JSON.stringify({ names: v })).names;
    expect(names(['Dan', '', ' Mo ', 7])).toEqual(['Dan', '', 'Mo', '']);
    expect(names('Dan')).toEqual(['', '', '', '']);
    const genders = (v: unknown) => parseSettings(JSON.stringify({ genders: v })).genders;
    expect(genders(['female', 'robot', 3, 'male'])).toEqual(['female', '', '', 'male']);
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
      const c = { ...nothing, ...over };
      return [nameAt(gym, c, s, 1), genderAt(gym, c, s, 1)];
    };
    expect(who({})).toEqual([BOB, 'male']);
    expect(who({ names: ['', 'Al', '', ''] })).toEqual(['Al', 'male']);
    expect(who({ genders: ['', 'female', '', ''] })).toEqual([s.names.female[1], 'female']);
    expect([...RANDOM_NAMES.male, ...RANDOM_NAMES.female]).not.toContain(BOB); // just the one
  });

  it('NAM-05 people take player 1 or 2’s look from Options; computer players have their own', () => {
    const c = setup({ format: 'doubles', slots: ['kb2', cpu, 'kb1', cpu] });
    expect([0, 1, 2, 3].map((i) => lookIndex(c, i))).toEqual([1, null, 0, null]);
    const pads = setup({ format: 'doubles', slots: ['pad0', 'pad1', cpu, cpu] });
    expect([0, 1].map((i) => lookIndex(pads, i))).toEqual([0, 1]);
  });
});
