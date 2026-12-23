import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import getAllArt from "@api/art";
import { parseColour } from "./colour";
import { pickAccent, pickPalette } from "./palette";

// Each piece's colours, read off its HERO.png when the site is built: its palette (picked the
// way the viewer's palette is) and its accent, the boldest colour in it even when that's only a
// small spark. Reading every original takes ~20s, so answers are kept on disk between runs,
// keyed by the file's size and date: a new export is read again.
const SHOWCASE = "src/assets/showcase";
const CACHE = path.resolve("node_modules/.cache/art-color-info.json");

export type ArtColor = { palette: string[]; accent: string };

let cache: Record<string, ArtColor> | null = null;

/** The colours of the pieces with these ids */
export const getArtColorInfo = (ids: number[]) =>
  readColors(new Map(ids.map((id) => [id, path.join(SHOWCASE, String(id), "HERO.png")])));

/** The colours of any image files, by whatever they're keyed with */
export async function readColors<K extends string | number>(files: Map<K, string>): Promise<Map<K, ArtColor>> {
  if (!cache) {
    try {
      cache = JSON.parse(fs.readFileSync(CACHE, "utf8"));
    } catch {
      cache = {}; // first run, or the cache was cleared
    }
  }
  const known = cache!;
  let changed = false;

  const info = await Promise.all(
    [...files].map(async ([id, file]) => {
      const { size, mtimeMs } = fs.statSync(file);
      const key = `${id}:${size}:${Math.round(mtimeMs)}`;
      if (!known[key]) {
        const { data } = await sharp(file).resize(64, 64).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const palette = pickPalette(data);
        known[key] = { palette, accent: pickAccent(data) ?? palette[0] ?? "#888888" };
        changed = true;
      }
      return [id, known[key]] as const;
    }),
  );

  if (changed) {
    fs.mkdirSync(path.dirname(CACHE), { recursive: true });
    fs.writeFileSync(CACHE, JSON.stringify(known));
  }
  return new Map(info);
}

/** Each piece's main colour: the first of its palette */
export async function getArtColors(ids: number[]): Promise<Map<number, string>> {
  const info = await getArtColorInfo(ids);
  return new Map(ids.map((id) => [id, info.get(id)!.palette[0] ?? "#888888"]));
}

/** Every colour in the art that's really a colour, not a grey: what the games are played with */
export async function getVividColours(): Promise<string[]> {
  const info = await getArtColorInfo((await getAllArt()).map((art) => art.id));
  const vivid = (hex: string) => {
    const rgb = parseColour(hex)!;
    return Math.max(...rgb) - Math.min(...rgb) > 75;
  };
  return [...new Set([...info.values()].flatMap(({ palette }) => palette.filter(vivid)))];
}
