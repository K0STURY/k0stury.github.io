// The manga pages in the painted gallery: panels ruled the way a manga artist does it, mostly
// square with one sharp cut, the rows set well apart and the panels in a row close together. A
// layout is a list of four-cornered cells that tile the page exactly; each is drawn in by half a
// gutter, and comes out as a box to place and a clip-path for it.

type Point = [x: number, y: number];
type Cell = Point[]; // clockwise, from the top left
type Layout = { width: number; height: number; cells: Cell[] };

const BETWEEN_ROWS = 20; // gutters, in the layout's units
const IN_A_ROW = 7;

const FACE = 0.33; // about how far down a piece the face is
/** The object-position that crops a square piece around its face, for a panel of this height ÷ width */
export function lookAt(seen: number) {
  return `${seen < 1 ? (Math.max(0.05, Math.min(1, (FACE - seen / 2) / (1 - seen))) * 100).toFixed(1) : 50}%`;
}
// For a piece where that misses, by its id: how far down to look instead
export const LOOK_AT: Record<number, string> = {
  34: "72%", // Feathers: the mask, not just its horns
  91: "56%", // Smoking Witch: under the hat
};

// Laid out left to right here, and mirrored on the page: manga reads from the right

// A tall lead panel, a wide close-up over three smaller ones
const TALL: Layout = {
  width: 1000,
  height: 510,
  cells: [
    [[0, 0], [380, 0], [380, 510], [0, 510]],
    [[380, 0], [1000, 0], [1000, 225], [380, 225]],
    [[380, 225], [700, 225], [610, 510], [380, 510]],
    [[700, 225], [840, 225], [840, 510], [610, 510]],
    [[840, 225], [1000, 225], [1000, 510], [840, 510]],
  ],
};

// Two over three
const WIDE: Layout = {
  width: 1000,
  height: 510,
  cells: [
    [[0, 0], [590, 0], [490, 245], [0, 245]],
    [[590, 0], [1000, 0], [1000, 245], [490, 245]],
    [[0, 245], [270, 245], [270, 510], [0, 510]],
    [[270, 245], [690, 245], [690, 510], [270, 510]],
    [[690, 245], [1000, 245], [1000, 510], [690, 510]],
  ],
};

const PHONE: Layout = {
  width: 400,
  height: 720,
  cells: [
    [[0, 0], [400, 0], [400, 230], [0, 230]],
    [[0, 230], [400, 230], [400, 385], [0, 425]],
    [[0, 425], [190, 406], [190, 720], [0, 720]],
    [[190, 406], [400, 385], [400, 550], [190, 550]],
    [[190, 550], [400, 550], [400, 720], [190, 720]],
  ],
};

// Every edge moved inwards by half its gutter, and the corners where the moved edges meet
function drawIn(cell: Cell): Cell {
  const edges = cell.map(([x, y], i) => {
    const [nx, ny] = cell[(i + 1) % cell.length];
    const length = Math.hypot(nx - x, ny - y);
    const [dx, dy] = [(nx - x) / length, (ny - y) / length];
    const by = (Math.abs(dx) > Math.abs(dy) ? BETWEEN_ROWS : IN_A_ROW) / 2;
    return { x: x - dy * by, y: y + dx * by, dx, dy };
  });
  return edges.map((b, i) => {
    const a = edges[(i + edges.length - 1) % edges.length];
    const t = ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / (a.dx * b.dy - a.dy * b.dx);
    return [a.x + a.dx * t, a.y + a.dy * t];
  });
}

function rule({ width, height, cells }: Layout) {
  const pct = (n: number) => `${(n * 100).toFixed(2)}%`;
  return {
    ratio: `${width} / ${height}`,
    panels: cells.map((cell) => {
      // Past the page's sides, so the outer panels bleed off the screen
      const bled: Cell = cell.map(([x, y]) => [x === 0 ? -IN_A_ROW : x === width ? width + IN_A_ROW : x, y]);
      const points = drawIn(bled).map(([x, y]): Point => [width - x, y]);
      const xs = points.map(([x]) => x);
      const ys = points.map(([, y]) => y);
      const [left, top] = [Math.min(...xs), Math.min(...ys)];
      const [w, h] = [Math.max(...xs) - left, Math.max(...ys) - top];
      return {
        big: w > 380,
        tall: h > w,
        at: lookAt(h / w),
        box: `${pct(top / height)} auto auto ${pct(left / width)}`,
        w: pct(w / width),
        h: pct(h / height),
        cut: `polygon(${points.map(([x, y]) => `${pct((x - left) / w)} ${pct((y - top) / h)}`).join(", ")})`,
      };
    }),
  };
}

export const PANELS = 5; // pieces on a page

/** The nth manga page: its layout, and the phone's version of it */
export const mangaPage = (n: number) => ({ desk: rule(n % 2 ? WIDE : TALL), phone: rule(PHONE) });
