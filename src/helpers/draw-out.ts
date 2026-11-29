// Draw out: a vector piece's shapes land on the canvas one by one, in drawing order. Each drops
// in from above (bigger, tilted, its shadow spread out below), squashes a touch as it lands and
// settles, layer by layer with a beat in between. Used by /playground and the lightbox's Details.

export const SHAPES = "path, rect, circle, ellipse, polygon, polyline, line";
// Shapes in here are definitions (masks, clip shapes...), not drawn as they are
export const NOT_DRAWN = "defs, clipPath, mask, pattern, symbol, marker";
const NOT_LAYERS = new Set(["defs", "title", "desc", "metadata", "style"]);

const FALL = 520; // ms per shape
const LANDS = 0.7; // how far into the fall it touches down
const LAYER_BEAT = 400; // ms of pause between layers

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

/** Plays it on an SVG in the page and returns the animations (cancel them to stop it).
 *  Shapes that `skip` says yes to stay out of it. */
export function drawOut(svg: SVGSVGElement, skip: (el: Element) => boolean = () => false): Animation[] {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const box = svg.getBoundingClientRect();
  const layers = getLayers(svg);
  const pieces = [...svg.querySelectorAll<SVGGraphicsElement>(`${SHAPES}, image, text, use`)].filter(
    (el) => !el.closest(NOT_DRAWN) && !skip(el),
  );
  const spread = Math.min(Math.max(pieces.length * 60, 1200), 5000);

  // Rhythm: shapes go down layer by layer with a beat in between, and within a layer the
  // pace picks up as it goes. Shapes outside any layer group make one run of their own.
  const runs: SVGGraphicsElement[][] = [];
  let lastLayer: number | undefined;
  for (const el of pieces) {
    const layer = layers.findIndex((l) => l.tagName === "g" && l.contains(el));
    if (layer !== lastLayer) runs.push([]);
    runs.at(-1)!.push(el);
    lastLayer = layer;
  }
  const delays = new Map<Element, number>();
  let runStart = 0;
  for (const run of runs) {
    const span = (run.length / pieces.length) * spread;
    run.forEach((el, k) => delays.set(el, runStart + (1 - (1 - k / run.length) ** 1.6) * span));
    runStart += span + LAYER_BEAT;
  }

  return pieces.flatMap((el, i) => {
    const style = getComputedStyle(el);
    const delay = delays.get(el)!;
    const appear = el.animate([{ opacity: 0 }, { opacity: style.opacity }], {
      duration: still ? 400 : 180,
      delay,
      easing: "ease-out",
      fill: "backwards",
    });
    if (still) return [appear];

    // scale/rotate/translate turn a shape about its parent's origin, so turning it about
    // its own centre means moving it to make up the difference
    const rect = el.getBoundingClientRect();
    const c = new DOMPoint(rect.x + rect.width / 2, rect.y + rect.height / 2).matrixTransform(
      (el.parentNode as SVGGraphicsElement).getScreenCTM()!.inverse(),
    );
    const pose = (scale: number, degrees: number) => {
      const a = (degrees * Math.PI) / 180;
      const x = scale * (Math.cos(a) * c.x - Math.sin(a) * c.y);
      const y = scale * (Math.sin(a) * c.x + Math.cos(a) * c.y);
      return { scale: String(scale), rotate: `${degrees}deg`, translate: `${c.x - x}px ${c.y - y}px` };
    };

    // Small shapes fall from higher up, so the big ones don't swing across the whole canvas
    const size = Math.sqrt((rect.width * rect.height) / (box.width * box.height));
    const lift = 0.08 + 0.32 * Math.max(0, 1 - size);
    const tilt = (i % 2 ? 1 : -1) * (2 + (i % 3) * 2);
    // Shadows in screen pixels, whatever the zoom; shapes with their own filter go without
    const px = 1 / Math.hypot(el.getScreenCTM()!.a, el.getScreenCTM()!.b);
    const shadow = (y: number, blur: number, alpha: number) =>
      el.hasAttribute("filter") || style.filter !== "none"
        ? {}
        : { filter: `drop-shadow(0 ${y * px}px ${blur * px}px rgb(0 0 0 / ${alpha}))` };

    const fall = el.animate(
      [
        { ...pose(1 + lift, tilt), ...shadow(18, 14, 0.35), easing: "cubic-bezier(0.5, 0, 0.9, 0.5)" },
        { ...pose(0.97, 0), ...shadow(1, 1, 0.25), offset: LANDS, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" },
        { ...pose(1, 0), ...shadow(0, 0, 0) },
      ],
      { duration: FALL, delay, fill: "backwards" },
    );
    if (i === 0 || size < 0.25) return [appear, fall];

    // A big shape jolts everything already down when it lands (in screen pixels, so the
    // same at any zoom)
    const jolt = 3 * Math.min(size, 1);
    const impact = svg.animate(
      [
        { transform: "none" },
        { transform: `translateY(${jolt}px)`, offset: 0.25 },
        { transform: `translateY(${-jolt / 3}px)`, offset: 0.6 },
        { transform: "none" },
      ],
      { duration: 260, delay: delay + FALL * LANDS, easing: "ease-out" },
    );
    return [appear, fall, impact];
  });
}
