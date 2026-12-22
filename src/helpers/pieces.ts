import getAllArt from "@api/art";
import sortByDesc from "src/helpers/utils";
import { getLightboxImages } from "src/helpers/lightbox-images";
import { getArtColorInfo } from "src/helpers/art-color";
import { pickQuirks } from "src/helpers/quirks";

// Every piece, newest first, with what the home page's tiles show; and the viewer's list of the
// same pieces in the same order (so a tile's index is its place in the viewer).

const NEW_COUNT = 5; // the newest few get a "new" badge

export type Piece = {
  id: number;
  title: string;
  description: string;
  date: string;
  year: string;
  tags: string[]; // without Highlights
  thumb: string;
  full: string;
  accent: string; // the boldest colour in it, for the block behind it
  highlight: boolean;
  isNew: boolean;
  redraw: boolean; // a redraw of an older piece: the viewer can compare the two
  vector: boolean; // has a VECTOR.svg: Draw out plays in the viewer
  quirkPair: string | null; // hover extras (horns, ears...), see src/helpers/quirks.ts
  quirkCorner: string | null;
};

export async function getPieces() {
  const arts = (await getAllArt()).sort(sortByDesc);
  const images = await getLightboxImages(arts);
  const colors = await getArtColorInfo(arts.map((art) => art.id));
  const pieces: Piece[] = arts.map((art, i) => {
    const { pair, corner } = pickQuirks(art.quirks);
    return {
      id: art.id,
      title: art.title || "Untitled",
      description: art.description,
      date: art.date,
      year: art.date.match(/\d{4}/)?.[0] ?? "",
      tags: art.tags.filter((tag) => tag !== "Highlights"),
      thumb: images[i].src,
      full: images[i].fullSrc,
      accent: colors.get(art.id)!.accent,
      highlight: art.tags.includes("Highlights"),
      isNew: i < NEW_COUNT,
      redraw: art.redrawOf != null,
      vector: art.vector != null,
      quirkPair: pair,
      quirkCorner: corner,
    };
  });
  return { pieces, images };
}
