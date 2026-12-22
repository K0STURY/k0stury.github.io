import { getImage } from "astro:assets";

const cutouts = import.meta.glob<{ default: ImageMetadata }>("../assets/showcase/*/CUTOUT.png");

/** A piece's character alone (its CUTOUT.png), at this width, or null if it hasn't got one */
export async function getCutout(id: number, width: number) {
  const file = cutouts[`../assets/showcase/${id}/CUTOUT.png`];
  return file ? getImage({ src: (await file()).default, format: "webp", width, quality: 88 }) : null;
}
