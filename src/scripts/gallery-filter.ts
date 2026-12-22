// A filterable gallery, for the home page and the lab's Shelf. Inside `root` it looks for:
//   [data-gallery-grid]     the tiles (.tile, each with data-index into the viewer's list, data-id and data-tags)
//   [data-gallery-filter]   the segmented control's buttons, with a .tabs-pill that slides to the picked one.
//                           A "Most loved" one stays hidden until enough pieces have likes, then lists
//                           the liked ones, most liked first.
//   [data-gallery-search]   a search field, by title (optional)
//   [data-gallery-shuffle]  deals the gallery into a new order (optional)
//   [data-gallery-count]    "177 pieces"
//   [data-gallery-empty]    shown when nothing matches (optional)
//   [data-band]             a .tile holding one or more pieces ([data-index][data-id]) in place of their own
//                           tiles, in the All view only
//   [data-gallery-more]     a marker after the grid: as it comes into view, the next batch shows
// Tiles with a .stamp--likes get their like count filled in. Pieces open in the viewer in the
// gallery's own order, so the arrows go through what's shown.
import { fetchLikes } from "src/helpers/likes";
import { dealQuirksOnHover } from "./quirks";

const LOVED = "Most loved";
const MIN_LOVED = 3; // pieces with likes before Most loved is worth showing

export function setUpGallery(root: HTMLElement, batch = 30) {
  const grid = root.querySelector<HTMLElement>("[data-gallery-grid]")!;
  let tiles = [...grid.querySelectorAll<HTMLElement>(".tile")];
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("[data-gallery-filter]")];
  const lovedButton = buttons.find((b) => b.dataset.galleryFilter === LOVED);
  const pill = root.querySelector<HTMLElement>(".tabs-pill");
  const search = root.querySelector<HTMLInputElement>("[data-gallery-search]");
  const count = root.querySelector<HTMLElement>("[data-gallery-count]");
  const empty = root.querySelector<HTMLElement>("[data-gallery-empty]");
  const more = root.querySelector<HTMLElement>("[data-gallery-more]");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const titleOf = (tile: HTMLElement) => (tile.querySelector(".print")?.getAttribute("aria-label") ?? tile.textContent ?? "").toLowerCase();

  // The pieces a tile stands for: itself, or the ones a band holds
  const piecesIn = (tile: HTMLElement) => (tile.dataset.band == null ? [tile] : [...tile.querySelectorAll<HTMLElement>("[data-index]")]);
  const inBands = new Set(tiles.filter((t) => t.dataset.band != null).flatMap((t) => piecesIn(t).map((p) => p.dataset.id)));

  let likes = new Map<number, number>();
  const likesOf = (tile: HTMLElement) => likes.get(Number(tile.dataset.id)) ?? 0;

  let filter = buttons.find((b) => b.getAttribute("aria-pressed") === "true")?.dataset.galleryFilter ?? "All";
  let matching: HTMLElement[] = [];
  let shown = 0;

  const showUpTo = (n: number, animate: boolean) => {
    const before = shown;
    shown = Math.min(n, matching.length);
    matching.forEach((tile, i) => {
      tile.hidden = i >= shown;
      if (animate && !still && i >= before && i < shown && i < before + 12) {
        tile.animate([{ opacity: 0, transform: "scale(0.96)" }, { opacity: 1, transform: "none" }], {
          duration: 320,
          delay: (i - before) * 25,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
          fill: "backwards",
        });
      }
    });
  };

  const movePill = () => {
    const active = buttons.find((b) => b.dataset.galleryFilter === filter);
    if (!pill || !active) return;
    pill.style.width = `${active.offsetWidth}px`;
    pill.style.transform = `translateX(${active.offsetLeft - pill.offsetLeft}px)`;
  };

  const update = (animate = true) => {
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.galleryFilter === filter)));
    movePill();
    const query = search?.value.trim().toLowerCase() ?? "";
    const everything = filter === "All" && !query;
    const fits = (t: HTMLElement) =>
      (everything ? !inBands.has(t.dataset.id) : t.dataset.band == null) &&
      (filter === "All" || (filter === LOVED ? likesOf(t) > 0 : t.dataset.tags!.split("|").includes(filter))) &&
      (!query || titleOf(t).includes(query));
    matching = tiles.filter(fits);
    if (filter === LOVED) matching.sort((a, b) => likesOf(b) - likesOf(a));
    // In grid order too, so what's shown reads in the order it's listed
    grid.append(...matching);
    tiles.forEach((t) => (t.hidden = true));
    const total = matching.flatMap(piecesIn).length;
    if (count) count.textContent = `${total} ${total === 1 ? "piece" : "pieces"}`;
    if (empty) empty.hidden = matching.length > 0;
    shown = 0;
    showUpTo(batch, animate);
  };

  const setFilter = (next: string) => {
    filter = next;
    update();
  };

  buttons.forEach((b) => b.addEventListener("click", () => setFilter(b.dataset.galleryFilter!)));
  search?.addEventListener("input", () => update(false));
  addEventListener("resize", movePill);
  update(false);
  // The pill's first position needs the buttons laid out in their final font
  document.fonts?.ready.then(movePill);

  // Shuffle: a fresh deal of the whole collection (Most loved stays in its own order)
  root.querySelector("[data-gallery-shuffle]")?.addEventListener("click", () => {
    for (let i = tiles.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
    }
    update();
  });

  // Likes: a count on each liked tile, and Most loved once enough pieces have some.
  // If they can't load, the gallery just stays as it is.
  const showLikes = () => {
    for (const tile of tiles) {
      const stamp = tile.querySelector<HTMLElement>(".stamp--likes");
      if (!stamp) continue;
      stamp.querySelector(".like-num")!.textContent = String(likesOf(tile));
      stamp.hidden = likesOf(tile) === 0;
    }
    if (lovedButton) {
      lovedButton.hidden = tiles.filter((t) => t.dataset.band == null && likesOf(t)).length < MIN_LOVED;
      movePill();
    }
  };
  fetchLikes()
    .then((counts) => {
      likes = counts;
      showLikes();
      if (filter === LOVED) update(false);
    })
    .catch(() => {});
  document.addEventListener("likes:changed", (e) => {
    const { id, total } = (e as CustomEvent).detail;
    likes.set(id, total);
    showLikes();
  });

  // Horns, ears and hats: a fresh shape on every hover
  tiles.forEach((tile) => tile.querySelector("[data-quirk]") && dealQuirksOnHover(tile));

  if (more) {
    new IntersectionObserver((entries) => entries[0].isIntersecting && shown < matching.length && showUpTo(shown + batch, true), {
      rootMargin: "0px 0px 400px 0px",
    }).observe(more);
  }

  // The viewer, in the gallery's order (this runs before any page-wide handler, which it stops)
  grid.addEventListener("click", (e) => {
    const piece = (e.target as Element).closest<HTMLElement>("[data-index]");
    if (!piece) return;
    e.preventDefault();
    e.stopPropagation();
    document.dispatchEvent(
      new CustomEvent("lightbox:open", {
        detail: {
          index: Number(piece.dataset.index),
          order: matching.flatMap(piecesIn).map((p) => Number(p.dataset.index)),
          source: piece.querySelector(".print") ?? piece,
        },
      }),
    );
  });

  return { setFilter };
}
