// Draw out: a vector piece painting itself in, in the order it was drawn. Each part (a flat plus the
// shading clipped onto it, or each shape by itself) comes in with a style: brushed on, poured in
// from the top, bloomed from its middle, splatted, or built like vector work (straight edges bending
// into its curves), details landing with a little bounce. The
// line art can be traced on first, like inking, and a glint of light crosses the finished piece.
//
// It's all Web Animations on the svg in the page, so it can be played, paused or scrubbed (the tool
// holds every animation at a time it picks). Used by /playground, /workshop/draw-out (where every
// option can be changed) and the lightbox (on the print, or in Details), which plays it as a manga
// page: every shape cut in with a hard slanted edge.

export const SHAPES = "path, rect, circle, ellipse, polygon, polyline, line";
// Shapes in here are definitions (masks, clip shapes...), not drawn as they are
export const NOT_DRAWN = "defs, clipPath, mask, pattern, symbol, marker";
const NOT_LAYERS = new Set(["defs", "title", "desc", "metadata", "style"]);
const NS = "http://www.w3.org/2000/svg";

const SETTLE = 1250; // ms from the last part starting to the glint
// How long a part takes to paint in, by how: ms at normal speed, plus this much more for a part as big as the art
const PAINT = { drip: [550, 500], bloom: [500, 500], splat: [650, 500], brush: [600, 700], vector: [600, 700], manga: [300, 260], ink: [650, 700] } as const;

const PAGE_IN = 400; // manga: ms for the lightbox's empty page to arrive, before the first colour

/** What /workshop/draw-out can change (all but the manga style, which is the lightbox's). */
export type DrawOptions = {
  style: "mix" | "bloom" | "drip" | "splat" | "brush" | "vector" | "manga"; // mix: big parts drip, small ones bloom
  speed: number; // 1 is normal, 2 twice as fast
  split: number; // parts bigger than this (share of the art, across) drip, the rest bloom
  bounce: number; // how far the details overshoot as they land (0.08 is 8%); 0 for none
  glint: boolean;
  ink: boolean; // the line art (dark, thin shapes) traced on first, like inking, before any colour
  rhythm: "even" | "human"; // human: a slow start, bursts and pauses, a careful finish
  bpm: number; // parts land on the beat (every half beat) of a track this fast; 0 for off
  atOnce: number; // at most this many parts painting at the same time (1: each waits for the last); 0 for no limit
  shadingApart: boolean; // the shading clipped onto a shape paints in after it, piece by piece, instead of with it
  still?: boolean; // just fade in; left out, it follows the reduced-motion setting
};
export const DRAW_DEFAULTS: DrawOptions = { style: "mix", speed: 1, split: 0.3, bounce: 0.08, glint: true, ink: false, rhythm: "even", bpm: 0, atOnce: 0, shadingApart: false };

// Masks this file adds for brush strokes: not the art's own, so they don't change what a part is
const OURS = "url(#draw-out-";
const ownMask = (el: Element) => !!el.getAttribute("mask") && !el.getAttribute("mask")!.startsWith(OURS);
const uid = () => Math.random().toString(36).slice(2);
const setAttrs = (el: Element, attrs: Record<string, string | number>) => Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
// Every half beat at `bpm`, ms; and a time moved on to the next one
const halfBeat = (bpm: number) => 30000 / bpm;
const onBeat = (t: number, bpm: number) => (bpm > 0 ? Math.ceil(t / halfBeat(bpm) - 1e-6) * halfBeat(bpm) : t);
// Inside a clipped group: shading, painted onto the shape the clip is cut from
const insideClip = (el: Element) => !!el.parentElement?.closest("[clip-path]");

/** The art's own box, in the svg's units: its viewBox (the svg element can be bigger, e.g. letterboxed) */
export const viewBoxOf = (svg: SVGSVGElement) => (svg.viewBox.baseVal?.width ? svg.viewBox.baseVal : svg.getBBox());

