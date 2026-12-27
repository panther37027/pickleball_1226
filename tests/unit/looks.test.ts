import { describe, expect, it } from 'vitest';
import { MODEL_HAIR_COLORS } from '../../src/render/figure';
import { CPU_SKINS, SKINS } from '../../src/render/skin';
import { modelLook } from '../../src/ui/looks';
import { KINDS } from '../../src/ui/names';

describe('how players look', () => {
  it('CHR-15 people look as picked in Options, whoever they are; bald if they like', () => {
    const picked = { skin: 4, hair: -1, hairColor: 2 };
    const look = modelLook({ id: 0, kind: 'girl', shirt: 0xd7263d, picked, firstSkin: 0 });
    expect(look).toMatchObject({
      body: 'female',
      build: 'girl',
      shirt: 0xd7263d,
      skin: SKINS[4]!.color,
      hair: null,
      hairColor: MODEL_HAIR_COLORS[2],
    });
  });

  it('CHR-17 Bob always has blue shorts and a blue cap, wherever he plays', () => {
    const bobs = [0, 1, 2, 3].map((id) =>
      modelLook({ id, kind: 'older-man', shirt: 1, picked: null, firstSkin: 2, bob: true }),
    );
    for (const look of bobs) {
      expect(look).toEqual({ ...bobs[0]!, skin: look.skin }); // the same but for his skin tone
      expect(look).toMatchObject({ body: 'male', build: 'bob', cap: look.shorts });
      expect(look.trousers).toBeFalsy();
      const [r, g, b] = [16, 8, 0].map((s) => (look.shorts >> s) & 255);
      expect(b).toBeGreaterThan(Math.max(r!, g!) * 1.5);
    }
  });

  it('CHR-16 computers each get a skin tone of their own, hair to suit, and older ones go grey', () => {
    const four = (kind: (typeof KINDS)[number]['value']) =>
      [0, 1, 2, 3].map((id) => modelLook({ id, kind, shirt: 1, picked: null, firstSkin: 2 }));
    for (const { value: kind } of KINDS) {
      const looks = four(kind);
      expect(new Set(looks.map((l) => l.skin)).size, kind).toBe(Math.min(4, CPU_SKINS));
      const older = kind.startsWith('older');
      for (const l of looks) {
        expect(l.body, kind).toBe(/^(male|boy|older-man)$/.test(kind) ? 'male' : 'female');
        expect(l.hair, kind).toMatch(/^Hair_/);
        expect(Boolean(l.trousers), kind).toBe(older);
        const channels = [16, 8, 0].map((s) => (l.hairColor >> s) & 255);
        const grey = Math.max(...channels) - Math.min(...channels) < 16 && channels[0]! > 150;
        expect(grey, kind).toBe(older);
      }
    }
    expect(four('older-woman').every((l) => l.glasses)).toBe(true);
    expect(four('older-man').some((l) => l.beard)).toBe(true);
  });
});
