/**
 * Hawaiian bird calls for the Wailupe court, as notes to play. They're synthesized imitations,
 * shaped after descriptions of each bird's voice; no recordings are used.
 *
 * All four are native, and live or winter on Oʻahu: Wailupe is one of the last valleys with
 * ʻelepaio.
 */
export interface BirdNote {
  /** Seconds after the call starts. */
  at: number;
  /** Seconds. */
  length: number;
  /** Pitch at the start, middle and end, Hz. */
  pitch: readonly [number, number, number];
  /** 0..1. */
  loud: number;
  /** A fast wobble in pitch: times per second, and how far (Hz). Gives buzzes and trills. */
  wobble?: readonly [number, number];
}

export interface Bird {
  name: string;
  call: (rand: () => number) => BirdNote[];
}

const note = (
  at: number,
  length: number,
  a: number,
  b: number,
  c: number,
  loud = 1,
  wobble?: readonly [number, number],
): BirdNote => ({ at, length, pitch: [a, b, c], loud, ...(wobble ? { wobble } : {}) });

export const HAWAIIAN_BIRDS: readonly Bird[] = [
  {
    // Says its own name: a loud, whistled "e-le-PAI-o", up on the third note and down on the last.
    name: 'Oʻahu ʻelepaio',
    call: (rand) => {
      const k = 0.95 + rand() * 0.1;
      const once = (t: number) => [
        note(t, 0.09, 2300 * k, 2450 * k, 2400 * k, 0.6),
        note(t + 0.13, 0.09, 2500 * k, 2600 * k, 2550 * k, 0.7),
        note(t + 0.26, 0.2, 2700 * k, 3900 * k, 3500 * k, 1),
        note(t + 0.5, 0.17, 3000 * k, 2500 * k, 2000 * k, 0.8),
      ];
      return rand() < 0.5 ? once(0) : [...once(0), ...once(1.05)];
    },
  },
  {
    // A crimson honeycreeper with a rambling song: whistles, clicks and buzzes strung together.
    name: 'ʻApapane',
    call: (rand) => {
      const out: BirdNote[] = [];
      let t = 0;
      const n = 6 + Math.floor(rand() * 5);
      for (let i = 0; i < n; i++) {
        const f = 2400 + rand() * 2400;
        const kind = rand();
        const len = kind < 0.5 ? 0.07 + rand() * 0.08 : 0.16 + rand() * 0.14;
        out.push(
          kind < 0.5
            ? note(t, len, f, f * 1.15, f * 0.9, 0.8)
            : kind < 0.8
              ? note(t, len, f, f * 0.8, f * 1.1, 0.7)
              : note(t, len, f, f, f * 0.95, 0.55, [58, 320]),
        );
        t += len + 0.03 + rand() * 0.07;
      }
      return out;
    },
  },
  {
    // A small green honeycreeper: an even, quick trill on one pitch, louder in the middle.
    name: 'Oʻahu ʻamakihi',
    call: (rand) => {
      const f = 3700 + rand() * 500;
      const n = 11 + Math.floor(rand() * 5);
      return Array.from({ length: n }, (_, i) =>
        note(
          i * 0.075,
          0.05,
          f * 1.06,
          f,
          f * 0.92,
          0.45 + 0.5 * Math.sin((Math.PI * (i + 1)) / (n + 1)),
        ),
      );
    },
  },
  {
    // The Pacific golden plover winters on lawns like this one: a clear, rising "chu-WEET".
    name: 'Kōlea',
    call: (rand) => {
      const k = 0.96 + rand() * 0.08;
      return [
        note(0, 0.12, 2050 * k, 2000 * k, 2100 * k, 0.7),
        note(0.15, 0.24, 2100 * k, 2700 * k, 3250 * k, 1),
      ];
    },
  },
];
