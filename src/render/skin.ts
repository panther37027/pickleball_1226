/**
 * Skin tones. The character models come with one painted skin (their "light" and "dark" files
 * differ only in the underwear), so tones are made by re-colouring it: see bodyMaterial.
 */
export const SKINS: readonly { label: string; color: number }[] = [
  { label: 'Fair', color: 0xe2b08d },
  { label: 'Light', color: 0xd79f78 },
  { label: 'Light tan', color: 0xcb9067 },
  { label: 'Tan', color: 0xbe8159 },
  { label: 'Brown', color: 0x8f5b3b },
  { label: 'Dark brown', color: 0x5f3b27 },
];

/** The computer players use the first few: fair to tan, a different one each. */
export const CPU_SKINS = 4;

/** The painted skin's own average colour. */
export const PAINTED_SKIN = 0xac7652;
