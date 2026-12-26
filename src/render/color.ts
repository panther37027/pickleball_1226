/** A colour as CSS writes it: 0xd7263d is #d7263d. */
export const cssColor = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;
