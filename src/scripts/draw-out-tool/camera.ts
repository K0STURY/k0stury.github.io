// The Draw out tool's camera: where it looks while a piece paints itself in. It plans a few close
// shots on the busiest moments (and on any focus points), then eases between them.
//
// A view is a zoom `s` and where the art's top-left corner sits (`x`, `y`, as shares of the art's
// size): { s: 1, x: 0, y: 0 } is the whole piece. A shot is a view at a painting time `t` (ms).

export type View = { s: number; x: number; y: number };
export type Shot = View & { t: number };
export type Point = { x: number; y: number }; // a spot on the art, as shares of its size
export const WHOLE: View = { s: 1, x: 0, y: 0 };

export const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

/** How a move gets from 0 to 1, by the "Easing" setting */
export type Ease = (u: number) => number;
export const EASES: Record<string, Ease> = {
  smooth: (u) => u * u * (3 - 2 * u),
  gentle: (u) => (1 - Math.cos(Math.PI * u)) / 2,
  snappy: (u) => (u < 0.5 ? 16 * u ** 5 : 1 - (2 - 2 * u) ** 5 / 2),
  glide: (u) => 1 - (1 - u) ** 3,
  windup: (u) => u ** 3,
  overshoot: (u) => 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2,
  linear: (u) => u,
};

export type CameraSettings = {
  zoom: number; // the closest it gets (1: the camera's off)
  moves: number; // how many close shots at most (0: about one per 15 parts)
  fill: number; // how much of the frame a close shot's parts fill
  pull: number; // ms to pull back to the whole piece at the end
  speed: number; // the painting's speed
  focus: Point[]; // spots that get a close shot first, at full zoom
  hold: number; // ms each focus point's shot holds
  travel: number; // ms each move takes
};

const CLUSTER = 0.3; // a cluster stops growing past this share of the art, across
type Cluster = { t: number; end: number; l: number; top: number; r: number; b: number; count: number };

/** The shots for a run of Draw out animations on `svg`. Parts painted one after another close
 *  together make a cluster; the tightest, busiest clusters (the eyes: lots of little shapes) get a
 *  close shot each, the rest (blocking in big areas) the whole piece. */
export function planCamera(anims: Animation[], svg: SVGSVGElement, settings: CameraSettings): Shot[] {
  const { zoom, moves, fill, pull, speed, focus, hold, travel } = settings;
  if (zoom <= 1) return [];
  const parts = partsOf(anims, svg);
  if (!parts.length) return [];
  const clusters = clustersOf(parts);

  // Each focus point belongs to the busiest small cluster painted over it (big single parts, like
  // a background, cover every point and don't count)
  const pointOf = new Map<Cluster, Point>();
  for (const pt of focus) {
    const over = clusters.filter((c) => !pointOf.has(c) && Math.max(c.r - c.l, c.b - c.top) <= CLUSTER && pt.x >= c.l && pt.x <= c.r && pt.y >= c.top && pt.y <= c.b);
    const best = over.sort((a, b) => b.count - a.count)[0];
    if (best) pointOf.set(best, pt);
  }

  // How close each cluster's shot gets, and how much it's worth: lots of parts, framed tight.
  // A focus point's is at full zoom, centred on the point, and comes before everything else.
  const framed = clusters.map((c) => {
    const pt = pointOf.get(c);
    if (pt) return { ...c, s: zoom, x: clamp(0.5 - pt.x * zoom, 1 - zoom, 0), y: clamp(0.5 - pt.y * zoom, 1 - zoom, 0), worth: 1e9, focus: true };
    const [w, h] = [c.r - c.l, c.b - c.top];
    const s = clamp(fill * Math.min(1 / w, 1 / h), 1, zoom);
    return { ...c, s, x: clamp(0.5 - (c.l + w / 2) * s, 1 - s, 0), y: clamp(0.5 - (c.top + h / 2) * s, 1 - s, 0), worth: c.count * s, focus: false };
  });
  const allowed = Math.max(moves || clamp(Math.round(parts.length / 15), 3, 8), pointOf.size);
  const close = new Set(framed.filter((c) => c.s > 1.05).sort((a, b) => b.worth - a.worth).slice(0, allowed));
  const targets = framed.filter((c) => close.has(c));
  if (!targets.length) return [];

  // The path: from the whole piece to each chosen cluster in turn, every move taking `travel` ms
  // (no snapping across in a few frames). A cluster it would only get to once it's painted is
  // skipped; between two that are far apart in time it rests on the whole piece. A focus point's
  // shot holds `hold`, and what's painted meanwhile goes by off camera.
  const linger = 600 / speed;
  const shots: Shot[] = [{ ...WHOLE, t: 0 }];
  targets.forEach((c, i) => {
    const t = Math.max(c.t, shots.at(-1)!.t + travel);
    if (!c.focus && t > c.end + linger) return;
    const view = { s: c.s, x: c.x, y: c.y };
    const stay = c.focus ? t + hold : Math.max(c.end, t + linger);
    shots.push({ ...view, t }, { ...view, t: stay });
    const next = targets[i + 1];
    if (next && next.t - stay >= travel * 3) shots.push({ ...WHOLE, t: stay + travel });
  });
  if (shots.length === 1) return [];

  // Once the last part's in: hold a moment, then pull back to the whole piece
  const settled = parts.at(-1)!.t + linger;
  const last = shots.at(-1)!;
  if (settled > last.t) shots.push({ ...last, t: settled });
  shots.push({ ...WHOLE, t: Math.max(settled, last.t) + pull });
  return shots;
}

