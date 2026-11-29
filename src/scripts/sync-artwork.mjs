import fs from "fs";
import path from "path";

// Every piece is a folder in the showcase named by its ID, holding HERO.png (plus, optionally,
// VECTOR.svg and WIP shots 1.png, 2.png...; see src/api/art.ts). This files loose exports
// (123-name.png) into their folder as HERO.png, then gives every piece an artwork.json entry.
const SHOWCASE_DIR = "src/assets/showcase";
const ARTWORK_JSON = "src/data/artwork.json";

const DEFAULT_ENTRY = (id) => ({
  ID: id,
  name: "",
  description: "",
  date: "",
  tag: ["Characters"],
  redrawOf: null,
  quirks: [],
});

// File loose exports. Exporting a piece again replaces its HERO.png.
for (const file of fs.readdirSync(SHOWCASE_DIR)) {
  const match = file.match(/^(\d+)-.+\.png$/i);
  if (!match) continue;
  const folder = path.join(SHOWCASE_DIR, String(Number(match[1])));
  fs.mkdirSync(folder, { recursive: true });
  fs.renameSync(path.join(SHOWCASE_DIR, file), path.join(folder, "HERO.png"));
  console.log(`${file} -> ${folder}/HERO.png`);
}

// Load existing artwork.json
const existing = fs.existsSync(ARTWORK_JSON)
  ? JSON.parse(fs.readFileSync(ARTWORK_JSON, "utf-8"))
  : [];

// Index existing entries by ID
const artworkById = new Map(existing.map((a) => [a.ID, structuredClone(a)]));

for (const entry of fs.readdirSync(SHOWCASE_DIR, { withFileTypes: true })) {
  if (!entry.isDirectory() || !/^\d+$/.test(entry.name)) continue;
  if (!fs.existsSync(path.join(SHOWCASE_DIR, entry.name, "HERO.png"))) {
    console.warn(`${SHOWCASE_DIR}/${entry.name} has no HERO.png, so it won't show up`);
    continue;
  }
  const id = Number(entry.name);
  if (!artworkById.has(id)) {
    artworkById.set(id, DEFAULT_ENTRY(id));
  }
}

// Sort by ID ascending
const merged = [...artworkById.values()].sort((a, b) => a.ID - b.ID);

// Every entry carries the redraw and quirks lines, blank/empty unless they're filled in
const ids = new Set(merged.map((a) => a.ID));
merged.forEach((a) => {
  if (!("redrawOf" in a)) a.redrawOf = null;
  if (!("quirks" in a)) a.quirks = [];
  const ref = a.redrawOf;
  if (ref == null || String(ref).trim() === "") return;
  if (Number(ref) === a.ID) {
    console.warn(`Piece ${a.ID} is marked as a redraw of itself`);
  } else if (!ids.has(Number(ref))) {
    console.warn(`Piece ${a.ID} is a redraw of ${ref}, but there's no piece ${ref}`);
  }
});

// Only rewritten when something changed, so hand formatting in the file survives a plain run
if (JSON.stringify(merged) !== JSON.stringify(existing)) {
  fs.writeFileSync(ARTWORK_JSON, JSON.stringify(merged, null, 2), "utf-8");
  console.log(`Updated ${ARTWORK_JSON}`);
}