/** An SVG file's text, minus the bits that are only valid at the top of a standalone file */
export const bareSvg = (text: string) =>
  text
    .replace(/<\?xml[\s\S]*?\?>/, "")
    .replace(/<!DOCTYPE[\s\S]*?>/i, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();

/** The layers: the top-level groups, under any single wrapper groups the export adds */
export function getLayers(svg: SVGSVGElement) {
  let root: Element = svg;
  const kids = (el: Element) => [...el.children].filter((c) => !NOT_LAYERS.has(c.tagName));
  while (kids(root).length === 1 && kids(root)[0].tagName === "g") root = kids(root)[0];
  return kids(root);
}

/** What paints in at once, in drawing order: a flat plus the shading clipped onto it, which
 *  Affinity exports as the flat's siblings in one group. Anything else goes in by itself. With
 *  `apart`, every shape goes in by itself: a flat, then each piece of its shading (still clipped
 *  to it, since the clip is on their group). */
function getUnits(svg: SVGSVGElement, skip: (el: Element) => boolean, apart: boolean) {
  const pieces = [...svg.querySelectorAll<SVGGraphicsElement>(`${SHAPES}, image, text, use`)].filter(
    (el) => !el.closest(NOT_DRAWN) && !skip(el),
  );
  const shading = (el: Element) => !!el.closest("[clip-path]") || [...ancestors(el)].some(ownMask);
  const units: SVGGraphicsElement[] = [];
  for (const el of pieces) {
    if (units.some((unit) => unit.contains(el))) continue;
    const group = el.parentElement as SVGGraphicsElement | null;
    const ownGroup = !apart && !shading(el) && group?.tagName === "g" && pieces.filter((p) => group.contains(p) && !shading(p)).length === 1;
    units.push(ownGroup ? group! : el);
  }
  return units;
}

// The pour: a wavy bottom edge going down the shape. How much deeper each drip hangs, across it.
const DRIPS = [0, 6, 2, 10, 3, 1, 8, 2, 5, 0, 7];
const drip = (p: number) => `polygon(0% -20%, 100% -20%, ${DRIPS.map((d, i) => `${100 - i * 10}% ${p - 12 + d}%`).join(", ")})`;

// The splat: a paint blob r across with a wobbly edge (its own for each part, by seed) and drips
// `run` long hanging off its underside. Always 24 points, so it can grow smoothly.
const blob = (r: number, run: number, seed: number) => {
  const points = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2;
    const edge = 1 + 0.1 * Math.sin(3 * a + seed) + 0.06 * Math.sin(5 * a + seed * 2);
    const hang = Math.max(0, Math.sin(a)) ** 6 * (0.4 + 0.6 * Math.abs(Math.sin(i * 7.3 + seed))); // down is +y
    const d = r * edge + r * run * hang;
    return `${50 + d * Math.cos(a)}% ${50 + d * Math.sin(a)}%`;
  });
  return `polygon(${points.join(", ")})`;
};

// The slash: a hard slanted edge crossing the part, from the left or from the right
const slash = (edge: number, side: number) => `polygon(${side}% -20%, ${edge}% -20%, ${edge - 30}% 120%, ${side}% 120%)`;
const SLASHES = [
  [slash(-10, -40), slash(150, -40)],
  [slash(140, 140), slash(-10, 140)],
];

function* ancestors(el: Element) {
  for (let at: Element | null = el; at && at.tagName.toLowerCase() !== "svg"; at = at.parentElement) yield at;
}

/** When each of n parts starts, over `span` ms: evenly, like a hand (slow start, bursts, the odd
 *  pause, a careful finish), or on the beat (every half beat at `bpm`, a few parts per beat if
 *  there are more parts than beats) */
function schedule(n: number, span: number, rhythm: DrawOptions["rhythm"], bpm: number): number[] {
  if (bpm > 0) {
    const half = halfBeat(bpm);
    const per = Math.ceil(n / Math.max(1, Math.round(span / half)));
    return Array.from({ length: n }, (_, k) => Math.floor(k / per) * half);
  }
  if (rhythm === "even") return Array.from({ length: n }, (_, k) => (k * span) / n);
  const weights = Array.from({ length: n }, (_, k) => {
    const u = k / n;
    const pace = u < 0.15 ? 1.7 : u > 0.8 ? 1.5 : 0.75;
    const r = Math.abs(Math.sin(k * 12.9898) * 43758.5453) % 1;
    return pace * (0.5 + r) + (r > 0.88 ? 2.5 : 0);
  });
  const sum = weights.reduce((a, b) => a + b, 0);
  let t = 0;
  return weights.map((w) => ((t += (w / sum) * span), t - (w / sum) * span));
}