/** Where the camera is at painting time `p`: easing from shot to shot */
export function cameraAt(shots: Shot[], p: number, ease: Ease): View {
  if (!shots.length) return WHOLE;
  if (p <= shots[0].t) return shots[0];
  for (let i = 0; i < shots.length - 1; i++) {
    const [a, b] = [shots[i], shots[i + 1]];
    if (p < b.t) {
      const u = ease((p - a.t) / (b.t - a.t));
      // An overshoot can't pull out past the whole piece or slide off its edge
      const s = Math.max(1, a.s + (b.s - a.s) * u);
      return { s, x: clamp(a.x + (b.x - a.x) * u, 1 - s, 0), y: clamp(a.y + (b.y - a.y) * u, 1 - s, 0) };
    }
  }
  return shots.at(-1)!;
}

// Every part, in the order it starts: when (its fade-in's delay) and where (its box, as shares of
// the art). Not the glint (it moves), nor the brush masks' insides.
function partsOf(anims: Animation[], svg: SVGSVGElement) {
  const box = svg.getBoundingClientRect();
  return anims
    .filter((a) => {
      const effect = a.effect as KeyframeEffect;
      const keys = effect.getKeyframes().flatMap(Object.keys);
      return keys.includes("opacity") && !keys.includes("transform") && !(effect.target as Element).closest("mask");
    })
    .map((a) => {
      const r = ((a.effect as KeyframeEffect).target as Element).getBoundingClientRect();
      return {
        t: Number(a.effect!.getTiming().delay),
        l: (r.left - box.left) / box.width,
        top: (r.top - box.top) / box.height,
        r: (r.right - box.left) / box.width,
        b: (r.bottom - box.top) / box.height,
      };
    })
    .filter((p) => p.r > p.l && p.b > p.top)
    .sort((a, b) => a.t - b.t);
}

// Parts in a row that stay within CLUSTER of each other, grouped
function clustersOf(parts: ReturnType<typeof partsOf>): Cluster[] {
  const clusters: Cluster[] = [];
  for (const part of parts) {
    const c = clusters.at(-1);
    const grown = c && { l: Math.min(c.l, part.l), top: Math.min(c.top, part.top), r: Math.max(c.r, part.r), b: Math.max(c.b, part.b) };
    if (c && grown && Math.max(grown.r - grown.l, grown.b - grown.top) <= CLUSTER) Object.assign(c, grown, { end: part.t, count: c.count + 1 });
    else clusters.push({ t: part.t, end: part.t, l: part.l, top: part.top, r: part.r, b: part.b, count: 1 });
  }
  return clusters;
}
