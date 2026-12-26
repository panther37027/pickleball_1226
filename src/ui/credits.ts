/**
 * Who made what, shown on the Credits screen. Keep this in step with ASSETS.md: everything there
 * from someone else belongs here too (tests/unit/assets.test.ts checks the authors), and CC BY
 * work must stay for as long as it's used.
 */
export interface Credit {
  what: string;
  who: string;
  /** Where it came from. */
  url?: string;
  licence?: string;
  note?: string;
}

/** The game itself. */
export const MADE_BY = 'Claude and Dan';

export const CREDITS: readonly Credit[] = [
  {
    what: 'Paddle hits, from “Pickleball Lincoln Nebraska”',
    who: 'bmccoy2',
    url: 'https://freesound.org/s/477653',
    licence: 'CC BY 4.0',
    note: 'cut, filtered and normalised',
  },
  {
    what: 'Soft hits, from “Ping pong ball hit”',
    who: 'michorvath',
    url: 'https://freesound.org/s/269718',
    licence: 'CC0',
  },
  {
    what: 'Character models, animations, and beach palms and plants',
    who: 'Quaternius',
    url: 'https://quaternius.com',
    licence: 'CC0',
  },
  {
    what: 'The mountains around Wailupe, from 3D Elevation Program data',
    who: 'U.S. Geological Survey',
    url: 'https://www.usgs.gov/3d-elevation-program',
    licence: 'public domain',
  },
  {
    what: 'Swings modelled on the 3DTennisDS tennis motion capture dataset, obtained from tennisdb.cs.pollub.pl',
    who: 'Lublin University of Technology',
    url: 'https://tennisdb.cs.pollub.pl',
    note: 'measured for reference; no recordings are included',
  },
  { what: '3D engine', who: 'three.js authors', url: 'https://threejs.org', licence: 'MIT' },
];

export const LICENCE_URLS: Readonly<Record<string, string>> = {
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
};
