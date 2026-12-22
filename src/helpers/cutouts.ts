import { getImage } from "astro:assets";

const cutouts = import.meta.glob<{ default: ImageMetadata }>("../assets/showcase/*/CUTOUT.png");

// Where each cut-out sits in its art: left, top, width and height, as fractions of the art. With it,
// a tile's character grows out of the very spot it's drawn in; without it, it springs up from the
// bottom of the frame.
const spots: Record<number, [number, number, number, number]> = {
  75: [0.328, 0.083, 0.471, 0.917],
  106: [0.18, 0.006, 0.546, 0.994],
  115: [0.192, 0.03, 0.683, 0.97],
  119: [0.102, 0.059, 0.814, 0.941],
  125: [0.132, 0.096, 0.764, 0.904],
  141: [0.086, 0.029, 0.785, 0.948],
  147: [0.445, 0.017, 0.376, 0.962],
  148: [0.444, 0.027, 0.41, 0.944],
  154: [0.234, 0.019, 0.509, 0.981],
  167: [0.262, 0.016, 0.476, 0.984],
  169: [0.043, 0, 0.557, 0.998],
  172: [0.011, 0.053, 0.978, 0.894],
  173: [0.253, 0.07, 0.501, 0.892],
  175: [0.167, 0.057, 0.664, 0.943],
  177: [0.116, 0.061, 0.769, 0.876],
};

/** The transform that lays a tile's popped-out character back over itself in the art. `boxW` and
 *  `boxH`: the box it pops out to (fitted inside, standing on the bottom), in art widths. */
export function cutoutStart(id: number, boxW: number, boxH: number) {
  if (!spots[id]) return undefined;
  const [x, y, w, h] = spots[id];
  const scale = h / Math.min(boxH, (boxW * h) / w);
  return `translate(${((x + w / 2 - 0.5) / boxW) * 100}%, ${((y + h - 1) / boxH) * 100}%) scale(${scale})`;
}

/** A piece's character alone (its CUTOUT.png), at this width, or null if it hasn't got one */
export async function getCutout(id: number, width: number) {
  const file = cutouts[`../assets/showcase/${id}/CUTOUT.png`];
  return file ? getImage({ src: (await file()).default, format: "webp", width, quality: 88 }) : null;
}
