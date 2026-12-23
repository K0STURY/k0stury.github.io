// A piece's main colours, read in the browser from its thumbnail.

const SAMPLE = 64; // analysed at this size; plenty for the big colour areas
const MIN_DISTANCE = 60; // colours closer than this count as the same one

/** The main colours in RGBA pixel data, as hex. Vivid colours beat greys of the same area. */
export function pickPalette(rgba: ArrayLike<number>, count = 5): string[] {
  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue; // see-through
    const key = ((rgba[i] >> 4) << 8) | ((rgba[i + 1] >> 4) << 4) | (rgba[i + 2] >> 4);
    const bucket = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
    bucket.r += rgba[i];
    bucket.g += rgba[i + 1];
    bucket.b += rgba[i + 2];
    bucket.n++;
    buckets.set(key, bucket);
  }

  const colors = [...buckets.values()]
    .map(({ r, g, b, n }) => {
      const rgb = [r / n, g / n, b / n].map(Math.round);
      const vividness = (Math.max(...rgb) - Math.min(...rgb)) / 255;
      return { rgb, score: n * (1 + 2 * vividness) };
    })
    .sort((a, b) => b.score - a.score);

  const picked: number[][] = [];
  for (const { rgb } of colors) {
    if (picked.length === count) break;
    if (picked.every((other) => distance(rgb, other) >= MIN_DISTANCE)) picked.push(rgb);
  }
  return picked.map(toHex);
}

/** The boldest colour covering at least a sliver of the picture (a hot-pink spark on a grey
 *  piece counts, a few stray pixels don't), or null when nothing in it is really colourful.
 *  Colourful pixels are grouped by hue, not exact shade: thin strokes blend into their
 *  neighbours when shrunk, so one colour turns up as many slightly different ones. */
export function pickAccent(rgba: ArrayLike<number>, minShare = 0.005): string | null {
  const hues: number[][][] = Array.from({ length: 12 }, () => []); // 30° each: [r, g, b, vividness]
  let seen = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue; // see-through
    seen++;
    const [r, g, b] = [rgba[i], rgba[i + 1], rgba[i + 2]];
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    if (d / 255 < 0.25) continue; // too grey to count
    const hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hues[Math.floor(hue * 2) % 12].push([r, g, b, d]);
  }
  const family = hues.sort((a, b) => b.length - a.length)[0];
  if (family.length === 0 || family.length < seen * minShare) return null;
  // Its cleanest quarter, so edges blended with the background don't muddy it
  const clean = family.sort((a, b) => b[3] - a[3]).slice(0, Math.ceil(family.length / 4));
  return toHex([0, 1, 2].map((c) => clean.reduce((sum, px) => sum + px[c], 0) / clean.length));
}

const SNAP_DISTANCE = 48; // how far a colour read off the image may be from the vector's to count as it

const distance = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));
const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const fromHex = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Every colour an SVG file's text paints with (fills, strokes, gradient stops), as [r, g, b] */
export function svgColors(svg: string): number[][] {
  const found = new Map<string, number[]>();
  // Affinity writes rgb(...), except pure white and black, which it writes by name
  const colors = /(?<=(?:fill|stroke|stop-color|color)\s*[:=]\s*"?\s*)(?:#([0-9a-f]{6}|[0-9a-f]{3})\b|rgb\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)|(white|black)\b)/gi;
  for (const [, hex, r, g, b, name] of svg.matchAll(colors)) {
    const rgb = name
      ? Array(3).fill(name.toLowerCase() === "white" ? 255 : 0)
      : hex
        ? hex.length === 3
          ? [...hex].map((h) => parseInt(h + h, 16))
          : fromHex(`#${hex}`)
        : [r, g, b].map(Number);
    found.set(rgb.join(), rgb);
  }
  return [...found.values()];
}

/** The image's palette with each colour swapped for the nearest one the vector really uses:
 *  the image says which colours cover the most, the vector says exactly what they are.
 *  Colours with nothing close in the vector (or no vector) stay as read off the image. */
export function snapToVector(palette: string[], exact: number[][]): string[] {
  const snapped = palette.map((hex) => {
    const rgb = fromHex(hex);
    const nearest = exact.reduce<number[] | null>(
      (best, color) => (distance(rgb, color) < (best ? distance(rgb, best) : SNAP_DISTANCE) ? color : best),
      null,
    );
    return nearest ? toHex(nearest) : hex;
  });
  return [...new Set(snapped)]; // two image colours can turn out to be the same one
}

export async function getPalette(src: string, count?: number) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SAMPLE;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(img, 0, 0, SAMPLE, SAMPLE);
  return pickPalette(context.getImageData(0, 0, SAMPLE, SAMPLE).data, count);
}
