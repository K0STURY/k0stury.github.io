import { contacts } from "src/site.config";
import { getPieces, type Piece } from "src/helpers/pieces";

// The lab's variants, and what they're built from: the site's own pieces (src/helpers/pieces.ts).
// The painted home page graduated to the real one (src/components/app-home.astro).

export const LAB_VARIANTS = [
  { slug: "shelf", name: "Shelf", about: "A fixed sidebar with your name and links, the art in a bento of paper prints beside it." },
  { slug: "shelf-spot", name: "Shelf + spotlight", about: "Shelf, with the spotlight (a Highlight on a block of its boldest colour) as the big tile under New." },
  { slug: "shelf-desk", name: "Shelf + desk", about: "Shelf with the spotlight, dressed in the site's own look: sticky note, Luckiest Guy, pinned and tilted prints." },
  { slug: "shelf-blocks", name: "Shelf + blocks", about: "Shelf + desk, with every print on a block of its own boldest colour, like the spotlight." },
  { slug: "site-shelf", name: "Site + shelf", about: "The real site around it: its nav, the spotlight hero and footer, with the desk shelves in between." },
  { slug: "app", name: "App", about: "The home page before it was painted: the same app, without the scene at the top, the manga pages and webtoon strips, or the ink lines." },
  { slug: "dither", name: "Dither", about: "Kept for reference: a monospace column, a pixelated Quil, and Uni Quil in two-tone dither under a colour lens." },
];

export type LabPiece = Piece;
export const getLabData = getPieces;

export const links = {
  discord: contacts.find((c) => c.name === "Discord")?.link ?? "#",
  itch: contacts.find((c) => c.name === "Itch.io")?.link ?? "#",
  code: "https://stefanveres.se/",
};
