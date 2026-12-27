import { describe, expect, it } from 'vitest';
import { BUILDS } from '../../src/render/age';
import { MODEL_HAIR_COLORS } from '../../src/render/figure';
import { CPU_SKINS, SKINS } from '../../src/render/skin';
import { serveHeight, modelLook } from '../../src/ui/looks';
import { KINDS } from '../../src/ui/names';

describe('how players look', () => {
  it('CHR-15 people look as picked in Options, whoever they are; bald if they like', () => {
    const picked = { skin: 4, hair: -1, hairColor: 2 };
    const look = modelLook({
      id: 0,
      kind: 'girl',
      shirt: 0xd7263d,
      team: 0xd7263d,
      picked,
      firstSkin: 0,
    });
    expect(look).toMatchObject({
      body: 'female',
      build: 'girl',
      shirt: 0xd7263d,
      skin: SKINS[4]!.color,
      hair: null,
      hairColor: MODEL_HAIR_COLORS[2],
    });
  });

  it('CHR-17 Bob always has the same skin tone, a white shirt, a blue cap, shorts in his team’s colour, and no beard', () => {
    const channels = (color: number) => [16, 8, 0].map((s) => (color >> s) & 255);
    const skins = new Set<number>();
    for (const team of [0xd7263d, 0x2456b0])
      for (const id of [0, 1, 2, 3]) {
        const look = modelLook({
          id,
          kind: 'older-man',
          shirt: 0x2fa84f, // whichever of the team's two
          team,
          picked: null,
          firstSkin: id % 3,
          bob: true,
        });
        expect(look).toMatchObject({ body: 'male', build: 'bob', shorts: team, beard: false });
        skins.add(look.skin);
        expect(look.trousers).toBeFalsy();
        expect(look.glasses).toBeFalsy();
        expect(Math.min(...channels(look.shirt))).toBeGreaterThan(220);
        const [r, g, b] = channels(look.cap!);
        expect(b).toBeGreaterThan(Math.max(r!, g!) * 1.5);
      }
    expect([...skins]).toEqual([SKINS[2]!.color]);
  });

  it('CHR-20 only children hold the ball lower to serve, and lower for their size than adults', () => {
    for (const { value: kind } of KINDS) {
      const child = kind === 'boy' || kind === 'girl';
      if (child) expect(serveHeight(kind), kind).toBeLessThan(BUILDS[kind].scale * 0.9);
      else expect(serveHeight(kind), kind).toBe(1);
      expect(serveHeight(kind), kind).toBeGreaterThan(0.55); // not down at their knees
    }
  });

  it('CHR-16 computers each get a skin tone of their own, hair to suit, and their team’s colour on their legs; older ones go grey', () => {
    const four = (kind: (typeof KINDS)[number]['value']) =>
      [0, 1, 2, 3].map((id) =>
        modelLook({ id, kind, shirt: 1, team: 0x1f6fd1, picked: null, firstSkin: 2 }),
      );
    for (const { value: kind } of KINDS) {
      const looks = four(kind);
      expect(new Set(looks.map((l) => l.skin)).size, kind).toBe(Math.min(4, CPU_SKINS));
      const older = kind.startsWith('older');
      for (const l of looks) {
        expect(l.body, kind).toBe(/^(male|boy|older-man)$/.test(kind) ? 'male' : 'female');
        expect(l.hair, kind).toMatch(/^Hair_/);
        expect(Boolean(l.trousers), kind).toBe(older);
        expect(l.shorts, kind).toBe(0x1f6fd1); // the team's colour, long or short
        const channels = [16, 8, 0].map((s) => (l.hairColor >> s) & 255);
        const grey = Math.max(...channels) - Math.min(...channels) < 16 && channels[0]! > 150;
        expect(grey, kind).toBe(older);
      }
    }
    expect(four('older-woman').every((l) => l.glasses)).toBe(true);
    expect(four('older-man').some((l) => l.beard)).toBe(true);
  });
});
