# SVG playground

Everything here shows up on `/playground`, only while running `npm run dev` (the page is never
built for the live site). The files themselves are committed, so they're public in the repo and
end up in the built site's assets too.

## Pieces (the lightbox's Details view)

A folder per piece, named by its ID, laid out the way the gallery could be:

```
178/
  HERO.png     the finished piece
  VECTOR.svg   the vector version (optional)
  1.png        WIP shots, oldest first (optional)
  2.png
```

Each one gets a tile under "In the lightbox" that opens it in the real lightbox, with a
Details button for the WIP shots and the vector. `178/` was made from BellerinaWIP.svg, and
its WIP shots are placeholders (the hero greyed and blurred); swap in real ones.

## Loose SVGs

Any `.svg` here (and each piece's `VECTOR.svg`) also shows under "SVG experiments": zoom,
outline, Draw out, layers, stats and colours.

Affinity export settings worth trying: "Rasterise: Nothing" (so effects aren't baked in as
images) and "Export text as curves". The stats on the page show what came out.
