import { describe, expect, it } from 'vitest';
import { HAWAIIAN_BIRDS } from '../../src/audio/birds';
import { VENUES } from '../../src/render/venues';
import { LOCATION_LINKS, locationFromUrl, randomLocation } from '../../src/ui/location';
import {
  DEFAULT_SETUP,
  VENUE_CHOICES,
  chooseFormat,
  chooseVenue,
  setupProblems,
  singlesOnly,
} from '../../src/ui/setup';

const at = (href: string) => locationFromUrl(new URL(href, 'https://example.com'));

describe('locations', () => {
  it('LOC-01 a link opens the game at its location: /gym, ?location=gym or #gym', () => {
    expect(at('/pickleball_1226/gym')).toBe('gym');
    expect(at('/pickleball_1226/gym/')).toBe('gym');
    expect(at('/gym/index.html')).toBe('gym');
    expect(at('/Wailupe')).toBe('wailupe');
    expect(at('/pickleball_1226/?location=ronler')).toBe('ronler');
    expect(at('/pickleball_1226/#hawaii')).toBe('tropical');
    expect(at('/gym?location=wailupe')).toBe('wailupe'); // the query wins
    for (const plain of ['/', '/pickleball_1226/', '/pickleball_1226/index.html', '/nowhere'])
      expect(at(plain), plain).toBeNull();
    // Every location has at least its own name as a link, and every link goes somewhere real.
    for (const v of Object.keys(VENUES)) expect(LOCATION_LINKS[v]).toBe(v);
    for (const v of Object.values(LOCATION_LINKS)) expect(Object.keys(VENUES)).toContain(v);
  });

  it('LOC-02 without a link the location is random, each as likely as the others', () => {
    const n = VENUE_CHOICES.length;
    const seen = new Map<string, number>();
    for (let i = 0; i < n * 100; i++) {
      const v = randomLocation(i / (n * 100));
      seen.set(v, (seen.get(v) ?? 0) + 1);
    }
    expect([...seen.keys()].sort()).toEqual(Object.keys(VENUES).sort());
    for (const c of seen.values()) expect(c).toBe(100);
    expect(Object.keys(VENUES)).toContain(randomLocation(1));
  });

  it('SET-11 Wailupe and Ronler Acres are singles only, and setup keeps the two in step', () => {
    expect(VENUE_CHOICES.filter((v) => v.singlesOnly).map((v) => v.value)).toEqual([
      'wailupe',
      'ronler',
    ]);
    const c = { ...DEFAULT_SETUP, slots: [...DEFAULT_SETUP.slots], venue: 'wailupe' as const };
    expect(setupProblems(c)).toEqual([]);
    expect(setupProblems({ ...c, format: 'doubles' })).toHaveLength(1); // can't start
    const a = { ...c } as Parameters<typeof chooseFormat>[0];
    expect(chooseFormat(a, 'doubles')).toMatch(/singles only/);
    expect(a.format).toBe('doubles');
    expect(singlesOnly(a.venue)).toBe(false);
    expect(chooseVenue(a, 'tropical')).toBeNull();
    expect(a.format).toBe('doubles');
    expect(chooseVenue(a, 'ronler')).toMatch(/singles/);
    expect(a.format).toBe('singles');
    expect(setupProblems(a)).toEqual([]);
  });

  it('SND-01 the Hawaiian birds have playable calls, each with its own shape', () => {
    expect(HAWAIIAN_BIRDS.map((b) => b.name)).toEqual([
      'Oʻahu ʻelepaio',
      'ʻApapane',
      'Oʻahu ʻamakihi',
      'Kōlea',
    ]);
    let r = 0.1;
    const rand = () => (r = (r * 7.13 + 0.37) % 1);
    for (const bird of HAWAIIAN_BIRDS)
      for (let i = 0; i < 20; i++) {
        const notes = bird.call(rand);
        expect(notes.length).toBeGreaterThan(1);
        let end = 0;
        for (const n of notes) {
          expect(n.at).toBeGreaterThanOrEqual(0);
          expect(n.length).toBeGreaterThan(0.02);
          expect(n.loud > 0 && n.loud <= 1).toBe(true);
          for (const p of n.pitch) expect(p > 1500 && p < 6000).toBe(true);
          end = Math.max(end, n.at + n.length);
        }
        expect(end).toBeLessThan(4);
      }
  });
});