/** The planned starts, held back so no more than `slots` parts paint at once, and so a part waits
 *  for the one `after` says (its shape, for a piece of shading) to be done; then for the next half
 *  beat, with a bpm. A part held back doesn't hold up the ones after it: each takes the first gap. */
function queue(planned: number[], durations: number[], slots: number, bpm: number, after: (number | undefined)[]): number[] {
  const snap = (t: number) => onBeat(t, bpm);
  const spans: [number, number][] = []; // each part placed so far: when it starts and ends
  // The first time from `from` that a part `length` long has a free slot all the way through
  const gap = (from: number, length: number) => {
    const times = [...new Set([from, ...spans.flat()])].sort((a, b) => a - b);
    let at = from;
    for (let i = 0; i < times.length && times[i] < at + length; i++) {
      const next = times[i + 1] ?? Infinity;
      if (next <= at) continue;
      const t = Math.max(times[i], at);
      if (spans.filter(([s, e]) => s <= t && t < e).length >= slots) at = next;
    }
    return at;
  };
  const starts: number[] = [];
  planned.forEach((t, k) => {
    const wait = after[k];
    const from = wait !== undefined && wait < k ? Math.max(t, starts[wait] + durations[wait]) : t;
    let start = slots === Infinity ? snap(from) : gap(from, durations[k]);
    while (slots !== Infinity && snap(start) !== start) start = gap(snap(start), durations[k]);
    spans.push([start, start + durations[k]]);
    starts.push(start);
  });
  return starts;
}

