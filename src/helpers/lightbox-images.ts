import type { Artwork } from "@api/art";
import { getArtImages } from "./art-images";
import { getArtPanel } from "./art-panel";
import { getArtColorInfo } from "./art-color";

// What the lightbox (src/components/lightbox.svelte) needs for each piece it can show.
// Thumbnail for the tile + capped full-res webp for the lightbox.
// The lightbox shows the tile's own thumbnail (already downloaded) until the full-res arrives.
export async function getLightboxImages(arts: Artwork[]) {
  // Pieces in a redraw pair (either half): the then & now view lines these up
  const paired = new Set(arts.flatMap((art) => (art.redrawOf == null ? [] : [art.id, art.redrawOf])));
  const colors = await getArtColorInfo(arts.map((art) => art.id));

  return Promise.all(
    arts.map(async (art) => {
      const { thumb, full } = await getArtImages(art.default);
      const panel = paired.has(art.id) ? await getArtPanel(art.id) : null;
      // Details only shows for pieces with more than their HERO.png: WIP shots or a vector
      const wips = await Promise.all(
        art.wips.map(async (wip) => {
          const shot = await getArtImages(wip);
          return { src: shot.thumb, fullSrc: shot.full };
        }),
      );
      return {
        id: art.id,
        src: thumb,
        fullSrc: full,
        width: art.width,
        height: art.height,
        tags: art.tags,
        title: art.title,
        description: art.description,
        date: art.date,
        redrawOf: art.redrawOf,
        panel,
        wips,
        vector: art.vector ?? undefined,
        accent: colors.get(art.id)?.accent, // the block behind the print, as on the home page's tiles
      };
    }),
  );
}
