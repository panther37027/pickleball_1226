/** How each player's character model looks: from Options for people, and to suit who a CPU is. */
import { HAIRSTYLES, MODEL_HAIR_COLORS, type ModelLook } from '../render/figure';
import { CPU_SKINS, SKINS } from '../render/skin';
import type { Kind } from './names';
import type { LookChoice } from './settings';

/** Hair colours by position. */
const CPU_HAIR_COLORS = [2, 3, 0, 4].map((i) => MODEL_HAIR_COLORS[i]!);
const GREYS = [0xdedbd5, 0xbdb9b2, 0xe8e6e1, 0xa9a59e];
const HAIR_FOR = {
  male: ['Hair_SimpleParted', 'Hair_Buzzed'],
  female: ['Hair_Long', 'Hair_Buns'],
  boy: ['Hair_SimpleParted', 'Hair_Buzzed'],
  girl: ['Hair_Buns', 'Hair_Long'],
  'older-man': ['Hair_SimpleParted', 'Hair_Buzzed'],
  'older-woman': ['Hair_Long', 'Hair_Buns'],
} as const;

/** Bob's shirt and cap. */
const BOB_WHITE = 0xf2f2ee;
const BOB_BLUE = 0x1c3f94;
/** Light tan. */
const BOB_SKIN = SKINS[2]!.color;

export function modelLook(o: {
  /** The player, 0 to 3. */
  id: number;
  kind: Kind;
  shirt: number;
  /** What a person picked in Options; null for a CPU. */
  picked: LookChoice | null;
  /** The first CPU's skin tone; the others take the next ones. */
  firstSkin: number;
  /** Bob of the Hillside gym: see isBob. */
  bob?: boolean;
}): ModelLook {
  const { id, kind, picked } = o;
  const adult = kind === 'male' || kind === 'female';
  const older = kind === 'older-man' || kind === 'older-woman';
  const look: ModelLook = {
    body: kind === 'male' || kind === 'boy' || kind === 'older-man' ? 'male' : 'female',
    build: adult ? undefined : kind,
    shirt: o.shirt,
    shorts: 0x23262d,
    shoes: 0xe9e9e9,
    skin: SKINS[picked ? picked.skin : (o.firstSkin + id) % CPU_SKINS]!.color,
    hair: picked ? (HAIRSTYLES[picked.hair] ?? null) : HAIR_FOR[kind][id % 2]!,
    hairColor: picked
      ? MODEL_HAIR_COLORS[picked.hairColor]!
      : CPU_HAIR_COLORS[id % CPU_HAIR_COLORS.length]!,
  };
  if (!older) return look;
  // Grey hair, long trousers, and a beard or glasses for some.
  const elder: ModelLook = {
    ...look,
    hairColor: GREYS[id % GREYS.length]!,
    trousers: true,
    shorts: id % 2 ? 0x3c4a63 : 0x8a7a5c,
    beard: kind === 'older-man' && id % 3 !== 1,
    glasses: kind === 'older-woman' || id % 3 === 1,
  };
  if (!o.bob) return elder;
  // Bob, always the same: the older man, clean-shaven, in a white shirt, with shorts in his team's colour and a blue
  // cap (over hair short enough for it).
  return {
    ...elder,
    build: 'bob',
    skin: BOB_SKIN,
    shirt: BOB_WHITE,
    trousers: false,
    shorts: o.shirt,
    cap: BOB_BLUE,
    hair: 'Hair_Buzzed',
    hairColor: GREYS[0]!,
    beard: false,
    glasses: false,
  };
}
