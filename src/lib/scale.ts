/** How much bigger the whole UI is than the sizes in the code, as a browser's zoom would make it. */
export const UI_SCALE: number = 1.1;

/** A size given in code instead of CSS, for a style or an SVG's width. */
export const rem = (px: number): string => `${px / 16}rem`;

/** A screen width in a media query, as zoom changes it too: a bigger UI runs out of room sooner. */
export const scaleQuery = (query: string): string =>
  query.replace(
    /([\d.]+)(px|rem)/g,
    (_, size: string, unit: string) => `${+(Number(size) * UI_SCALE).toFixed(3)}${unit}`,
  );

/** The pixels in a CSS value, but hairlines. `--ui: 1` keeps a part at its size: a drawn scene. */
export function scaleValue(value: string): string {
  if (value.includes('url(')) return value;

  return value.replace(/(?<![\w.-])-?(\d*\.?\d+)px\b/g, (size, n: string) =>
    Number(n) <= 1 ? size : `calc(${size} * var(--ui, ${UI_SCALE}))`,
  );
}
