<script lang="ts">
  import { onMount, tick } from "svelte";
  import { fade, fly } from "svelte/transition";
  import { HEART_PATH, addLike, fetchLikes, readLiked, removeLike, saveLiked } from "src/helpers/likes";
  import { getPalette, snapToVector, svgColors } from "src/helpers/palette";
  import { bareSvg, drawOut } from "src/helpers/draw-out";

  export let images: Array<{
    id: number;
    src: string;
    fullSrc: string;
    width: number;
    height: number;
    tags: string[];
    // Its own address, when it isn't a gallery piece with a page at /art/<id>
    // (the 100-day challenge's pieces point at their day on /100-days)
    page?: string;
    title: string;
    description: string;
    date: string;
    redrawOf: number | null;
    // Set when the art is a panel inset on a plain canvas (fractions of the image)
    panel: { x: number; y: number; w: number; h: number } | null;
    // Extras for the Details view: work-in-progress shots, oldest first, and the vector (never
    // shown by itself, only played by Draw out)
    wips?: Array<{ src: string; fullSrc: string }>;
    vector?: string;
    accent?: string; // its boldest colour: the block and the scene behind the print. Left out, its palette's first
  }> = [];

  // Track which full-res images have loaded (by original image index)
  let loadedFullRes = new Set<number>();

  function onFullResLoad(index: number) {
    loadedFullRes.add(index);
    loadedFullRes = loadedFullRes; // trigger reactivity
  }

  // Viewer state
  let isOpen = false;
  let closing = false;
  let ready = false; // backdrop + controls faded in
  let shown = false; // print is allowed to paint (it stays hidden until its entrance starts)
  let activeIndex = 0;
  let tagOpen = false;

  // Details: a second layout for pieces with extras. The finished piece big, its WIP shots down
  // the side (picking one puts it in the big spot). Draw out plays the vector over the big print.
  let details = false;
  let detailShown = 0; // into detailShots: 0 is the finished piece
  let detailsEl: HTMLElement | undefined;
  let detailsButtonEl: HTMLElement | undefined;
  let drawEl: HTMLElement | undefined; // over the big print while Draw out plays, the vector inline
  let drawing: Animation[] = [];
  let drawPlaying = false;
  let drawRun = 0; // bumped on every stop, so a run still waiting for its file knows it's stale

  let dialogEl: HTMLElement;
  let stageEl: HTMLElement;
  let moverEl: HTMLElement;
  let stripEl: HTMLElement;
  let returnFocus: HTMLElement | null = null;

  // Room the print has to fit in (the stage minus its padding)
  let stageW = 0;
  let stageH = 0;
  let narrow = false;

  // Filtered subset of images based on active gallery tag
  let filteredImages: typeof images = images;
  // Map from filtered index back to original index (for full-res tracking)
  let filteredMap: number[] = images.map((_, i) => i);

  // Keep filtered view synced when closed and source array changes
  $: if (!isOpen) {
    filteredImages = images;
    filteredMap = images.map((_, i) => i);
  }

  $: currentImage = filteredImages[activeIndex] || null;
  $: currentOrig = filteredMap[activeIndex] ?? -1;
  $: isSharp = loadedFullRes.has(currentOrig);
  // What unfolds under the title on a phone (the date sits right under it)
  $: hasDetails = !!(currentImage?.description || currentImage?.tags?.length || partner);

  // Details is for WIP shots (and the vector, when there are some). A vector on its own plays
  // Draw out right on the main print instead.
  $: hasExtras = !!currentImage?.wips?.length;
  $: drawHere = !!currentImage?.vector && !hasExtras;
  // Another piece, or comparing: whatever was drawing out stops
  $: currentOrig, comparing, stopDrawOut();
  $: detailShots = currentImage
    ? [
        { src: currentImage.src, fullSrc: currentImage.fullSrc, label: "Finished" },
        ...(currentImage.wips ?? []).map((wip, i) => ({ ...wip, label: `WIP ${i + 1}` })),
      ]
    : [];
  $: detailShot = detailShots[detailShown] ?? detailShots[0];

  async function openDetails() {
    stopDrawOut();
    detailShown = 0;
    details = true;
    await tick();
    detailsEl?.querySelector<HTMLElement>("button")?.focus();
  }

  async function closeDetails() {
    stopDrawOut();
    details = false;
    await tick();
    detailsButtonEl?.focus();
  }

  function showShot(index: number) {
    stopDrawOut();
    detailShown = index;
  }

  // Draw out builds the piece up over the big print from its vector, which is only ever seen
  // here: the big spot goes back to the finished piece, and the vector plays on top of it.
  // Its shapes have to be in the page, so the file goes in inline. The overlay only goes up once
  // the file is here, so the print never sits blank while it downloads.
  async function playDrawOut() {
    const vector = currentImage?.vector;
    if (!vector) return;
    stopDrawOut();
    const run = drawRun;
    detailShown = 0;
    const text = await vectorText(vector);
    if (run !== drawRun || !text) return; // stopped or started again meanwhile, or no file
    drawPlaying = true;
    await tick();
    if (!drawEl) return stopDrawOut();
    drawEl.innerHTML = `<div class="draw-page">${bareSvg(text)}</div><div class="draw-band"><i></i></div>`;
    const svg = drawEl.querySelector("svg");
    if (!svg) return stopDrawOut();
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    drawing = [...cutAcross(drawEl, true), ...drawOut(svg, undefined, { style: "manga", glint: false })];
    // Once it's built, the band cuts back across to the finished piece underneath (which can be
    // exported a little differently from its vector, so it never just swaps)
    Promise.all(drawing.map((a) => a.finished)).then(
      () => {
        if (run !== drawRun || !drawEl) return;
        drawing = cutAcross(drawEl, false, 350);
        Promise.all(drawing.map((a) => a.finished)).then(stopDrawOut, () => {});
      },
      () => {}, // cancelled: already stopped
    );
  }

  // A slanted band in the piece's colour crossing the print, with the drawing page coming in
  // behind it (or leaving ahead of it). The numbers are where its edges are, in % across.
  function cutAcross(el: HTMLElement, arriving: boolean, delay = 0) {
    if (prefersReducedMotion()) return [];
    const strip = (l: number, r: number) => `polygon(${l + 24}% 0, ${r + 24}% 0, ${r}% 100%, ${l}% 100%)`;
    const sweep = (selector: string, from: string, to: string) =>
      el.querySelector(selector)!.animate([{ clipPath: from }, { clipPath: to }], { duration: 560, delay, easing: "cubic-bezier(0.6, 0, 0.25, 1)", fill: "both" });
    return [
      arriving
        ? sweep(".draw-page", strip(-84, -34), strip(-84, 110))
        : sweep(".draw-page", strip(-34, 200), strip(110, 200)),
      sweep(".draw-band", strip(-44, -24), strip(100, 120)),
      sweep(".draw-band i", strip(-43.2, -24.8), strip(100.8, 119.2)),
    ];
  }

  function stopDrawOut() {
    drawRun++;
    drawing.forEach((a) => a.cancel());
    drawing = [];
    drawPlaying = false;
  }

  // Each print sits a touch crooked, alternating so flipping through doesn't feel stamped
  $: tilt = currentOrig % 2 === 0 ? -1.2 : 1.2;
  $: frame = narrow ? 6 : 10;
  $: art = fitArt(currentImage, stageW, stageH, frame);

  function fitArt(image: (typeof images)[number] | null, w: number, h: number, border: number) {
    if (!image || w <= 0 || h <= 0) return { w: 0, h: 0 };
    const scale = Math.min((w - border * 2) / image.width, (h - border * 2) / image.height);
    return { w: Math.max(1, Math.floor(image.width * scale)), h: Math.max(1, Math.floor(image.height * scale)) };
  }

  const OVERSHOOT = "cubic-bezier(0.34, 1.56, 0.64, 1)";
  const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Hold references to in-flight preload images so they aren't garbage-collected
  let preloadQueue = new Map<number, HTMLImageElement>();

  // Preload a full-res image; when it finishes mark it as loaded
  function preloadFullRes(filteredIdx: number) {
    preloadOrig(filteredMap[filteredIdx]);
  }

  function preloadOrig(origIdx: number | undefined) {
    if (origIdx == null || origIdx < 0 || loadedFullRes.has(origIdx)) return;
    if (preloadQueue.has(origIdx)) return; // already in flight

    const img = new Image();
    preloadQueue.set(origIdx, img);
    img.onload = () => {
      onFullResLoad(origIdx);
      preloadQueue.delete(origIdx);
    };
    img.onerror = () => {
      preloadQueue.delete(origIdx);
    };
    img.src = images[origIdx].fullSrc;

    // Already in the browser's cache (preloaded on hover, or seen before): it's ready
    // right now, so mark it sharp before the first frame instead of flashing the blurry stand-in
    if (img.complete && img.naturalWidth > 0) {
      img.onload = null;
      preloadQueue.delete(origIdx);
      onFullResLoad(origIdx);
    }
  }

  // The stand-in thumbnail is THUMB_WIDTH wide. Blur it only as much as it's being stretched:
  // shown near its own size it's nearly sharp already, so it barely needs hiding.
  const THUMB_WIDTH = 640;
  $: pixelRatio = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  $: thumbStretch = (art.w * pixelRatio) / THUMB_WIDTH;
  $: thumbBlur = Math.min(4, Math.max(0, (thumbStretch - 1.15) * 2.5));

  // --- Redraws: then & now in one frame ---
  // The redraw lies over the original, cut away left of a slanted divider you drag.
  // Indices here are into the full `images` list.
  $: origById = new Map(images.map((img, i) => [img.id, i]));

  // For each original, the newest piece that redraws it (images run newest first)
  $: redrawnIn = images.reduce((found, img, i) => {
    const orig = img.redrawOf == null ? undefined : origById.get(img.redrawOf);
    if (orig != null && !found.has(orig)) found.set(orig, i);
    return found;
  }, new Map<number, number>());

  // What the current piece is compared with: its original if it is a redraw, otherwise its redraw
  $: partnerOrig =
    currentOrig < 0
      ? -1
      : images[currentOrig].redrawOf != null
        ? (origById.get(images[currentOrig].redrawOf!) ?? -1)
        : (redrawnIn.get(currentOrig) ?? -1);
  $: partner = partnerOrig >= 0 ? images[partnerOrig] : null;
  $: currentIsRedraw = partner != null && currentImage?.redrawOf === partner.id;
  $: thenOrig = currentIsRedraw ? partnerOrig : currentOrig;
  $: nowOrig = currentIsRedraw ? currentOrig : partnerOrig;

  // Many pieces are still undocumented ("TBA"), so a date only counts if it has a year,
  // and the tabs only show dates when both halves have one
  const hasDate = (date: string | undefined) => /\d{4}/.test(date ?? "");
  $: compareDates =
    partner && hasDate(images[thenOrig]?.date) && hasDate(images[nowOrig]?.date)
      ? { then: images[thenOrig].date, now: images[nowOrig].date }
      : null;

  let comparing = false;
  let split = 50; // where the divider is, 0 (all "now") to 100 (all "then"); left of it shows "then"
  let compareEl: HTMLElement;
  let splitPointer: number | null = null;

  // The divider is slanted, leaning right towards the bottom
  const DIVIDER_ANGLE = 0; // degrees from vertical; 0 makes it straight up and down
  const DIVIDER_TAN = Math.tan((DIVIDER_ANGLE * Math.PI) / 180);

  // How far the divider leans either side of where it crosses mid-height
  $: reach = (art.h / 2) * DIVIDER_TAN;
  // Where it crosses mid-height: from fully off the left edge (0) to fully off the right (100)
  $: dividerX = -reach + (split / 100) * (art.w + 2 * reach);

  // Sizes a piece so its art (its panel, if it has one) covers the frame,
  // so both prints line up even when one of them sits inset on a canvas
  // `zoom` eases between the whole image (0, as the print normally shows it) and its panel (1),
  // so a piece on a canvas zooms in and out with the divider instead of jumping
  function coverStyle(origIdx: number, frameW: number, frameH: number, zoom: number) {
    const img = images[origIdx];
    const panel = img.panel ?? { x: 0, y: 0, w: 1, h: 1 };
    const box = {
      x: panel.x * zoom,
      y: panel.y * zoom,
      w: 1 + (panel.w - 1) * zoom,
      h: 1 + (panel.h - 1) * zoom,
    };
    const boxW = box.w * img.width;
    const boxH = box.h * img.height;
    const scale = Math.max(frameW / boxW, frameH / boxH);
    const left = -box.x * img.width * scale - (boxW * scale - frameW) / 2;
    const top = -box.y * img.height * scale - (boxH * scale - frameH) / 2;
    return `width:${img.width * scale}px; height:${img.height * scale}px; left:${left}px; top:${top}px;`;
  }

  let leaving = false; // the divider is sliding away before the view closes
  let dragging = false;
  let knobEl: HTMLElement;
  let splitFrame = 0;

  // Where the divider rests while the view is closed: the edge that leaves the piece you're on
  // in full view, so opening and closing never jump to the other drawing
  $: restSplit = currentIsRedraw ? 0 : 100;

  // Overshoots and settles back, like something springy being let go
  const springOut = (t: number) => 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2);
  const speedUp = (t: number) => t * t * t;

  let zoom = 0; // 0: pieces shown whole, 1: zoomed to their panels so the two line up
  const settle = (t: number) => 1 - Math.pow(1 - t, 3);

  // Moves the divider (with `ease`) and the zoom (with `zoomEase`, which never overshoots) together
  function animateCompare(
    toSplit: number,
    toZoom: number,
    duration: number,
    ease: (t: number) => number,
    zoomEase: (t: number) => number,
    done?: () => void,
  ) {
    cancelAnimationFrame(splitFrame);
    if (prefersReducedMotion()) {
      split = toSplit;
      zoom = toZoom;
      done?.();
      return;
    }
    const fromSplit = split;
    const fromZoom = zoom;
    const start = performance.now();
    const frame = (now: number) => {
      const t = Math.min((now - start) / duration, 1);
      split = Math.min(100, Math.max(0, fromSplit + (toSplit - fromSplit) * ease(t)));
      zoom = fromZoom + (toZoom - fromZoom) * zoomEase(t);
      if (t < 1) splitFrame = requestAnimationFrame(frame);
      else done?.();
    };
    splitFrame = requestAnimationFrame(frame);
  }

  // Slides the divider back off the piece you're on and zooms back out, then ends the view.
  // It finishes on exactly what the print shows normally, so the swap back is invisible.
  function leaveCompare(duration: number) {
    if (!comparing || leaving) return;
    leaving = true;
    dragging = false;
    splitPointer = null;
    animateCompare(restSplit, 0, duration, speedUp, speedUp, () => {
      comparing = false;
      leaving = false;
    });
  }

  function toggleCompare() {
    if (comparing && !leaving) {
      leaveCompare(300);
      return;
    }
    if (!comparing) {
      split = restSplit;
      zoom = 0;
    }
    comparing = true;
    leaving = false;
    preloadOrig(partnerOrig);
    // Sweep in from that edge and spring into the middle, zooming in to line the two up
    animateCompare(50, 1, 700, springOut, settle);
  }

  function stopCompare() {
    cancelAnimationFrame(splitFrame);
    comparing = false;
    leaving = false;
    dragging = false;
    splitPointer = null;
    zoom = 0;
  }

  // Let go of the knob: it settles back to size
  function wobbleKnob() {
    if (!knobEl || prefersReducedMotion()) return;
    knobEl.animate([{ scale: "1.08" }, { scale: "0.97" }, { scale: "1" }], {
      duration: 320,
      easing: "ease-out",
    });
  }

  // Puts the divider right through the pointer
  function moveSplit(e: PointerEvent) {
    const r = compareEl.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * art.w;
    const y = ((e.clientY - r.top) / r.height) * art.h;
    const atMid = x - (y - art.h / 2) * DIVIDER_TAN;
    split = Math.min(100, Math.max(0, ((atMid + reach) / (art.w + 2 * reach)) * 100));
  }

  // The divider follows the pointer; these stop at the compare layer so a drag never turns into a swipe
  function onComparePointerDown(e: PointerEvent) {
    e.stopPropagation();
    if (e.button !== 0 || leaving) return;
    cancelAnimationFrame(splitFrame);
    splitPointer = e.pointerId;
    dragging = true;
    compareEl.setPointerCapture(e.pointerId);
    moveSplit(e);
  }

  function onComparePointerMove(e: PointerEvent) {
    e.stopPropagation();
    if (e.pointerId === splitPointer) moveSplit(e);
  }

  function onComparePointerUp(e: PointerEvent) {
    e.stopPropagation();
    if (e.pointerId !== splitPointer) return;
    splitPointer = null;
    dragging = false;
    wobbleKnob();
  }

  // Preload adjacent full-res images so next/prev are ready
  $: if (isOpen && filteredImages.length > 0) {
    for (const offset of [-1, 0, 1, 2]) {
      const idx = (activeIndex + offset + filteredImages.length) % filteredImages.length;
      preloadFullRes(idx);
    }
  }

  // --- The gallery tile a piece came from ---
  // While a piece is up as a print, its tile is lifted off the board; it reappears on close.
  let awayTile: HTMLElement | null = null;

  // Opened from somewhere other than the gallery (a sticker in the hero): that element
  // stands in as the piece's tile, so the print grows out of it and flies back to it
  let source: { el: HTMLElement; orig: number } | null = null;

  function tileFor(origIdx: number) {
    if (source && source.orig === origIdx && source.el.isConnected) return source.el;
    // A piece can have two (its tile, and a band across the page): the one that's showing
    const tiles = [...document.querySelectorAll<HTMLElement>(`[data-lightbox-index="${origIdx}"]:not(.hidden)`)];
    return tiles.find((tile) => tile.checkVisibility()) ?? tiles[0] ?? null;
  }

  function setAwayTile(tile: HTMLElement | null) {
    if (awayTile && awayTile !== tile) awayTile.style.visibility = "";
    awayTile = tile;
    if (tile) tile.style.visibility = "hidden";
  }

  $: if (isOpen && !closing) setAwayTile(tileFor(currentOrig));

  // Where a tile's frame is on screen right now, including its tilt and any hover scale
  function tileGeometry(tile: HTMLElement | null) {
    // A gallery tile's frame sits inside it; a hero sticker is its own frame
    const frameEl = tile?.querySelector<HTMLElement>(".sticker-frame") ?? tile;
    if (!frameEl) return null;
    const r = frameEl.getBoundingClientRect();
    if (!r.width || r.bottom < 0 || r.top > window.innerHeight) return null; // filtered out, or scrolled out of view

    const m = new DOMMatrix(getComputedStyle(frameEl).transform);
    return {
      cx: r.left + r.width / 2,
      cy: r.top + r.height / 2,
      w: frameEl.offsetWidth * Math.hypot(m.a, m.b),
      h: frameEl.offsetHeight * Math.hypot(m.a, m.b),
      rot: (Math.atan2(m.b, m.a) * 180) / Math.PI,
    };
  }

  // The transform that puts the print exactly on top of that tile
  function ontoTile(geo: NonNullable<ReturnType<typeof tileGeometry>>) {
    const m = moverEl.getBoundingClientRect();
    const dx = geo.cx - (m.left + m.width / 2);
    const dy = geo.cy - (m.top + m.height / 2);
    // Covers the tile: a square gallery tile crops the art, a wall print matches its shape
    const scale = Math.max(geo.w / m.width, geo.h / m.height);
    return `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) rotate(${(geo.rot - tilt).toFixed(2)}deg) scale(${scale.toFixed(4)})`;
  }

  function measureStage() {
    if (!stageEl) return;
    const cs = getComputedStyle(stageEl);
    stageW = stageEl.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    stageH = stageEl.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    narrow = window.innerWidth <= 768;
  }

  // The viewer is mounted inside <main>, which is its own layer (z-10) with the footer as a
  // sibling layer after it, so the footer would draw over even a full-screen viewer.
  // Living directly on <body> while open puts it above everything.
  function toBody(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }

  function watchStage(node: HTMLElement) {
    const observer = new ResizeObserver(measureStage);
    observer.observe(node);
    return { destroy: () => observer.disconnect() };
  }

  function centerThumb(smooth: boolean) {
    const thumb = stripEl?.children[activeIndex] as HTMLElement | undefined;
    if (!thumb) return;
    stripEl.scrollTo({
      left: thumb.offsetLeft - (stripEl.clientWidth - thumb.offsetWidth) / 2,
      behavior: smooth && !prefersReducedMotion() ? "smooth" : "auto",
    });
  }

  // --- Shareable links ---
  // While a piece is up, the address bar shows its own page (/art/<id>), so copying
  // the URL or reloading lands on that piece. Closing puts back the URL from before.
  // replaceState, not pushState: Astro's router owns back/forward, and keeps its own
  // data in history.state, so that is carried over untouched.
  let urlBeforeOpen = "";

  const pieceUrl = (id: number) => new URL(`/art/${id}`, location.origin).href;
  const urlFor = (img: (typeof images)[number]) =>
    img.page ? new URL(img.page, location.origin).href : pieceUrl(img.id);

  function setUrl(url: string) {
    if (url && url !== location.href) history.replaceState(history.state, "", url);
  }

  $: if (isOpen && !closing && currentImage) setUrl(urlFor(currentImage));

  let copied = false;
  let copiedTimer: ReturnType<typeof setTimeout>;

  async function sharePiece() {
    if (!currentImage) return;
    const url = urlFor(currentImage);

    // Phones get the system share sheet; on desktop that sheet is clunky, so just copy
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title: currentImage.title || "Art by Kostur", url });
      } catch {
        // Share sheet dismissed
      }
      return;
    }

    try {
      await navigator.clipboard.writeText(url);
    } catch {
      return;
    }
    copied = true;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => (copied = false), 1600);
  }

  // Paint chips: the current piece's main colours, read from its thumbnail. Click to copy.
  let palette: string[] = [];
  let paletteSrc = "";
  let copiedColor = "";
  let copiedColorTimer: ReturnType<typeof setTimeout>;
  const palettes = new Map<string, string[]>();

  // A piece with a vector gets its exact colours from it; the rest go by the image alone
  async function loadPalette(image: (typeof images)[number]) {
    const src = image.src;
    paletteSrc = src;
    const colors =
      palettes.get(src) ??
      (await Promise.all([getPalette(src), image.vector ? vectorText(image.vector) : ""])
        .then(([found, svg]) => snapToVector(found, svgColors(svg)))
        .catch(() => []));
    palettes.set(src, colors);
    if (paletteSrc === src) palette = colors; // unless they've moved on to another piece
  }

  $: if (isOpen && currentImage) loadPalette(currentImage);

  // Vector files' text, fetched once each. The palette asks as soon as a piece is shown, so by
  // the time Draw out is pressed it's usually already here. A failed fetch is just "".
  const vectorTexts = new Map<string, Promise<string>>();
  function vectorText(url: string) {
    if (!vectorTexts.has(url)) {
      vectorTexts.set(url, fetch(url).then((res) => (res.ok ? res.text() : "")).catch(() => ""));
    }
    return vectorTexts.get(url)!;
  }

  async function copyColor(color: string) {
    try {
      await navigator.clipboard.writeText(color);
    } catch {
      return;
    }
    copiedColor = color;
    clearTimeout(copiedColorTimer);
    copiedColorTimer = setTimeout(() => (copiedColor = ""), 1200);
  }

  // Likes: the counts load on the first open. Until then, or if they can't load, no heart shows.
  let likeCounts: Map<number, number> | null = null;
  let liked = new Set<number>();
  let likesRequested = false;
  let likeButtonEl: HTMLElement | undefined;

  async function loadLikes() {
    likesRequested = true;
    liked = readLiked();
    try {
      likeCounts = await fetchLikes();
    } catch {
      likeCounts = null;
    }
  }

  $: if (isOpen && !likesRequested) loadLikes();

  // Challenge-only pieces have no permanent id to hang a like on
  $: canLike = !!likeCounts && !!currentImage && !currentImage.page;
  $: isLiked = !!currentImage && liked.has(currentImage.id);
  $: likeCount = (currentImage && likeCounts?.get(currentImage.id)) ?? 0;

  // The like has three stages. Pressing while a stage is still playing moves on to the next;
  // pressing once it has played out takes the like back. Whatever the stage, it's one like.
  const LAST_STAGE = 3;
  const STAGE_MS = 1150;
  const FINAL_STAGE_MS = 1900;
  const LIKE_RED = "#e5233f";
  const STAGE_COLORS = ["var(--accent-color)", `color-mix(in srgb, var(--accent-color) 50%, ${LIKE_RED})`, LIKE_RED];
  const STAGE_SIZES = [0.2, 0.3, 0.42]; // of the art's short side
  const centered = "translate(-50%, -50%)";

  let combo = { id: -1, stage: 0, until: -Infinity };
  let isLoved = false; // the button matches the stamp during the last stage
  let lovedTimer: ReturnType<typeof setTimeout>;
  let cornerHeart: { el: HTMLElement; size: number; tilt: number } | null = null;

  const inCombo = () => combo.id === currentImage?.id && performance.now() < combo.until && !prefersReducedMotion();

  // The effects are built here rather than in the markup because every piece is thrown its own
  // way and removes itself
  function addEffect(parent: HTMLElement, x: number, y: number, css: string, html = "") {
    const el = document.createElement("span");
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = `position:fixed;left:${x}px;top:${y}px;pointer-events:none;${css}`;
    el.innerHTML = html;
    parent.appendChild(el);
    return el;
  }

  const heartSvg = (fill: string) =>
    `<svg viewBox="0 0 24 24" width="100%" height="100%" style="fill:${fill}"><path d="${HEART_PATH}"></path></svg>`;

  // The heart on the art's corner: slams on at the first stage, then grows from where it is
  function growCornerHeart(stage: number, box: DOMRect, duration: number) {
    const size = Math.max(70, Math.min(box.width, box.height) * STAGE_SIZES[stage - 1]);
    const tilt = stage === 1 || !cornerHeart ? (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 8) : cornerHeart.tilt;
    const previous = stage > 1 ? cornerHeart : null;
    cornerHeart?.el.remove();

    const el = addEffect(
      dialogEl,
      box.right - size * 0.42,
      box.top + size * 0.42,
      `z-index:4;width:${size}px;height:${size}px;filter:drop-shadow(5px 5px 0 var(--edge-color));`,
      heartSvg(STAGE_COLORS[stage - 1]),
    );
    const held = `${centered} scale(1) rotate(${tilt}deg)`;
    const arrival = previous
      ? [
          { transform: `${centered} scale(${previous.size / size}) rotate(${tilt}deg)`, easing: "cubic-bezier(0.2, 0.9, 0.3, 1)" },
          { transform: `${centered} scale(1.15) rotate(${tilt}deg)`, offset: 0.1, easing: "ease-out" },
        ]
      : [
          { transform: `${centered} scale(3) rotate(${tilt * 3}deg)`, opacity: 0, easing: "cubic-bezier(0.55, 0, 0.9, 0.4)" },
          { transform: `${centered} scale(0.82, 0.72) rotate(${tilt}deg)`, opacity: 1, offset: 0.15, easing: "cubic-bezier(0.34, 1.8, 0.64, 1)" },
        ];
    el.animate(
      [
        ...arrival,
        { transform: held, opacity: 1, offset: 0.3 },
        { transform: held, opacity: 1, offset: 0.75, easing: "ease-in" },
        { transform: `${centered} translateY(-${size * 0.6}px) scale(1.1) rotate(${tilt * 3}deg)`, opacity: 0 },
      ],
      { duration },
    ).onfinish = () => el.remove();
    cornerHeart = { el, size, tilt };
  }

  // Hearts and a ring go off from behind the art. Behind it in the stage: the print's layer is above.
  function burstBehindArt(stage: number, box: DOMRect) {
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const longSide = Math.max(box.width, box.height);

    const ring = addEffect(
      stageEl,
      x,
      y,
      `z-index:0;width:${longSide}px;height:${longSide}px;border-radius:50%;border:10px solid ${STAGE_COLORS[stage - 1]};`,
    );
    ring.animate(
      [
        { transform: `${centered} scale(0.8)`, opacity: 1 },
        { transform: `${centered} scale(${1.2 + stage * 0.2})`, opacity: 0, borderWidth: "1px" },
      ],
      { duration: 560, easing: "cubic-bezier(0.1, 0.7, 0.3, 1)" },
    ).onfinish = () => ring.remove();

    const colors = [LIKE_RED, "var(--accent-color)", "var(--paper)"];
    for (let i = 0; i < [18, 30, 60][stage - 1]; i++) {
      const size = 14 + Math.random() * 26;
      const heart = addEffect(
        stageEl,
        x,
        y,
        `z-index:0;width:${size}px;height:${size}px;filter:drop-shadow(2px 2px 0 var(--edge-color));`,
        heartSvg(colors[i % colors.length]),
      );
      const angle = Math.random() * Math.PI * 2;
      const reach = longSide * 0.6 + Math.random() * (120 + stage * 80);
      const dx = Math.cos(angle) * reach;
      const dy = Math.sin(angle) * reach;
      const fall = 130 + Math.random() * 240;
      const spin = (Math.random() < 0.5 ? -1 : 1) * (120 + Math.random() * 360);
      heart.animate(
        [
          { transform: `${centered} scale(0.4)`, easing: "cubic-bezier(0.1, 0.9, 0.25, 1)" },
          { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1.1) rotate(${spin / 3}deg)`, opacity: 1, offset: 0.4, easing: "ease-in" },
          { transform: `translate(calc(-50% + ${dx * 1.15}px), calc(-50% + ${dy + fall}px)) scale(0.75) rotate(${spin}deg)`, opacity: 0 },
        ],
        { duration: 900 + Math.random() * 600 },
      ).onfinish = () => heart.remove();
    }
  }

  function stampLovedIt(box: DOMRect) {
    const stamp = addEffect(
      dialogEl,
      box.left + box.width / 2,
      box.top + box.height / 2,
      `z-index:5;padding:0.5em 0.8em 0.3em;border-radius:8px;background:${LIKE_RED};color:var(--paper);box-shadow:8px 8px 0 var(--edge-color);font-family:var(--font-accent);font-size:${Math.max(32, box.width * 0.13)}px;line-height:1;letter-spacing:0.02em;white-space:nowrap;`,
      "LOVED IT!",
    );
    stamp.animate(
      [
        { transform: `${centered} scale(5) rotate(-24deg)`, opacity: 0, easing: "cubic-bezier(0.55, 0, 0.9, 0.4)" },
        { transform: `${centered} scale(0.85, 0.75) rotate(-8deg)`, opacity: 1, offset: 0.1, easing: "cubic-bezier(0.34, 1.8, 0.64, 1)" },
        { transform: `${centered} scale(1) rotate(-8deg)`, opacity: 1, offset: 0.2 },
        { transform: `${centered} scale(1) rotate(-8deg)`, opacity: 1, offset: 0.82, easing: "ease-in" },
        { transform: `${centered} translateY(-90px) scale(1.2) rotate(4deg)`, opacity: 0 },
      ],
      { duration: FINAL_STAGE_MS },
    ).onfinish = () => stamp.remove();
  }

  function playStage(stage: number) {
    const isFinal = stage === LAST_STAGE;
    const duration = isFinal ? FINAL_STAGE_MS : STAGE_MS;
    combo.stage = stage;
    combo.until = performance.now() + duration;
    navigator.vibrate?.(15 + stage * 15);
    if (prefersReducedMotion()) return;

    const box = moverEl.querySelector(".print-art")!.getBoundingClientRect();
    growCornerHeart(stage, box, duration);
    burstBehindArt(stage, box);
    // The heart on the button jumps (the button itself is a full-width row)
    likeButtonEl?.querySelector("svg")?.animate(
      [
        { transform: "rotate(2deg) scale(1)" },
        { transform: `rotate(-10deg) scale(${1.25 + stage * 0.15})`, offset: 0.35 },
        { transform: "rotate(2deg) scale(1)" },
      ],
      { duration: 460, easing: "ease-out" },
    );

    if (isFinal) {
      isLoved = true;
      clearTimeout(lovedTimer);
      lovedTimer = setTimeout(() => (isLoved = false), FINAL_STAGE_MS);
      stampLovedIt(box);
      // The print shakes as the stamp lands
      moverEl.animate(
        [-16, 14, -11, 9, -6, 4, 0].map((px, i) => ({ transform: `translateX(${px}px) rotate(${(px / 8).toFixed(2)}deg)`, offset: (i + 1) / 7 })),
        { duration: 520, delay: 190, easing: "ease-out" },
      );
    } else {
      // The print takes the hit
      moverEl.animate(
        [
          { transform: "none" },
          { transform: `translateY(${6 + stage * 4}px) scale(${1 - stage * 0.018})`, offset: 0.25 },
          { transform: "translateY(-4px) scale(1.01)", offset: 0.6 },
          { transform: "none" },
        ],
        { duration: 480, easing: "ease-out" },
      );
    }
    document.dispatchEvent(new CustomEvent("likes:cheer", { detail: { big: isFinal } })); // the desk mascot
  }

  // A press during a stage: on to the next one (the last just plays out)
  function nextStage() {
    if (combo.stage < LAST_STAGE) playStage(combo.stage + 1);
  }

  function toggleLike() {
    if (!isLiked) likePiece();
    else if (inCombo()) nextStage();
    else unlikePiece();
  }

  // One save at a time, so a quick like-then-unlike can't reach the database out of order
  let likeSaving = false;

  async function unlikePiece() {
    if (likeSaving || !likeCounts || !currentImage) return;
    const id = currentImage.id;
    const before = likeCounts.get(id) ?? 0;

    likeSaving = true;
    likeCounts = likeCounts.set(id, Math.max(before - 1, 0));
    liked.delete(id);
    liked = liked;
    try {
      const total = await removeLike(id);
      likeCounts = likeCounts.set(id, total);
      saveLiked(liked);
      document.dispatchEvent(new CustomEvent("likes:changed", { detail: { id, total } }));
    } catch {
      liked = liked.add(id);
      likeCounts = likeCounts.set(id, before);
    } finally {
      likeSaving = false;
    }
  }

  async function likePiece() {
    if (likeSaving || !canLike || !likeCounts || !currentImage || liked.has(currentImage.id)) return;
    const id = currentImage.id;
    combo.id = id;
    playStage(1);
    const before = likeCounts.get(id) ?? 0;

    // Show it right away; undo below if it doesn't save
    likeSaving = true;
    likeCounts = likeCounts.set(id, before + 1);
    liked = liked.add(id);
    try {
      const total = await addLike(id);
      likeCounts = likeCounts.set(id, total);
      saveLiked(liked);
      document.dispatchEvent(new CustomEvent("likes:changed", { detail: { id, total } })); // updates the gallery tile
    } catch {
      liked.delete(id);
      liked = liked;
      likeCounts = likeCounts.set(id, before);
    } finally {
      likeSaving = false;
    }
  }

  function lockPage(locked: boolean) {
    document.body.style.overflow = locked ? "hidden" : "";
    if (locked) window.lenis?.stop();
    else window.lenis?.start();
    document.querySelector("nav")?.classList.toggle("lightbox-hidden", locked);
  }

  async function open(index: number, filter?: string, sourceEl?: HTMLElement, order?: number[]) {
    if (isOpen) return;
    source = sourceEl ? { el: sourceEl, orig: index } : null;

    // Build filtered subset: the order given (Most loved), or the current gallery tag
    if (order) {
      filteredMap = order;
      filteredImages = order.map((i) => images[i]);
    } else if (filter && filter !== "all") {
      filteredMap = [];
      filteredImages = images.filter((img, i) => {
        if (img.tags.includes(filter)) {
          filteredMap.push(i);
          return true;
        }
        return false;
      });
    } else {
      filteredImages = images;
      filteredMap = images.map((_, i) => i);
    }

    // Find where the clicked image lands in the filtered list
    const filteredIndex = filteredMap.indexOf(index);
    activeIndex = filteredIndex >= 0 ? filteredIndex : 0;

    tagOpen = false;
    details = false;
    jumping = false;
    closing = false;
    ready = false;
    shown = false;
    copied = false;
    stopCompare();
    returnFocus = document.activeElement as HTMLElement | null;
    // Arriving on a piece's own page, closing should leave you on the home page
    urlBeforeOpen = location.pathname.startsWith("/art/") ? location.origin + "/" : location.href;

    // Check for the sharp version before the viewer first draws, so a cached one shows sharp straight away
    preloadOrig(filteredMap[activeIndex]);

    isOpen = true;
    lockPage(true);

    // Mount, then size the print, so its resting place is known before it flies there
    await tick();
    measureStage();
    await tick();
    centerThumb(false);
    dialogEl?.focus({ preventScroll: true });

    const geo = tileGeometry(tileFor(currentOrig));
    shown = true;
    ready = true;
    if (prefersReducedMotion()) return;

    if (geo) {
      // Grow from the tile's spot on the board
      moverEl.animate([{ transform: ontoTile(geo) }, { transform: "none" }], {
        duration: 480,
        easing: "cubic-bezier(0.3, 1.3, 0.5, 1)",
      });
    } else {
      moverEl.animate(
        [
          { opacity: 0, transform: "translateY(-40px) scale(0.9) rotate(-6deg)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 380, easing: OVERSHOOT },
      );
    }
  }

  async function close() {
    if (!isOpen || closing) return;
    closing = true;
    stopDrawOut();
    details = false;
    drag = null;
    navToken++;
    // Mid-comparison: lay the divider back off this piece while the print flies home,
    // so it lands on its tile as just this piece
    leaveCompare(260);

    if (moverEl) {
      moverEl.getAnimations().forEach((a) => a.cancel());
      moverEl.style.transform = "";

      if (!prefersReducedMotion()) {
        // Settle back onto its tile if that tile is on screen, otherwise just drop away
        const geo = tileGeometry(tileFor(currentOrig));
        const leave = geo
          ? moverEl.animate([{ transform: "none" }, { transform: ontoTile(geo) }], {
              duration: 380,
              easing: "cubic-bezier(0.5, 0, 0.2, 1)",
              fill: "forwards",
            })
          : moverEl.animate(
              [
                { opacity: 1, transform: "none" },
                { opacity: 0, transform: "translateY(36px) scale(0.9) rotate(5deg)" },
              ],
              { duration: 240, easing: "ease-in", fill: "forwards" },
            );
        try {
          await leave.finished;
        } catch {
          // Cancelled: fall through and close anyway
        }
      }
    }

    setAwayTile(null);
    source = null;
    isOpen = false;
    stopCompare();
    closing = false;
    ready = false;
    shown = false;
    navBusy = false;
    lockPage(false);
    setUrl(urlBeforeOpen);
    returnFocus?.focus({ preventScroll: true });
    returnFocus = null;
  }

  // --- Moving between pieces ---
  let navToken = 0; // bumped on every move, so an older move knows it was overtaken
  let navBusy = false;
  let navTarget = 0; // where a move under way is heading: quick clicks count on from there

  function step(dir: number, fromX = 0) {
    const n = filteredImages.length;
    goTo(((navBusy ? navTarget : activeIndex) + dir + n) % n, dir, fromX);
  }

  // --- Typing a piece's number into the counter ---
  let jumping = false;
  let jumpValue = "";

  const focusAndSelect = (node: HTMLInputElement) => {
    node.focus({ preventScroll: true });
    node.select();
  };

  function startJump() {
    jumpValue = String(activeIndex + 1);
    jumping = true;
  }

  async function endJump() {
    jumping = false;
    await tick();
    dialogEl?.focus({ preventScroll: true }); // back to the viewer, so the arrow keys carry on
  }

  function commitJump() {
    const typed = Number(jumpValue);
    if (jumpValue) {
      // A number past either end means that end
      const idx = Math.min(Math.max(typed, 1), filteredImages.length) - 1;
      goTo(idx, idx > activeIndex ? 1 : -1);
    }
    endJump();
  }

  // Stops here, so typing can't move the piece, and Esc leaves the box rather than the viewer
  function onJumpKeydown(e: KeyboardEvent) {
    if (e.key === "Tab") return;
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault(); // or this same press goes on to click the counter, once focus is back on it
      commitJump();
    } else if (e.key === "Escape") endJump();
  }

  // The current print slides off one side and the next one is dealt in from the other.
  // `fromX` is where a swipe let go, so the exit carries on from under the finger.
  async function goTo(idx: number, dir: number, fromX = 0) {
    if (closing || filteredImages.length < 2 || idx === activeIndex) return;

    const token = ++navToken;
    navTarget = idx;
    const reduce = prefersReducedMotion();
    // Already mid-move (held arrow key, fast clicks): skip the exit so it never lags behind
    const skipExit = navBusy || reduce;
    navBusy = true;

    const far = Math.max(stageW * 0.6, 320);
    moverEl.getAnimations().forEach((a) => a.cancel());

    if (!skipExit) {
      try {
        await moverEl.animate(
          [
            { transform: `translateX(${fromX}px) rotate(${fromX * 0.03}deg)`, opacity: 1 },
            { transform: `translateX(${-dir * far}px) rotate(${-dir * 14}deg)`, opacity: 0 },
          ],
          { duration: 170, easing: "cubic-bezier(0.5, 0, 0.9, 0.4)", fill: "forwards" },
        ).finished;
      } catch {
        // Cancelled by a newer move
      }
      if (token !== navToken) return;
    }

    activeIndex = idx;
    stopCompare();
    await tick();
    centerThumb(true);
    if (token !== navToken) return;

    moverEl.getAnimations().forEach((a) => a.cancel());
    if (!reduce) {
      try {
        await moverEl.animate(
          [
            { transform: `translateX(${dir * far * 0.7}px) rotate(${dir * 10}deg)`, opacity: 0 },
            { transform: "none", opacity: 1 },
          ],
          { duration: 340, easing: OVERSHOOT },
        ).finished;
      } catch {
        // Cancelled by a newer move
      }
    }
    if (token === navToken) navBusy = false;
  }

  // --- Swipe / drag the print sideways ---
  let drag: { id: number; x: number; y: number; dx: number; active: boolean } | null = null;

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0 || closing || comparing) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, active: false };
  }

  function onPointerMove(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;

    if (!drag.active) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy)) return;
      drag.active = true;
      moverEl.setPointerCapture(e.pointerId);
      moverEl.getAnimations().forEach((a) => a.cancel());
    }

    drag.dx = dx;
    moverEl.style.transform = `translateX(${dx}px) rotate(${dx * 0.03}deg)`;
  }

  // Double-tap the print to like it, then keep tapping for the next stages
  let lastTap = { time: -Infinity, x: 0, y: 0 };

  function onTap(e: PointerEvent) {
    // While a stage plays, every tap on the print moves it on
    if (isLiked && inCombo()) return nextStage();
    const isDouble = e.timeStamp - lastTap.time < 300 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40;
    lastTap = { time: isDouble ? -Infinity : e.timeStamp, x: e.clientX, y: e.clientY };
    if (isDouble) likePiece();
  }

  function onPointerUp(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    const { dx, active } = drag;
    drag = null;
    if (!active) {
      if (e.type === "pointerup" && e.pointerType === "touch") onTap(e);
      return;
    }

    moverEl.style.transform = "";
    const threshold = Math.min(110, stageW * 0.22);
    if (Math.abs(dx) > threshold && filteredImages.length > 1) {
      step(dx < 0 ? 1 : -1, dx);
    } else {
      // Not far enough: spring back
      moverEl.animate(
        [{ transform: `translateX(${dx}px) rotate(${dx * 0.03}deg)` }, { transform: "none" }],
        { duration: 300, easing: OVERSHOOT },
      );
    }
  }

  function onStripWheel(e: WheelEvent) {
    stripEl.scrollLeft += e.deltaY + e.deltaX;
  }

  function handleKeydown(event: KeyboardEvent) {
    if (!isOpen) return;

    // Arrow keys on the then/now divider move the divider, not the piece
    const onDivider = (event.target as HTMLElement | null)?.classList?.contains("compare-range");

    if (event.key === "Escape") {
      if (details) closeDetails();
      else close();
    } else if (details && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
      // In Details the arrows go through the finished piece and its WIP shots instead
      event.preventDefault();
      const count = detailShots.length;
      showShot((detailShown + (event.key === "ArrowRight" ? 1 : -1) + count) % count);
    } else if (onDivider && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
      return;
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      step(1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      step(-1);
    } else if (event.key === "Tab" && dialogEl) {
      // Keep focus inside the viewer while it is open
      const focusable = [...dialogEl.querySelectorAll<HTMLElement>('button:not([tabindex="-1"])')].filter(
        (el) => el.offsetParent !== null && !el.closest("[inert]"),
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;

      if (event.shiftKey && (current === first || current === dialogEl)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  onMount(() => {
    window.addEventListener("keydown", handleKeydown);

    const handleLightboxOpen = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      // The gallery sends its tile's index; elsewhere (the hero) sends the piece's id
      const index = detail.id != null ? origById.get(detail.id) : detail.index;
      if (index == null) return;
      open(index, detail.filter, detail.source, detail.order);
    };
    document.addEventListener("lightbox:open", handleLightboxOpen);

    // A shared link: /art/<id> sends visitors here as /?art=<id>. Put the piece's own
    // address back in the bar (closing then leaves you on the home page) and open it.
    const shared = new URLSearchParams(location.search).get("art");
    if (shared != null) {
      const sharedIndex = origById.get(Number(shared));
      if (sharedIndex != null) {
        history.replaceState(history.state, "", pieceUrl(Number(shared)));
        open(sharedIndex);
      } else {
        history.replaceState(history.state, "", location.pathname + location.hash);
      }
    }

    return () => {
      clearTimeout(copiedTimer);
      cancelAnimationFrame(splitFrame);
      window.removeEventListener("keydown", handleKeydown);
      document.removeEventListener("lightbox:open", handleLightboxOpen);

      if (isOpen) {
        setAwayTile(null);
        lockPage(false);
      }
    };
  });
</script>

{#if isOpen}
  <div
    use:toBody
    bind:this={dialogEl}
    class="lb"
    class:is-ready={ready}
    class:is-closing={closing}
    role="dialog"
    aria-modal="true"
    data-lenis-prevent
    aria-label={currentImage?.title ? `Artwork: ${currentImage.title}` : "Artwork viewer"}
    tabindex="-1"
    style="--block:{currentImage?.accent ?? palette[0] ?? 'var(--accent-color)'};"
  >
    <!-- The page behind gives way to a scene painted from the piece, as at the top of the home page -->
    <div class="lb-scene" aria-hidden="true">
      <div class="scene-rim"></div>
      <div class="scene-paint">
        <div class="scene-plane"></div>
        <div class="scene-ghost">
          {#key currentOrig}
            <img src={currentImage?.src} alt="" in:fade={{ duration: prefersReducedMotion() ? 0 : 450 }} />
          {/key}
        </div>
        <div class="scene-sliver"></div>
        <div class="scene-dots"></div>
      </div>
    </div>

    <div class="lb-actions">
      <button class="lb-label lb-share" class:is-on={copied} on:click={sharePiece}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          {#if copied}
            <polyline points="5 12.5 10 17.5 19 7"></polyline>
          {:else}
            <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"></path>
            <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"></path>
          {/if}
        </svg>
        <span class="lb-label-text" aria-live="polite">{copied ? "Link copied" : "Share"}</span>
      </button>

      <button class="lb-close" on:click={close} aria-label="Close">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
      </button>
    </div>

    <p class="lb-counter" class:is-jumping={jumping} aria-live="polite" inert={details || undefined}>
      {#if jumping}
        <input
          class="lb-counter-input"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          aria-label={`Piece number, 1 to ${filteredImages.length}`}
          maxlength={String(filteredImages.length).length}
          style="width:{String(filteredImages.length).length + 0.6}ch;"
          value={jumpValue}
          use:focusAndSelect
          on:input={(e) => (e.currentTarget.value = jumpValue = e.currentTarget.value.replace(/\D/g, ""))}
          on:keydown={onJumpKeydown}
          on:blur={() => (jumping = false)}
        />
      {:else if filteredImages.length > 1}
        <button class="lb-counter-now" on:click={startJump} aria-label={`Piece ${activeIndex + 1}. Jump to another piece`}>
          {activeIndex + 1}
        </button>
      {:else}
        {activeIndex + 1}
      {/if}<span class="lb-counter-total">/ {filteredImages.length}</span>
    </p>

    <div class="lb-body">
    <div class="lb-stage" bind:this={stageEl} use:watchStage inert={details || undefined}>
      <!-- Each arrow's button is its whole half of the stage, under the print, so that a click
           anywhere beside the art still moves on instead of missing -->
      {#if filteredImages.length > 1}
        <button class="lb-arrow lb-arrow--prev" on:click={() => step(-1)} aria-label="Previous piece">
          <span class="lb-arrow-face">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="15 5 8 12 15 19"></polyline>
            </svg>
          </span>
        </button>
      {/if}

      <!-- Outer layer is moved by script (grow, swipe, deal); the print inside keeps its own tilt -->
      <div
        class="lb-mover"
        class:is-shown={shown}
        class:is-moving={navBusy}
        bind:this={moverEl}
        on:pointerdown={onPointerDown}
        on:pointermove={onPointerMove}
        on:pointerup={onPointerUp}
        on:pointercancel={onPointerUp}
      >
        <span class="print-block" aria-hidden="true"></span>
        <div class="print" style="--tilt:{tilt}deg; --frame:{frame}px;">
          <div class="print-art" style="width:{art.w}px; height:{art.h}px;">
            {#if comparing && partner}
              <div
                class="compare"
                class:is-leaving={leaving}
                class:is-dragging={dragging}
                bind:this={compareEl}
                on:pointerdown={onComparePointerDown}
                on:pointermove={onComparePointerMove}
                on:pointerup={onComparePointerUp}
                on:pointercancel={onComparePointerUp}
              >
                <!-- Underneath: the original -->
                <div class="sheet">
                  <img
                    src={loadedFullRes.has(thenOrig) ? images[thenOrig].fullSrc : images[thenOrig].src}
                    alt={`Then: ${images[thenOrig].title || "the original"}${compareDates ? `, ${compareDates.then}` : ""}`}
                    class="sheet-img"
                    style={coverStyle(thenOrig, art.w, art.h, zoom)}
                    draggable="false"
                  />
                  <span class="compare-tab compare-tab--then" aria-hidden="true"
                    >then{#if compareDates}<span class="compare-date">{compareDates.then}</span>{/if}</span
                  >
                </div>

                <!-- On top: the redraw, cut away left of the divider -->
                <div
                  class="sheet"
                  style="clip-path: polygon({dividerX - reach}px 0, 100% 0, 100% 100%, {dividerX + reach}px 100%);"
                >
                  <img
                    src={loadedFullRes.has(nowOrig) ? images[nowOrig].fullSrc : images[nowOrig].src}
                    alt={`Now: ${images[nowOrig].title || "the redraw"}${compareDates ? `, ${compareDates.now}` : ""}`}
                    class="sheet-img"
                    style={coverStyle(nowOrig, art.w, art.h, zoom)}
                    draggable="false"
                  />
                  <span class="compare-tab compare-tab--now" aria-hidden="true"
                    >now{#if compareDates}<span class="compare-date">{compareDates.now}</span>{/if}</span
                  >
                </div>

                <!-- The divider: a line along the cut, long enough to cross the frame at its slant -->
                <span
                  class="compare-line"
                  style="left:{dividerX}px; height:{2 * (art.w + art.h)}px; transform:translate(-50%, -50%) rotate({-DIVIDER_ANGLE}deg);"
                  aria-hidden="true"
                ></span>

                <input
                  class="compare-range"
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  bind:value={split}
                  aria-label="How much of the original to show"
                />
                <span class="compare-knob" style="left:{dividerX}px;" bind:this={knobEl} aria-hidden="true">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="9 6 3 12 9 18"></polyline>
                    <polyline points="15 6 21 12 15 18"></polyline>
                  </svg>
                </span>
              </div>
            {:else}
              {#key currentOrig}
                <img
                  src={isSharp ? currentImage?.fullSrc : currentImage?.src}
                  alt={currentImage?.title || "Artwork"}
                  class="print-img"
                  class:is-thumb={!isSharp}
                  style="--thumb-blur:{thumbBlur.toFixed(2)}px; --thumb-zoom:{(1 + thumbBlur * 0.0075).toFixed(4)};"
                  decoding="async"
                  draggable="false"
                />
              {/key}
            {/if}
          </div>

          {#if drawPlaying && drawHere && !details}
            <div class="dt-draw dt-draw--main" bind:this={drawEl} aria-hidden="true"></div>
          {/if}

        </div>
      </div>

      {#if filteredImages.length > 1}
        <button class="lb-arrow lb-arrow--next" on:click={() => step(1)} aria-label="Next piece">
          <span class="lb-arrow-face">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="9 5 16 12 9 19"></polyline>
            </svg>
          </span>
        </button>
      {/if}
    </div>

    <!-- The piece's card: what it is, what you can do with it, its colours. Beside the art on a
         wide screen; under it on a phone, where the description folds away. -->
    <aside
      class="lb-info"
      class:is-open={tagOpen}
      inert={details || undefined}
      aria-label="About this piece"
    >
      {#key currentOrig}
        <div class="info-text" in:fade={{ duration: prefersReducedMotion() ? 0 : 180 }}>
          <div class="info-head">
            <span class="info-dot" aria-hidden="true"></span>
            <div class="info-name">
              <h2 class="info-title">{currentImage?.title || "Untitled"}</h2>
              {#if currentImage?.date}
                <p class="info-date">{currentImage.date}</p>
              {/if}
            </div>
            {#if hasDetails}
              <button
                class="info-toggle"
                on:click={() => (tagOpen = !tagOpen)}
                aria-expanded={tagOpen}
                aria-controls="lb-info-more"
                aria-label={tagOpen ? "Less about this piece" : "More about this piece"}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </button>
            {/if}
          </div>

          {#if hasDetails}
            <div class="info-more" id="lb-info-more">
              <div class="info-more-inner">
                {#if partner}
                  <p class="info-redraw">
                    {currentIsRedraw
                      ? `A redraw of ${partner.title || "an older piece"}`
                      : `Redrawn later as ${partner.title || "a newer piece"}`}
                  </p>
                {/if}
                {#if currentImage?.description}
                  <p class="info-description">{currentImage.description}</p>
                {/if}
                {#if currentImage?.tags?.length}
                  <ul class="info-tags" aria-label="Categories">
                    {#each currentImage.tags as tag}
                      <li>{tag}</li>
                    {/each}
                  </ul>
                {/if}
              </div>
            </div>
          {/if}
        </div>
      {/key}

      {#if partner || canLike || hasExtras || drawHere}
        <div class="info-actions">
          {#if canLike}
            <button
              class="info-btn lb-like"
              bind:this={likeButtonEl}
              class:is-on={isLiked}
              class:is-loved={isLoved}
              aria-pressed={isLiked}
              aria-label={`Like this piece, ${likeCount} ${likeCount === 1 ? "like" : "likes"}`}
              on:click={toggleLike}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill={isLiked ? "currentColor" : "none"} stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d={HEART_PATH}></path>
              </svg>
              <span class="info-btn-text">{isLiked ? "Liked" : "Like"}</span>
              <span class="info-btn-end">{likeCount}</span>
            </button>
          {/if}

          {#if partner}
            <button
              class="info-btn lb-compare"
              class:is-on={comparing && !leaving}
              aria-pressed={comparing && !leaving}
              on:click={toggleCompare}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="12" y1="3" x2="12" y2="21"></line>
                <polyline points="7 8 3 12 7 16"></polyline>
                <polyline points="17 8 21 12 17 16"></polyline>
              </svg>
              <span class="info-btn-text">Then &amp; now</span>
            </button>
          {/if}

          {#if drawHere && !comparing}
            <button class="info-btn" class:is-on={drawPlaying} aria-pressed={drawPlaying} on:click={playDrawOut}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 20h9"></path>
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"></path>
              </svg>
              <span class="info-btn-text">Draw out</span>
            </button>
          {/if}

          {#if hasExtras}
            <button class="info-btn lb-more" bind:this={detailsButtonEl} on:click={openDetails}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polygon points="12 3 21 8 12 13 3 8 12 3"></polygon>
                <polyline points="3 13 12 18 21 13"></polyline>
              </svg>
              <span class="info-btn-text">Details</span>
              <svg class="info-btn-end" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="9 5 16 12 9 19"></polyline>
              </svg>
            </button>
          {/if}
        </div>
      {/if}

      {#if palette.length && !comparing}
        <div class="palette" role="group" aria-label="Colours in this piece">
          {#each palette as color (color)}
            <button
              class="chip"
              style="--chip:{color};"
              aria-label={`Copy colour ${color}`}
              on:click={() => copyColor(color)}
            >
              <span class="chip-hex" class:is-on={copiedColor === color} aria-live="polite">
                {copiedColor === color ? "copied!" : color}
              </span>
            </button>
          {/each}
        </div>
      {/if}
    </aside>
    </div>

    {#if filteredImages.length > 1}
      <div class="lb-dock" inert={details || undefined}>
      <div class="lb-strip" bind:this={stripEl} on:wheel|preventDefault={onStripWheel}>
        {#each filteredImages as image, i}
          <button
            class="thumb"
            class:is-active={i === activeIndex}
            on:click={() => goTo(i, i > activeIndex ? 1 : -1)}
            aria-label={image.title || "Untitled artwork"}
            aria-current={i === activeIndex ? "true" : undefined}
            tabindex={i === activeIndex ? 0 : -1}
          >
            <!-- loading must come before src: attributes are applied in order, and a src
                 set first starts downloading before the browser knows it is lazy -->
            <img loading="lazy" decoding="async" src={image.src} alt="" draggable="false" />
          </button>
        {/each}
      </div>
      </div>
    {/if}

    {#if details && currentImage}
      <div
        class="lb-details"
        bind:this={detailsEl}
        style="--ratio:{currentImage.width / currentImage.height}; --tilt:{tilt}deg;"
        transition:fly={{ y: 30, duration: prefersReducedMotion() ? 0 : 260 }}
      >
        <div class="dt-head">
          <button class="lb-label dt-back" on:click={closeDetails}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="15 5 8 12 15 19"></polyline>
            </svg>
            <span class="lb-label-text">Back</span>
          </button>
          <h2 class="dt-title">{currentImage.title || "Untitled"}</h2>
        </div>

        <div class="dt-main">
          <figure class="dt-print">
            <span class="print-block" aria-hidden="true"></span>
            {#key detailShown}
              <img
                src={detailShot.fullSrc}
                alt={detailShown === 0
                  ? currentImage.title || "Artwork"
                  : `${currentImage.title || "Artwork"}, ${detailShot.label}`}
                draggable="false"
                in:fade={{ duration: prefersReducedMotion() ? 0 : 180 }}
              />
            {/key}
            {#if drawPlaying}
              <div class="dt-draw" bind:this={drawEl} aria-hidden="true"></div>
            {/if}
            {#if currentImage.vector}
              <button class="lb-label dt-draw-play" class:is-on={drawPlaying} on:click={playDrawOut}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 20h9"></path>
                  <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"></path>
                </svg>
                <span class="lb-label-text">Draw out</span>
              </button>
            {/if}
            <figcaption class="dt-caption" aria-live="polite">
              {detailShot.label}{#if detailShown > 0}<span class="dt-caption-of">of {detailShots.length - 1}</span>{/if}
            </figcaption>
          </figure>

          {#if detailShots.length > 1}
            <div class="dt-side">
              <ul class="dt-shots" aria-label="The finished piece and its work in progress">
                {#each detailShots as shot, i}
                  <li>
                    <button
                      class="dt-shot"
                      class:is-active={i === detailShown}
                      aria-pressed={i === detailShown}
                      on:click={() => showShot(i)}
                    >
                      <img loading="lazy" decoding="async" src={shot.src} alt="" draggable="false" />
                      <span>{shot.label}</span>
                    </button>
                  </li>
                {/each}
              </ul>
            </div>
          {/if}
        </div>

      </div>
    {/if}
  </div>
{/if}

<style>
  .lb {
    --paper: var(--text-color);
    --ink: var(--primary-color);
    --chrome: 0; /* opacity of everything that isn't the print itself */
    /* The app's frosted capsules, as on the home page */
    --glass: rgb(18 16 22 / 0.78);
    --glass-hover: rgb(44 40 50 / 0.86);
    --glass-line: rgb(244 240 232 / 0.08);
    --glass-shadow: 0 10px 30px rgb(0 0 0 / 0.4);
    --ui-font: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;

    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    flex-direction: column;
    outline: none;
    font-family: var(--ui-font);
  }

  /* Every control is a frosted capsule; picked or on, it turns cream */
  .lb-close,
  .lb-label,
  .lb-counter,
  .lb-arrow-face,
  .compare-tab,
  .chip-hex,
  .dt-caption {
    border: 1px solid var(--glass-line);
    background: var(--glass);
    color: var(--paper);
    box-shadow: var(--glass-shadow);
    backdrop-filter: blur(22px) saturate(1.8);
    -webkit-backdrop-filter: blur(22px) saturate(1.8);
  }

  .lb.is-ready {
    --chrome: 1;
  }

  .lb.is-closing {
    --chrome: 0;
  }

  /* The scene: planes in dark shades of the piece's boldest colour, a faded copy of it behind the
     card, screentone, and a slanted cut above the strip. The same recipe as painted-scene.astro. */
  .lb-scene {
    --deep: oklch(from var(--block) 0.28 min(c, 0.09) var(--shade-hue));
    --mid: oklch(from var(--block) 0.34 min(c, 0.11) var(--shade-hue));

    position: absolute;
    inset: 0;
    overflow: hidden;
    background: var(--primary-color);
    opacity: var(--chrome);
    transition: opacity 0.3s ease;
  }

  .lb-scene div {
    position: absolute;
    inset: 0;
    transition: background-color 0.5s ease;
  }

  .scene-rim {
    background: var(--block);
    clip-path: polygon(0 0, 100% 0, 100% calc(100% - 44px - 4.4vw), 0 calc(100% - 30px));
  }

  .scene-paint {
    background: var(--deep);
    clip-path: polygon(0 0, 100% 0, 100% calc(100% - 62px - 4.4vw), 0 calc(100% - 38px));
  }

  .scene-plane {
    background: var(--mid);
    clip-path: polygon(0 0, 44% 0, 26% 100%, 0 100%);
  }

  .scene-sliver {
    background: var(--block);
    clip-path: polygon(81% 0, 82.4% 0, 70.4% 100%, 69% 100%);
  }

  .scene-ghost {
    background: var(--mid);
    clip-path: polygon(82.4% 0, 100% 0, 100% 100%, 70.4% 100%);
  }

  .scene-ghost img {
    position: absolute;
    top: 0;
    left: 87%;
    width: auto;
    min-width: 36vw;
    max-width: none;
    height: 60%; /* down to about where the card starts, so faces stay clear of it */
    aspect-ratio: 1;
    object-fit: cover;
    clip-path: polygon(0 0, 100% 0, 100% 90%, 0 100%);
    transform: translateX(-50%);
    filter: grayscale(1) contrast(1.15);
    mix-blend-mode: luminosity;
    opacity: 0.3;
  }

  .scene-dots {
    background: rgb(0 0 0 / 0.26);
    mask: url("/screentone.svg") left bottom / 560px auto no-repeat;
    -webkit-mask: url("/screentone.svg") left bottom / 560px auto no-repeat;
  }

  /* Counter sits top left; the piece's actions and close sit top right */
  .lb-actions {
    position: absolute;
    top: 1.1rem;
    right: 1.25rem;
    z-index: 4; /* over Details too */
    display: flex;
    align-items: center;
    gap: 0.9rem;
  }

  .lb-close {
    flex-shrink: 0;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    cursor: pointer;
    opacity: var(--chrome);
    transition:
      opacity 0.25s ease,
      transform 0.2s ease,
      background-color 0.2s ease;
  }

  .lb-close:hover,
  .lb-label:hover,
  .lb-arrow:hover .lb-arrow-face {
    background: var(--glass-hover);
  }

  .lb-close:active,
  .lb-label:active {
    transform: scale(0.94);
  }

  /* Pills: Share next to the close button, Back in Details, Draw out on the Details print */
  .lb-label {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.55rem 1rem;
    border-radius: 999px;
    font-family: var(--ui-font);
    font-size: 0.9rem;
    font-weight: 600;
    letter-spacing: -0.01em;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    opacity: var(--chrome);
    transition:
      opacity 0.25s ease,
      transform 0.2s ease,
      background-color 0.2s ease,
      color 0.2s ease;
  }

  .lb-label svg {
    flex-shrink: 0;
  }

  .lb-label.is-on {
    border-color: transparent;
    background: var(--paper);
    color: var(--ink);
  }

  /* Then & now: the redraw over the original, cut away left of a slanted divider */
  .compare {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    cursor: ew-resize;
    touch-action: none;
  }

  .sheet {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }

  /* Sized and placed by script, so a piece's art (not its canvas) fills the frame */
  .sheet-img {
    position: absolute;
    display: block;
    max-width: none;
    pointer-events: none;
  }

  /* The divider: a hairline of cream with a soft shadow, so it reads on light art and dark */
  .compare-line {
    position: absolute;
    top: 50%;
    width: 2px;
    background: var(--paper);
    box-shadow: 0 0 6px rgb(0 0 0 / 0.45);
    pointer-events: none;
    transition: width 0.2s ease;
  }

  .compare.is-dragging .compare-line {
    width: 3px;
  }

  /* A grab point on the divider, where it crosses mid-height: a frosted capsule, cream while held */
  .compare-knob {
    position: absolute;
    top: 50%;
    z-index: 2;
    pointer-events: none;
    display: grid;
    place-items: center;
    width: 34px;
    height: 54px;
    border: 1px solid var(--glass-line);
    border-radius: 999px;
    background: var(--glass);
    color: var(--paper);
    box-shadow: var(--glass-shadow);
    backdrop-filter: blur(22px) saturate(1.8);
    -webkit-backdrop-filter: blur(22px) saturate(1.8);
    transform: translate(-50%, -50%);
    animation: knob-in 0.35s cubic-bezier(0.2, 0.9, 0.3, 1.2) 0.18s backwards;
    transition:
      scale 0.2s ease,
      opacity 0.2s ease,
      background-color 0.2s ease,
      color 0.2s ease;
  }

  /* The arrows part a couple of times: you can drag this */
  .compare-knob svg {
    animation: knob-nudge 0.9s ease-in-out 0.6s 2;
  }

  .compare.is-dragging .compare-knob {
    scale: 1.08;
    border-color: transparent;
    background: var(--paper);
    color: var(--ink);
  }

  .compare.is-leaving .compare-knob {
    scale: 0.6;
    opacity: 0;
  }

  @keyframes knob-in {
    from {
      scale: 0.6;
      opacity: 0;
    }
  }

  @keyframes knob-nudge {
    0%, 100% { scale: 1 1; }
    45% { scale: 1.25 1; }
  }

  /* The real control is this range input, kept invisible: it gives keyboards and screen readers the divider */
  .compare-range {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    pointer-events: none;
  }

  .compare-range:focus-visible + .compare-knob {
    outline: 2px solid var(--accent-color);
    outline-offset: 3px;
  }

  .compare-tab {
    position: absolute;
    bottom: 0.6rem;
    padding: 0.4rem 0.8rem;
    border-radius: 14px;
    font-size: 0.8rem;
    font-weight: 600;
    line-height: 1.15;
    pointer-events: none;
    /* Stuck on like stickers, one after the other */
    animation: tab-in 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) backwards;
    transition:
      translate 0.25s ease-in,
      opacity 0.2s ease-in;
  }

  /* The date each half was made, tucked under its label */
  .compare-date {
    display: block;
    margin-top: 0.1rem;
    font-size: 0.7rem;
    font-weight: 500;
    opacity: 0.65;
    font-variant-numeric: tabular-nums;
  }

  .compare-tab--now .compare-date {
    text-align: right;
  }

  .compare-tab--then {
    left: 0.6rem;
    animation-delay: 0.3s;
  }

  .compare-tab--now {
    right: 0.6rem;
    animation-delay: 0.4s;
  }

  .compare.is-leaving .compare-tab {
    translate: 0 14px;
    opacity: 0;
  }

  @keyframes tab-in {
    from {
      opacity: 0;
      translate: 0 -14px;
      scale: 1.4;
    }
    to {
      opacity: 1;
      translate: 0 0;
      scale: 1;
    }
  }

  .lb-counter {
    position: absolute;
    top: 1.25rem;
    left: 1.5rem;
    z-index: 3;
    padding: 0.6rem 1rem;
    border-radius: 999px;
    font-size: 0.9rem;
    font-weight: 600;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    opacity: var(--chrome);
    transition:
      opacity 0.25s ease,
      background-color 0.2s ease,
      color 0.2s ease;
  }

  .lb-counter:hover {
    background: var(--glass-hover);
  }

  /* Being typed in: the whole capsule turns cream, rather than a box inside it */
  .lb-counter.is-jumping {
    border-color: transparent;
    background: var(--paper);
    color: var(--ink);
  }

  /* The whole sticker is the target, not just the digits */
  .lb-counter-now {
    padding: 0;
    border: none;
    background: none;
    color: inherit;
    font: inherit;
    cursor: text;
  }

  .lb-counter-now::after {
    content: "";
    position: absolute;
    inset: 0;
  }

  .lb-counter-input {
    padding: 0;
    border: none;
    background: none;
    color: inherit;
    caret-color: var(--ink);
    font: inherit;
    text-align: center;
  }

  .lb-counter-input::selection {
    background: var(--ink);
    color: var(--accent-color);
  }

  .lb-counter-total {
    margin-left: 0.35em;
    opacity: 0.55;
    pointer-events: none; /* its opacity lifts it above the button's target */
  }

  .lb-body {
    flex: 1;
    min-height: 0;
    display: flex;
  }

  /* Stage: its padding is the breathing room around the print (arrows, the colour block) */
  .lb-stage {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 5rem 6rem 2.4rem;
  }

  .lb-mover {
    position: relative;
    z-index: 1;
    cursor: grab;
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
  }

  .lb-mover:active {
    cursor: grabbing;
  }

  /* The block of the piece's boldest colour, set off behind it like the home page's tiles */
  .print-block {
    position: absolute;
    inset: 0;
    border-radius: 12px;
    background: var(--block);
    transform: translate(4%, 4%);
    transition: background-color 0.3s ease;
  }

  .lb-mover:not(.is-shown) {
    visibility: hidden;
  }

  /* A print sliding past under the pointer mustn't catch a click meant for the side behind it */
  .lb-mover.is-moving {
    pointer-events: none;
  }

  /* The print: a paper-framed piece, a little crooked, as on the home page's tiles */
  .print {
    position: relative;
    border: var(--frame) solid var(--paper);
    border-radius: 8px;
    background: var(--paper);
    box-shadow: 8px 8px 0 var(--edge-color);
    transform: rotate(var(--tilt));
  }

  /* Ruled in ink, like the prints and panels on the home page */
  .print-art {
    overflow: hidden;
    outline: 2px solid #111;
    outline-offset: -2px;
    background: color-mix(in srgb, var(--ink) 10%, var(--paper));
  }

  .print-img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    pointer-events: none;
    transition: filter 0.35s ease;
  }

  /* Thumbnail stand-in until the sharp version lands. Blurred only as much as it's stretched
     (set by script), and scaled up just enough that the blur has no pale edge. */
  .print-img.is-thumb {
    filter: blur(var(--thumb-blur, 4px));
    transform: scale(var(--thumb-zoom, 1.03));
  }

  /* The piece's card: a frosted panel beside the art (under it on a phone) */
  .lb-info {
    position: relative;
    z-index: 2;
    flex-shrink: 0;
    align-self: flex-end; /* at the bottom, clear of the face in the scene behind it */
    display: flex;
    flex-direction: column;
    gap: 1.1rem;
    width: 320px;
    max-height: calc(100% - 6rem);
    margin: 5rem 1.25rem 1.5rem 0;
    padding: 1.25rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    border: 1px solid var(--glass-line);
    border-radius: 26px;
    background: var(--glass);
    color: var(--paper);
    box-shadow: var(--glass-shadow);
    backdrop-filter: blur(22px) saturate(1.8);
    -webkit-backdrop-filter: blur(22px) saturate(1.8);
    scrollbar-width: none;
    opacity: var(--chrome);
    transition: opacity 0.25s ease;
  }

  .info-text {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }

  .info-head {
    display: flex;
    align-items: flex-start;
    gap: 0.7rem;
  }

  /* A dot of the piece's own colour, the same as the block behind it */
  .info-dot {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
    margin-top: 0.45rem;
    border-radius: 50%;
    background: var(--block);
    box-shadow: 0 0 0 3px rgb(244 240 232 / 0.08);
  }

  .info-name {
    flex: 1;
    min-width: 0;
  }

  .info-title {
    margin: 0;
    font-family: var(--font-accent);
    font-size: 1.75rem;
    font-weight: 400;
    line-height: 1.05;
    overflow-wrap: anywhere;
  }

  .info-date {
    margin-top: 0.2rem;
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
    opacity: 0.55;
  }

  /* Only a phone folds the rest away */
  .info-toggle {
    display: none;
  }

  .info-more-inner {
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
  }

  .info-redraw {
    font-size: 0.88rem;
    font-weight: 600;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .info-description {
    font-size: 0.92rem;
    line-height: 1.5;
    overflow-wrap: anywhere;
    opacity: 0.8;
  }

  .info-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    list-style: none;
  }

  .info-tags li {
    padding: 0.3rem 0.7rem;
    border-radius: 999px;
    background: rgb(244 240 232 / 0.09);
    font-size: 0.75rem;
    font-weight: 600;
  }

  /* The actions: one grouped list, as in an iOS settings page */
  .info-actions {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 16px;
    background: rgb(244 240 232 / 0.06);
  }

  .info-btn {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    width: 100%;
    min-height: 46px;
    padding: 0 1rem;
    border: none;
    background: none;
    color: var(--paper);
    font: inherit;
    font-size: 0.95rem;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
    transition:
      background-color 0.2s ease,
      color 0.2s ease;
  }

  .info-btn + .info-btn {
    box-shadow: inset 0 1px 0 rgb(244 240 232 / 0.07);
  }

  .info-btn:hover {
    background: rgb(244 240 232 / 0.06);
  }

  .info-btn:active {
    background: rgb(244 240 232 / 0.12);
  }

  .info-btn svg {
    flex-shrink: 0;
  }

  .info-btn-text {
    flex: 1;
  }

  .info-btn-end {
    font-variant-numeric: tabular-nums;
    opacity: 0.55;
  }

  .info-btn.is-on {
    background: var(--paper);
    color: var(--ink);
  }

  .lb-like.is-on {
    background: none;
    color: var(--paper);
  }

  .lb-like.is-on svg {
    color: #e5233f;
  }

  .lb-like.is-loved {
    background: #e5233f;
    color: #fff;
  }

  .lb-like.is-loved svg {
    color: #fff;
  }

  /* Paint chips: tap one to copy it */
  .palette {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 0 0.15rem;
  }

  .chip {
    position: relative;
    width: 30px;
    height: 30px;
    padding: 0;
    border: 2px solid rgb(244 240 232 / 0.85);
    border-radius: 50%;
    background: var(--chip);
    cursor: pointer;
    transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  .chip:hover,
  .chip:focus-visible {
    z-index: 1;
    transform: scale(1.15);
  }

  .chip-hex {
    position: absolute;
    bottom: calc(100% + 8px);
    left: 50%;
    padding: 0.3rem 0.6rem;
    border-radius: 999px;
    font-size: 0.72rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    text-transform: uppercase; /* hex codes */
    white-space: nowrap;
    opacity: 0;
    pointer-events: none;
    transform: translateX(-50%);
    transition: opacity 0.15s ease;
  }

  .chip:hover .chip-hex,
  .chip:focus-visible .chip-hex,
  .chip-hex.is-on {
    opacity: 1;
  }

  /* Arrows: each button fills its half of the stage, with a round glass face at the screen's edge */
  .lb-arrow {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 0;
    display: flex;
    align-items: center;
    width: 50%;
    padding: 0 1.5rem;
    border: none;
    background: none;
    cursor: pointer;
  }

  .lb-arrow--prev {
    left: 0;
    justify-content: flex-start;
  }

  .lb-arrow--next {
    right: 0;
    justify-content: flex-end;
  }

  .lb-arrow-face {
    display: grid;
    place-items: center;
    width: 50px;
    height: 50px;
    border-radius: 50%;
    opacity: var(--chrome);
    transition:
      opacity 0.25s ease,
      transform 0.2s ease,
      background-color 0.2s ease;
  }

  .lb-arrow:hover .lb-arrow-face {
    transform: scale(1.06);
  }

  .lb-arrow:active .lb-arrow-face {
    transform: scale(0.94);
  }

  /* The strip: a scrubber in a frosted dock, as in Photos. Slim slivers, the current piece
     opened out to a square, kept in the middle except near either end. */
  .lb-dock {
    position: relative;
    z-index: 2;
    flex-shrink: 0;
    align-self: center;
    width: min(620px, calc(100% - 2rem));
    margin: 0.3rem 0 calc(1rem + env(safe-area-inset-bottom));
    padding: 6px;
    border: 1px solid var(--glass-line);
    border-radius: 18px;
    background: var(--glass);
    box-shadow: var(--glass-shadow);
    backdrop-filter: blur(22px) saturate(1.8);
    -webkit-backdrop-filter: blur(22px) saturate(1.8);
    opacity: var(--chrome);
    transition: opacity 0.25s ease;
  }

  .lb-strip {
    --thumb: 46px;
    --sliver: 28px;

    position: relative;
    display: flex;
    align-items: center;
    gap: 3px;
    padding: 2px 8%;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    mask-image: linear-gradient(to right, transparent, #000 8%, #000 92%, transparent);
    -webkit-mask-image: linear-gradient(to right, transparent, #000 8%, #000 92%, transparent);
  }

  .lb-strip::-webkit-scrollbar {
    display: none;
  }

  .thumb {
    flex: 0 0 var(--sliver);
    height: var(--thumb);
    padding: 0;
    border: none;
    border-radius: 6px;
    background: none;
    overflow: hidden;
    cursor: pointer;
    opacity: 0.6;
    transition: opacity 0.2s ease;
  }

  .thumb:hover {
    opacity: 1;
  }

  .thumb.is-active {
    flex-basis: var(--thumb);
    margin: 0 6px;
    border-radius: 10px;
    opacity: 1;
  }

  .thumb img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    pointer-events: none;
  }

  /* Details: its own sheet over the viewer, on the same desk. The finished piece (or the WIP
     shot picked) big on the left, the shots down the side, the vector underneath. */
  .lb-details {
    --side: clamp(140px, 18vw, 230px);

    position: absolute;
    inset: 0;
    z-index: 3;
    overflow-x: hidden; /* the colour block may poke past a phone's edge */
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 1.1rem 1.5rem 5rem;
    background: linear-gradient(
        104deg,
        oklch(from var(--block) 0.34 min(c, 0.11) var(--shade-hue)) 34%,
        oklch(from var(--block) 0.28 min(c, 0.09) var(--shade-hue)) 34%
      )
      fixed;
    scrollbar-width: thin;
    scrollbar-color: rgb(244 240 232 / 0.2) transparent;
  }

  .dt-head {
    display: flex;
    align-items: center;
    gap: 1.1rem;
    min-height: 46px;
    margin-bottom: 2.2rem;
    padding-right: 10rem; /* clear of Share and close */
  }

  .dt-title {
    margin: 0;
    color: var(--paper);
    font-family: var(--font-accent);
    font-size: clamp(1.4rem, 3.2vw, 2rem);
    font-weight: 400;
    line-height: 1.1;
    letter-spacing: 0.01em;
  }

  .dt-main {
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--side);
    gap: 2.5rem;
    align-items: start;
    max-width: 1400px;
    margin: 0 auto;
  }

  .dt-print {
    --mat: 10px; /* the paper frame's width */

    position: relative;
    justify-self: center;
    width: fit-content;
    margin: 0;
    transform: rotate(var(--tilt));
  }

  /* Sized off the screen, not the column, so the frame always hugs the art */
  .dt-print img {
    position: relative;
    display: block;
    width: min(calc(100vw - var(--side) - 8rem), calc((100vh - 10rem) * var(--ratio)), 1100px);
    aspect-ratio: var(--ratio);
    object-fit: contain;
    border: var(--mat) solid var(--paper);
    border-radius: 8px;
    outline: 2px solid #111;
    outline-offset: calc(var(--mat) * -1 - 2px);
    background: var(--paper);
    box-shadow: 8px 8px 0 var(--edge-color);
  }

  .dt-caption {
    position: absolute;
    left: 0.8rem;
    bottom: -1.1rem;
    display: flex;
    align-items: baseline;
    gap: 0.4rem;
    padding: 0.55rem 1rem;
    border-radius: 999px;
    font-size: 0.9rem;
    font-weight: 600;
    line-height: 1;
    transform: rotate(calc(var(--tilt) * -1));
  }

  .dt-caption-of {
    font-size: 0.8em;
    opacity: 0.7;
  }

  /* The shots scroll inside a column exactly as tall as the big print beside them */
  .dt-side {
    position: relative;
    align-self: stretch;
  }

  .dt-shots {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    gap: 1.1rem;
    margin: 0;
    padding: 0.4rem 0.7rem 1rem 0.3rem;
    list-style: none;
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: rgb(244 240 232 / 0.2) transparent;
  }

  /* The shots: glass cards, the picked one cream */
  .dt-shot {
    display: block;
    width: 100%;
    padding: 6px 6px 0.5rem;
    border: 1px solid var(--glass-line);
    border-radius: 16px;
    background: rgb(244 240 232 / 0.06);
    color: var(--paper);
    font-family: var(--ui-font);
    font-size: 0.82rem;
    font-weight: 600;
    cursor: pointer;
    opacity: 0.7;
    transition:
      opacity 0.2s ease,
      background-color 0.2s ease,
      color 0.2s ease;
  }

  .dt-shots li .dt-shot:hover {
    opacity: 1;
  }

  .dt-shots li .dt-shot.is-active {
    border-color: transparent;
    background: var(--paper);
    color: var(--ink);
    opacity: 1;
  }

  .dt-shot img {
    display: block;
    width: 100%;
    aspect-ratio: var(--ratio);
    margin-bottom: 0.45rem;
    border-radius: 11px;
    object-fit: cover;
    pointer-events: none;
  }

  /* Draw out: the vector building itself up over the art, inside the paper frame */
  .dt-draw {
    position: absolute;
    inset: var(--mat);
    overflow: hidden;
  }

  /* The ink frame line, over whatever's moving */
  .dt-draw::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 1;
    border: 2px solid #111;
  }

  /* The page it's drawn on: paper with a slanted patch of tone */
  .dt-draw :global(.draw-page) {
    height: 100%;
    background:
      linear-gradient(112deg, var(--paper) 58%, transparent 58%),
      radial-gradient(circle, rgb(0 0 0 / 0.22) 1.4px, transparent 1.9px) 0 0 / 8px 8px,
      var(--paper);
  }

  .dt-draw :global(.draw-band),
  .dt-draw :global(.draw-band i) {
    position: absolute;
    inset: 0;
    background: #111;
    clip-path: inset(0 100% 0 0);
  }

  .dt-draw :global(.draw-band i) {
    background:
      radial-gradient(circle, rgb(0 0 0 / 0.2) 1.4px, transparent 1.9px) 0 0 / 8px 8px,
      var(--block);
  }

  /* On the main print: right over the art, inside the frame (which is the print's border) */
  .dt-draw--main {
    --mat: 0px;

    z-index: 1;
  }

  .dt-draw :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }

  /* Titles left as text are set in Cubic, which isn't on the site: the site's own lettering stands in */
  .dt-draw :global(svg text) {
    font-family: Cubic-Regular, Cubic, var(--font-accent) !important;
  }

  /* On the print's bottom edge, across from the caption */
  .dt-draw-play {
    position: absolute;
    right: 0.8rem;
    bottom: -1.1rem;
    transform: rotate(calc(var(--tilt) * -1));
  }

  .lb :focus-visible {
    outline: 2px solid var(--accent-color);
    outline-offset: 3px;
  }

  /* The sticker shows these itself: lit up while typing, and ringed when tabbed to */
  .lb .lb-counter-input:focus-visible,
  .lb .lb-counter-now:focus-visible {
    outline: none;
  }

  .lb-counter:has(.lb-counter-now:focus-visible) {
    outline: 3px solid var(--accent-color);
    outline-offset: 3px;
  }

  /* The button is half the stage: the ring goes round the part you can see */
  .lb-arrow:focus-visible {
    outline: none;
  }

  .lb-arrow:focus-visible .lb-arrow-face {
    outline: 3px solid var(--accent-color);
    outline-offset: 3px;
  }

  /* Narrower screens: the card goes under the art, the description folds away behind a
     chevron, and the actions become a row of pills */
  @media (max-width: 900px) {
    .scene-sliver {
      display: none;
    }

    .scene-ghost {
      clip-path: polygon(80% 0, 100% 0, 100% 100%, 48% 100%);
    }

    .scene-ghost img {
      left: 74%;
      opacity: 0.18;
      height: 100%;
      clip-path: none;
    }

    .lb-body {
      flex-direction: column;
    }

    .lb-info {
      align-self: stretch;
      gap: 0.8rem;
      width: auto;
      max-height: 45%;
      margin: 0 0.9rem 0.5rem;
      padding: 0.85rem 0.95rem;
      border-radius: 22px;
    }

    .info-dot {
      margin-top: 0.35rem;
    }

    .info-title {
      font-size: 1.25rem;
    }

    .info-date {
      margin-top: 0.1rem;
      font-size: 0.78rem;
    }

    .info-toggle {
      flex-shrink: 0;
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      padding: 0;
      border: none;
      border-radius: 50%;
      background: rgb(244 240 232 / 0.09);
      color: var(--paper);
      cursor: pointer;
    }

    .info-toggle svg {
      transition: transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
    }

    .lb-info.is-open .info-toggle svg {
      transform: rotate(180deg);
    }

    .info-more {
      display: grid;
      grid-template-rows: 0fr;
      margin-top: -0.9rem; /* no gap while folded */
      transition:
        grid-template-rows 0.3s ease,
        margin-top 0.3s ease;
    }

    .info-more-inner {
      min-height: 0;
      overflow: hidden;
      visibility: hidden;
      transition: visibility 0.3s;
    }

    .lb-info.is-open .info-more {
      grid-template-rows: 1fr;
      margin-top: 0;
    }

    .lb-info.is-open .info-more-inner {
      visibility: visible;
    }

    .info-actions {
      flex-direction: row;
      gap: 0.4rem;
      overflow-x: auto;
      border-radius: 0;
      background: none;
      scrollbar-width: none;
    }

    .info-btn {
      flex: none;
      width: auto;
      min-height: 38px;
      gap: 0.45rem;
      padding: 0 0.9rem;
      border-radius: 999px;
      background: rgb(244 240 232 / 0.09);
      font-size: 0.85rem;
    }

    .info-btn + .info-btn {
      box-shadow: none;
    }

    .lb-like.is-on {
      background: rgb(244 240 232 / 0.09);
    }

    svg.info-btn-end {
      display: none;
    }

    .palette {
      gap: 6px;
    }

    .chip {
      width: 24px;
      height: 24px;
    }
  }

  /* Phones: swipe and the strip do the navigating, the art gets the width */
  @media (max-width: 768px) {
    .lb-stage {
      padding: 4.2rem 0.9rem 1.6rem;
    }

    .lb-arrow {
      display: none;
    }

    .lb-actions {
      top: 0.8rem;
      right: 0.8rem;
      gap: 0.6rem;
    }

    .lb-close {
      width: 42px;
      height: 42px;
    }

    .lb-counter {
      top: 0.95rem;
      left: 0.9rem;
      font-size: 0.95rem;
    }

    .lb-label {
      padding: 0.5rem 0.85rem;
      font-size: 0.85rem;
    }

    .compare-knob {
      width: 30px;
      height: 46px;
    }

    .print {
      box-shadow: 5px 5px 0 var(--edge-color);
    }

    .print-block {
      transform: translate(3%, 3%);
    }

    .lb-dock {
      width: calc(100% - 1.8rem);
      margin-bottom: calc(0.8rem + env(safe-area-inset-bottom));
    }

    .lb-strip {
      --thumb: 42px;
      --sliver: 24px;
    }

    /* Details in one column: the print, the shots in a sideways row, then the vector */
    .lb-details {
      padding: 0.8rem 0.9rem 3rem;
    }

    .dt-head {
      padding-right: 8.5rem;
      margin-bottom: 1.6rem;
    }

    .dt-main {
      grid-template-columns: minmax(0, 1fr);
      gap: 2.2rem;
    }

    .dt-print {
      --mat: 6px;
    }

    .dt-print img {
      width: min(calc(100vw - 2.6rem), calc((100vh - 12rem) * var(--ratio)));
      box-shadow: 5px 5px 0 var(--edge-color);
    }

    .dt-shots {
      position: static;
      flex-direction: row;
      overflow-x: auto;
      overflow-y: hidden;
    }

    .dt-shots li {
      flex: 0 0 104px;
    }

  }

  /* Narrow phones: the labels shrink to their icons (the text stays for screen readers) */
  @media (max-width: 420px) {
    .lb-label {
      padding: 0.55rem;
    }

    .lb-label-text {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  }

  /* Short screens (phones on their side): give the art the height */
  @media (max-height: 520px) {
    .lb-stage {
      padding-top: 1.6rem;
      padding-bottom: 2.2rem;
    }

    .lb-strip {
      --thumb: 36px;
      --sliver: 22px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .lb-scene,
    .lb-scene div,
    .print-block,
    .lb-close,
    .lb-label,
    .lb-counter,
    .lb-arrow-face,
    .lb-dock,
    .lb-info,
    .info-btn,
    .info-toggle svg,
    .info-more,
    .info-more-inner,
    .thumb,
    .dt-shot,
    .print-img,
    .compare-line {
      transition: none;
    }

    .compare-knob,
    .compare-knob svg,
    .compare-tab,
    .lb-counter.is-jumping {
      animation: none;
      transition: none;
    }
  }
</style>