// How light a shape's fill is, 0 (black) to 255; a fill that isn't a plain colour counts as light
function lightness(flat: Element | undefined) {
  if (!(flat instanceof SVGGeometryElement)) return 255;
  const fill = getComputedStyle(flat).fill;
  const [r, g, b] = fill.startsWith("rgb") ? fill.match(/\d+(\.\d+)?/g)!.map(Number) : [255, 255, 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Plays it on an SVG in the page and returns the animations (cancel them to stop it).
 *  Shapes that `skip` says yes to stay out of it. */
export function drawOut(svg: SVGSVGElement, skip: (el: Element) => boolean = () => false, options: Partial<DrawOptions> = {}): Animation[] {
  const { style, speed, split, bounce, glint: shine, ink, rhythm, bpm, atOnce, shadingApart } = { ...DRAW_DEFAULTS, ...options };
  const units = getUnits(svg, skip, shadingApart);
  if (!units.length) return [];
  const still = options.still ?? matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ms = (t: number) => t / speed;
  // The art's area on screen, not the svg element's, which can be letterboxed around it
  const vb = viewBoxOf(svg);
  const scale = Math.hypot(svg.getScreenCTM()!.a, svg.getScreenCTM()!.b);
  const artArea = vb.width * scale * vb.height * scale;
  // With inking on, the line art goes first
  const manga = style === "manga";
  const inks = new Set(ink && !manga && !still ? lineArt(units) : []);
  const ordered = [...units.filter((u) => inks.has(u)), ...units.filter((u) => !inks.has(u))];
  // Each part's size (by the whole group, shading and all), how it paints in, and for how long
  const sizes = ordered.map((unit) => {
    const rect = unit.getBoundingClientRect();
    return Math.min(1, Math.sqrt((rect.width * rect.height) / artArea));
  });
  const kindOf = (size: number) => (style === "mix" ? (size > split ? "drip" : "bloom") : style);
  const lasts = ordered.map((unit, k) => {
    const [base, more] = PAINT[inks.has(unit) ? "ink" : kindOf(sizes[k])];
    return ms(base + more * sizes[k]);
  });
  // When each starts: spread over a few seconds in the rhythm asked for, then held back for the
  // parts-at-once limit and (with the shading apart) until its shape is done
  const planned = schedule(ordered.length, ms(Math.min(Math.max(units.length * 180, 2500), 6000)), rhythm, bpm).map((t) => (manga && !still ? t + ms(PAGE_IN) : t));
  const after = shadingApart ? shapesUnder(ordered, svg) : [];
  const starts = still ? planned : queue(planned, lasts, atOnce || Infinity, bpm, after);
  const inked: { flat: SVGGeometryElement; delay: number; duration: number }[] = [];
  const defs = document.createElementNS(NS, "defs"); // the brush masks, for as long as they're needed
  svg.append(defs);
  const painting = ordered.flatMap((unit, k) => {
    const delay = starts[k];
    const appear = unit.animate([{ opacity: 0 }, { opacity: getComputedStyle(unit).opacity }], {
      duration: still ? ms(400) : manga ? 1 : ms(200),
      delay,
      easing: "ease-out",
      fill: "backwards",
    });
    if (still) return [appear];
    const [size, duration] = [sizes[k], lasts[k]];
    // Line art: traced now, filled once everything else has landed (below)
    if (inks.has(unit)) return inked.push({ flat: flatOf(unit) as SVGGeometryElement, delay, duration }), [appear];
    // A part with a clip of its own keeps it, so it isn't revealed through another one
    const ownClip = unit.hasAttribute("clip-path") || ownMask(unit);
    const reveal = (frames: string[], easing: string) =>
      ownClip ? [] : [unit.animate(frames.map((clipPath) => ({ clipPath })), { duration, delay, easing, fill: "backwards" })];
    // Made only for the parts that bounce: an animation nobody gets back can't be cancelled. Only
    // details bounce: a big part (a layer over the whole figure) bouncing shows as a doubled copy
    const springs = () => (bounce > 0 && size <= split ? [spring(unit, delay, ms(520), bounce)] : []);
    const kind = kindOf(size);
    if (kind === "vector") {
      const flat = flatOf(unit);
      const built = flat instanceof SVGPathElement && vectorIn(flat, delay, duration);
      if (built) {
        // The rest of the part (its shading) comes in as the curves settle
        const rest = [...unit.children].filter((c) => c !== flat && c instanceof SVGGraphicsElement);
        const withColour = rest.map((c) => c.animate([{ opacity: 0 }, { opacity: 0, offset: 0.75 }, { opacity: getComputedStyle(c).opacity }], { duration, delay, fill: "backwards" }));
        return [appear, ...built, ...withColour];
      }
      // Not a path it can build (a rectangle, a placed image, a path with arcs): it blooms in instead
    }
    if (kind === "manga") return [appear, ...reveal(SLASHES[k % 2], "cubic-bezier(0.6, 0, 0.2, 1)"), ...springs()];
    if (kind === "drip") return [appear, ...reveal([drip(0), drip(125)], "cubic-bezier(0.5, 0, 0.3, 1)")];
    if (kind === "splat") return [appear, ...reveal([blob(0, 0, k), blob(84, 0.2, k), blob(105, 1.2, k)], "cubic-bezier(0.25, 1, 0.4, 1)"), ...springs()];
    if (kind === "brush") return [appear, ...(ownClip ? [] : brushIn(unit, defs, delay, duration, k)), ...springs()];
    return [appear, ...reveal(["circle(0% at 50% 50%)", "circle(75% at 50% 50%)"], "cubic-bezier(0.22, 1, 0.36, 1)"), ...springs()];
  });
  // Line art drawn as solid shapes behind the colours keeps just its traced line until every colour
  // has fully landed, bounce and all; filled any sooner, it shows behind parts still moving
  const settled = Math.max(0, ...painting.map((a) => Number(a.effect!.getComputedTiming().endTime)));
  painting.push(...inked.map(({ flat, delay, duration }) => inkIn(flat, delay, duration, settled)));
  // Done or stopped: the brush masks go, each only if it's still the one on its part
  Promise.all(painting.map((a) => a.finished)).then(clearBrushes, clearBrushes);
  function clearBrushes() {
    for (const mask of defs.children) svg.querySelectorAll(`[mask="url(#${mask.id})"]`).forEach((el) => el.removeAttribute("mask"));
    defs.remove();
  }
  if (still || !shine) return painting;
  // The glint comes after the last part settles and the line art's filled (on the beat, with a bpm)
  const shineAt = Math.max(Math.max(...starts) + ms(SETTLE), inked.length ? settled + ms(350) : 0);
  return [...painting, glint(svg, onBeat(shineAt, bpm), ms(900))];
}

// A part's flat: the shape its shading sits on (the part itself, when it's one shape)
const flatOf = (unit: Element) => (unit instanceof SVGGeometryElement ? unit : [...unit.children].find((c) => c instanceof SVGGeometryElement));

// The line art: the parts in the piece's darkest colour (and anything within a shade of it), if
// that's dark at all; never shading going in by itself (a dark shadow clipped onto a shape isn't a line)
function lineArt(units: SVGGraphicsElement[]) {
  const light = new Map(units.map((unit) => [unit, lightness(flatOf(unit))]));
  const darkest = Math.min(...light.values());
  return darkest < 60 ? units.filter((unit) => light.get(unit)! <= darkest + 12 && !insideClip(unit)) : [];
}

// For each piece of shading going in by itself, which part is its shape (by place in `ordered`): the
// nearest part before its clipped group, stepping out a level when a group clipped inside another
// has nothing before it
function shapesUnder(ordered: SVGGraphicsElement[], svg: SVGSVGElement) {
  const index = new Map(ordered.map((unit, k) => [unit as Element, k]));
  return ordered.map((unit) => {
    let at: Element | null | undefined = unit.parentElement?.closest("[clip-path]");
    while (at && at !== svg && !index.has(at)) at = at.previousElementSibling ?? at.parentElement;
    return at ? index.get(at) : undefined;
  });
}

// Inking: the shape's outline traced on like a pen line, in its own colour, over `duration`; the
// shape itself fills in at `fillAt` (ms from the start)
function inkIn(flat: SVGGeometryElement, delay: number, duration: number, fillAt: number) {
  const length = flat.getTotalLength();
  const width = 3 / Math.hypot(flat.getScreenCTM()!.a, flat.getScreenCTM()!.b); // about 3px on screen
  const pen = { stroke: getComputedStyle(flat).fill, strokeWidth: `${width}`, strokeDasharray: `${length} ${length}` };
  const fillStart = Math.max(fillAt, delay + duration);
  const total = fillStart + 300 - delay;
  return flat.animate(
    [
      { ...pen, strokeDashoffset: `${length}`, fillOpacity: 0, easing: "cubic-bezier(0.45, 0, 0.3, 1)" },
      { ...pen, strokeDashoffset: "0", fillOpacity: 0, offset: duration / total },
      { ...pen, strokeDashoffset: "0", fillOpacity: 0, offset: (fillStart - delay) / total, easing: "ease-out" },
      { ...pen, strokeDashoffset: "0", fillOpacity: 1 },
    ],
    { duration: total, delay, fill: "backwards" },
  );
}

// Brush strokes: a mask of a few broad, wavy strokes going back and forth across the part, each
// laid down after the last. They keep their place once done (fill both), so a held or rewound
// video still sees them; the mask itself goes when Draw out is done.
function brushIn(unit: SVGGraphicsElement, defs: SVGDefsElement, delay: number, duration: number, seed: number): Animation[] {
  // A placed image (<use>, <image>) reports a box that doesn't line up with where a mask draws:
  // brushed, its strokes would land off it, so it just fades in
  if (/^(use|image)$/i.test(unit.tagName)) return [];
  const box = unit.getBBox();
  if (!box.width || !box.height) return [];
  const wide = box.width >= box.height;
  const [long, short] = wide ? [box.width, box.height] : [box.height, box.width];
  const passes = Math.min(6, Math.max(2, Math.ceil(short / (long * 0.45)) + 1));
  const brush = (short / passes) * 1.6;
  const id = `draw-out-brush-${uid()}`;
  const mask = document.createElementNS(NS, "mask");
  mask.id = id;
  const pad = brush;
  // No limit on the mask's area: whatever a part draws outside its box (strokes and the like) still shows once it opens
  setAttrs(mask, { maskUnits: "userSpaceOnUse", x: -1e6, y: -1e6, width: 2e6, height: 2e6 });
  const at = (along: number, across: number) => (wide ? `${box.x + along} ${box.y + across}` : `${box.x + across} ${box.y + along}`);
  const strokes = Array.from({ length: passes }, (_, i) => {
    const across = (short * (i + 0.5)) / passes;
    const wobble = short * 0.12 * Math.sin(seed * 3.1 + i * 1.7);
    const [from, to] = i % 2 ? [long + pad, -pad] : [-pad, long + pad]; // back and forth
    const path = document.createElementNS(NS, "path");
    setAttrs(path, {
      d: `M ${at(from, across)} Q ${at(long / 2, across + wobble)} ${at(to, across)}`,
      fill: "none",
      stroke: "white",
      "stroke-width": brush,
      "stroke-linecap": "round",
      pathLength: 1, // so the dash below is the whole stroke, whatever its length
      "stroke-dasharray": "1 1",
      "stroke-dashoffset": 1,
    });
    mask.append(path);
    return path;
  });
  // Last, the whole mask opens: the strokes' wobble can leave slivers of the shape uncovered
  const cover = document.createElementNS(NS, "rect");
  setAttrs(cover, { x: -1e6, y: -1e6, width: 2e6, height: 2e6, fill: "white", opacity: 0 });
  mask.append(cover);
  defs.append(mask);
  unit.setAttribute("mask", `url(#${id})`);
  const each = duration / (passes * 0.8 + 0.2);
  const done = delay + (passes - 1) * each * 0.8 + each;
  return [
    ...strokes.map((path, i) =>
      path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: each, delay: delay + i * each * 0.8, easing: "cubic-bezier(0.45, 0, 0.35, 1)", fill: "both" }),
    ),
    cover.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: done - 200, fill: "both" }),
  ];
}

