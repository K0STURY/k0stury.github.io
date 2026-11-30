// Draw out: a vector piece painting itself in, in the order it was drawn. Each flat comes in
// together with the shading clipped onto it: big parts pour in from the top with a drippy edge,
// small details bloom out from their middle with a little spring. A glint of light crosses the
// finished piece. Used by /playground and the lightbox (on the print, or in Details when
// the piece has WIP shots).

export const SHAPES = "path, rect, circle, ellipse, polygon, polyline, line";
// Shapes in here are definitions (masks, clip shapes...), not drawn as they are
export const NOT_DRAWN = "defs, clipPath, mask, pattern, symbol, marker";
const NOT_LAYERS = new Set(["defs", "title", "desc", "metadata", "style"]);
const NS = "http://www.w3.org/2000/svg";

const BIG = 0.3; // parts bigger than this (share of the canvas, across) drip, the rest bloom
const SETTLE = 1250; // ms from the last part starting to the glint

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
 *  Affinity exports as the flat's siblings in one group. Anything else goes in by itself. */
function getUnits(svg: SVGSVGElement, skip: (el: Element) => boolean) {
  const pieces = [...svg.querySelectorAll<SVGGraphicsElement>(`${SHAPES}, image, text, use`)].filter(
    (el) => !el.closest(NOT_DRAWN) && !skip(el),
  );
  const shading = (el: Element) => !!el.closest("[clip-path], [mask]");
  const units: SVGGraphicsElement[] = [];
  for (const el of pieces) {
    if (units.some((unit) => unit.contains(el))) continue;
    const group = el.parentElement as SVGGraphicsElement | null;
    const ownGroup = !shading(el) && group?.tagName === "g" && pieces.filter((p) => group.contains(p) && !shading(p)).length === 1;
    units.push(ownGroup ? group! : el);
  }
  return units;
}

// The pour: a wavy bottom edge going down the shape. How much deeper each drip hangs, across it.
const DRIPS = [0, 6, 2, 10, 3, 1, 8, 2, 5, 0, 7];
const drip = (p: number) => `polygon(0% -20%, 100% -20%, ${DRIPS.map((d, i) => `${100 - i * 10}% ${p - 12 + d}%`).join(", ")})`;

/** Plays it on an SVG in the page and returns the animations (cancel them to stop it).
 *  Shapes that `skip` says yes to stay out of it. */
export function drawOut(svg: SVGSVGElement, skip: (el: Element) => boolean = () => false): Animation[] {
  const units = getUnits(svg, skip);
  if (!units.length) return [];
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const box = svg.getBoundingClientRect();
  const gap = Math.min(Math.max(units.length * 180, 2500), 6000) / units.length; // 2.5–6s in all
  const painting = units.flatMap((unit, k) => {
    const delay = k * gap;
    const appear = unit.animate([{ opacity: 0 }, { opacity: getComputedStyle(unit).opacity }], {
      duration: still ? 400 : 200,
      delay,
      easing: "ease-out",
      fill: "backwards",
    });
    if (still) return [appear];
    // Sized by the whole group, shading and all
    const rect = unit.getBoundingClientRect();
    const size = Math.min(1, Math.sqrt((rect.width * rect.height) / (box.width * box.height)));
    // A part with a clip of its own keeps it, so it isn't revealed through another one
    const ownClip = unit.hasAttribute("clip-path") || unit.hasAttribute("mask");
    const reveal = (from: string, to: string, duration: number, easing: string) =>
      ownClip ? [] : [unit.animate([{ clipPath: from }, { clipPath: to }], { duration, delay, easing, fill: "backwards" })];
    if (size > BIG) return [appear, ...reveal(drip(0), drip(125), 550 + 500 * size, "cubic-bezier(0.5, 0, 0.3, 1)")];
    return [appear, ...reveal("circle(0% at 50% 50%)", "circle(75% at 50% 50%)", 500 + 500 * size, "cubic-bezier(0.22, 1, 0.36, 1)"), spring(unit, delay)];
  });
  if (still) return painting;
  return [...painting, glint(svg, (units.length - 1) * gap + SETTLE)];
}

// A little overshoot as a detail lands. scale turns about the parent's origin, so turning it
// about its own middle means moving it to make up the difference.
function spring(unit: SVGGraphicsElement, delay: number) {
  const r = unit.getBoundingClientRect();
  const c = new DOMPoint(r.x + r.width / 2, r.y + r.height / 2).matrixTransform((unit.parentNode as SVGGraphicsElement).getScreenCTM()!.inverse());
  const at = (s: number) => ({ scale: String(s), translate: `${c.x - s * c.x}px ${c.y - s * c.y}px` });
  return unit.animate([{ ...at(0.7), easing: "ease-out" }, { ...at(1.08), offset: 0.55, easing: "ease-in-out" }, at(1)], { duration: 520, delay, fill: "backwards" });
}

// The glint: a soft band of light sweeping over the finished piece, starting at `delay` ms
function glint(svg: SVGSVGElement, delay: number): Animation {
  const vb = svg.viewBox.baseVal?.width ? svg.viewBox.baseVal : svg.getBBox();
  const tilt = document.createElementNS(NS, "g");
  const band = document.createElementNS(NS, "rect");
  tilt.setAttribute("transform", `rotate(20 ${vb.x + vb.width / 2} ${vb.y + vb.height / 2})`);
  tilt.setAttribute("pointer-events", "none");
  // Feathered at both edges, so it reads as a sheen rather than a pane of glass
  const id = `draw-out-glint-${Math.random().toString(36).slice(2)}`;
  const fade = document.createElementNS(NS, "linearGradient");
  fade.id = id;
  fade.innerHTML = `<stop offset="0" stop-color="white" stop-opacity="0"/><stop offset="0.5" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/>`;
  const attrs = { x: vb.x - vb.width * 0.5, y: vb.y - vb.height, width: vb.width * 0.3, height: vb.height * 3, fill: `url(#${id})` };
  Object.entries(attrs).forEach(([name, value]) => band.setAttribute(name, String(value)));
  band.style.mixBlendMode = "soft-light";
  tilt.append(fade, band);
  svg.append(tilt);
  const sweep = band.animate(
    [{ transform: "translateX(0px)", opacity: 0 }, { opacity: 0.9, offset: 0.3 }, { opacity: 0.9, offset: 0.7 }, { transform: `translateX(${vb.width * 1.8}px)`, opacity: 0 }],
    { duration: 900, delay, easing: "ease-in-out", fill: "backwards" },
  );
  // Done or stopped: the band goes (the playground keeps its svg)
  sweep.finished.then(() => tilt.remove(), () => tilt.remove());
  return sweep;
}
