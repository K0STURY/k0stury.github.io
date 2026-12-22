// The gallery's breaks on the home page, in the order they come: each one pulls five pieces out of
// the grid and lays them out together. Swap the ids, reorder the sets or add your own; a piece can
// only be in one set, and shows as a normal tile wherever it's filtered or searched for.
//
// manga:   a page of inked panels. The first piece is the big one, in colour; the second gets a wide
//          panel, so a face works best there. If the first one has a CUTOUT.png (the character on a
//          transparent background, in its folder in src/assets/showcase), it breaks out of its panel.
//          `backdrop` is the colour behind it then, if its own boldest colour doesn't suit.
// webtoon: a tall strip. The third piece fills the whole width, so a close-up works best there; the
//          first and last ones give the strip its colours.
export type Break = { style: "manga" | "webtoon"; name: string; pieces: number[]; backdrop?: string };

export const breaks: Break[] = [
  { style: "manga", name: "Horns and crowns", pieces: [167, 163, 127, 165, 156], backdrop: "#2d6261" },
  { style: "webtoon", name: "Witches", pieces: [119, 130, 91, 126, 108] },
  { style: "manga", name: "Fighters", pieces: [141, 166, 131, 164, 121] },
  { style: "webtoon", name: "Pink", pieces: [136, 158, 98, 155, 129] },
  { style: "manga", name: "Quil", pieces: [115, 139, 118, 112, 147] },
  { style: "webtoon", name: "City", pieces: [102, 101, 107, 153, 154] },
  { style: "manga", name: "Where it started", pieces: [5, 27, 28, 34, 43] },
  { style: "webtoon", name: "Fan art", pieces: [84, 95, 89, 143, 90] },
];
