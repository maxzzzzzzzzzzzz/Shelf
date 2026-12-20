/** Font size is a reading preference shared by the reader and settings. */

export const MIN_FONT_SCALE = 80;
export const MAX_FONT_SCALE = 160;
export const DEFAULT_FONT_SCALE = 100;

export function clampFontScale(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_FONT_SCALE;
  return Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, value));
}