// ---- The vector build: a shape coming in with straight edges between its points (every curve's
// handles on its points), then the handles pulled out and the edges bent into its curves

type Segment = { c: "M" | "L" | "C" | "Z"; p: number[] }; // M and L: [x, y]; C: [x1, y1, x2, y2, x, y]

/** A path's `d` as plain absolute M / L / C / Z, so two versions of it can be animated between;
 *  null for one with arcs, or one it can't read */
export function plainPath(d: string): Segment[] | null {
  const tokens = d.match(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  const segments: Segment[] = [];
  let [i, x, y, startX, startY, cx, cy] = [0, 0, 0, 0, 0, 0, 0]; // where it is, where the subpath began, the last control point
  let command = "";
  let previous = "";
  const num = () => {
    const v = Number(tokens[i++]);
    if (!Number.isFinite(v)) throw new Error("not a number");
    return v;
  };
  try {
    while (i < tokens.length) {
      if (/[a-z]/i.test(tokens[i])) command = tokens[i++];
      else if (!command) return null;
      const upper = command.toUpperCase();
      const [ox, oy] = command === upper ? [0, 0] : [x, y]; // relative commands count from where it is
      const reflect = (from: string) => (from.includes(previous) && previous ? [2 * x - cx, 2 * y - cy] : [x, y]);
      if (upper === "M") {
        [x, y] = [ox + num(), oy + num()];
        [startX, startY] = [x, y];
        segments.push({ c: "M", p: [x, y] });
        command = command === "m" ? "l" : "L"; // more points after a move are lines
      } else if (upper === "L" || upper === "H" || upper === "V") {
        if (upper !== "V") x = ox + num();
        if (upper !== "H") y = oy + num();
        segments.push({ c: "L", p: [x, y] });
      } else if (upper === "C" || upper === "S") {
        const [x1, y1] = upper === "C" ? [ox + num(), oy + num()] : reflect("CS");
        [cx, cy] = [ox + num(), oy + num()];
        [x, y] = [ox + num(), oy + num()];
        segments.push({ c: "C", p: [x1, y1, cx, cy, x, y] });
      } else if (upper === "Q" || upper === "T") {
        // A quadratic curve, as the cubic that draws the same
        const [qx, qy] = upper === "Q" ? [ox + num(), oy + num()] : reflect("QT");
        const [ex, ey] = [ox + num(), oy + num()];
        segments.push({ c: "C", p: [x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey] });
        [cx, cy, x, y] = [qx, qy, ex, ey];
      } else if (upper === "Z") {
        segments.push({ c: "Z", p: [] });
        [x, y] = [startX, startY];
        command = ""; // numbers straight after a close don't mean anything
      } else return null; // an arc
      previous = upper === "S" ? "C" : upper === "T" ? "Q" : upper;
    }
  } catch {
    return null;
  }
  return segments;
}

// A path's outline in svg text, as it really is and with straight edges: every curve's handles
// moved onto its points, so the two have the same commands and one can be animated into the other
const round = (v: number) => Math.round(v * 100) / 100;
function outlinesOf(segments: Segment[]) {
  const text = (parts: (string | number)[]) => parts.map((v) => (typeof v === "number" ? round(v) : v)).join(" ");
  const [real, straight]: (string | number)[][] = [[], []];
  let [x, y, startX, startY] = [0, 0, 0, 0]; // where it is, and where the subpath began (a close goes back there)
  for (const { c, p } of segments) {
    real.push(c, ...p);
    if (c === "C") straight.push("C", x, y, p[4], p[5], p[4], p[5]);
    else straight.push(c, ...p);
    if (c === "Z") [x, y] = [startX, startY];
    else [x, y] = p.slice(-2);
    if (c === "M") [startX, startY] = [x, y];
  }
  return { real: text(real), straight: text(straight) };
}

// Builds `shape` over `duration`: in with straight edges, bending into its curves. Null for a path
// it can't build (one with arcs, or nothing but a move).
function vectorIn(shape: SVGPathElement, delay: number, duration: number): Animation[] | null {
  const segments = plainPath(shape.getAttribute("d") ?? "");
  if (!segments?.some((s) => s.c === "C")) return null;
  const { real, straight } = outlinesOf(segments);
  return [shape.animate([{ d: `path("${straight}")` }, { d: `path("${real}")` }], { duration, delay, easing: "cubic-bezier(0.5, 0, 0.2, 1)", fill: "backwards" })];
}

// A little overshoot as a detail lands. scale turns about the parent's origin, so turning it
// about its own middle means moving it to make up the difference.
function spring(unit: SVGGraphicsElement, delay: number, duration: number, overshoot: number) {
  const r = unit.getBoundingClientRect();
  const c = new DOMPoint(r.x + r.width / 2, r.y + r.height / 2).matrixTransform((unit.parentNode as SVGGraphicsElement).getScreenCTM()!.inverse());
  const at = (s: number) => ({ scale: String(s), translate: `${c.x - s * c.x}px ${c.y - s * c.y}px` });
  const from = Math.max(0.3, 1 - overshoot * 3.75); // 0.7 at the usual 8%
  return unit.animate([{ ...at(from), easing: "ease-out" }, { ...at(1 + overshoot), offset: 0.55, easing: "ease-in-out" }, at(1)], { duration, delay, fill: "backwards" });
}

// The glint: a soft band of light sweeping over the finished piece, starting at `delay` ms
function glint(svg: SVGSVGElement, delay: number, duration: number): Animation {
  const vb = viewBoxOf(svg);
  const tilt = document.createElementNS(NS, "g");
  const band = document.createElementNS(NS, "rect");
  tilt.setAttribute("transform", `rotate(20 ${vb.x + vb.width / 2} ${vb.y + vb.height / 2})`);
  tilt.setAttribute("pointer-events", "none");
  // Feathered at both edges, so it reads as a sheen rather than a pane of glass
  const id = `draw-out-glint-${uid()}`;
  const fade = document.createElementNS(NS, "linearGradient");
  fade.id = id;
  fade.innerHTML = `<stop offset="0" stop-color="white" stop-opacity="0"/><stop offset="0.5" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/>`;
  setAttrs(band, { x: vb.x - vb.width * 0.5, y: vb.y - vb.height, width: vb.width * 0.3, height: vb.height * 3, fill: `url(#${id})` });
  band.style.mixBlendMode = "soft-light";
  band.style.opacity = "0"; // hidden whenever the sweep isn't playing (a video's held last frames)
  tilt.append(fade, band);
  svg.append(tilt);
  const sweep = band.animate(
    [{ transform: "translateX(0px)", opacity: 0 }, { opacity: 0.9, offset: 0.3 }, { opacity: 0.9, offset: 0.7 }, { transform: `translateX(${vb.width * 1.8}px)`, opacity: 0 }],
    { duration, delay, easing: "ease-in-out", fill: "backwards" },
  );
  // Done or stopped: the band goes (the playground keeps its svg)
  sweep.finished.then(() => tilt.remove(), () => tilt.remove());
  return sweep;
}
