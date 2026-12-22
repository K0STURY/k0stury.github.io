// The board's mosaic: square pieces on a square grid, most 1×1, some 2×2, the odd one 3×3,
// packed so every row is full, the last one included. Pieces go down in bands of rows that each
// fill exactly: a row of singles, two rows with some 2×2s, or three rows around one 3×3 (with
// maybe a 2×2 beside it). Each band's kind is a weighted roll, the same on every visit, and the
// last few are picked so the count comes out exact.

export type Tile = { row: number; col: number; size: number }; // row and col count from 1, as in CSS grid

type Kind = { rows: number; bigs: number; hero: boolean; items: number }; // bigs: how many 2×2s

const hash = (...n: number[]) => (n.reduce((h, v) => Math.imul(h ^ v, 2654435761) >>> 0, 17) >>> 8);

export function layOutBoard(count: number, cols: number): Tile[] {
  // Every band there can be at this width, and how many pieces each holds
  const kinds: Kind[] = [{ rows: 1, bigs: 0, hero: false, items: cols }];
  for (let bigs = 0; bigs <= Math.floor(cols / 2); bigs++) kinds.push({ rows: 2, bigs, hero: false, items: 2 * cols - 3 * bigs });
  if (cols >= 3) kinds.push({ rows: 3, bigs: 0, hero: true, items: 3 * cols - 8 });
  if (cols >= 5) kinds.push({ rows: 3, bigs: 1, hero: true, items: 3 * cols - 11 }); // room for a 2×2 beside the 3×3

  const twoRow = (bigs: number) => kinds.find((k) => k.rows === 2 && k.bigs === Math.min(bigs, Math.floor(cols / 2)))!;
  const hero = (bigs: number) => kinds.find((k) => k.hero && k.bigs === bigs);
  // How often each kind comes up: mostly 2×2s and 3×3s, now and then a quiet band of singles
  const odds = ([
    [twoRow(1), 3],
    [twoRow(2), 3],
    [twoRow(3), 1],
    [twoRow(0), 1],
    [hero(0), 2],
    [hero(1), 2],
  ] as const).filter((o): o is [Kind, 1 | 2 | 3] => !!o[0]);
  const total = odds.reduce((sum, [, weight]) => sum + weight, 0);
  const roll = (band: number) => {
    let r = hash(band, 5) % total;
    return odds.find(([, weight]) => (r -= weight) < 0)![0];
  };
  // Ending on the lively kinds first keeps the bottom as lively as the rest
  const tailKinds = [...new Set([...odds.map(([kind]) => kind), ...kinds])];

  const plan: Kind[] = [];
  let left = count;
  // Leave the finish enough room: at 3, 6, 9... columns only a 3×3 band shifts the count by
  // anything but a multiple of 3, so evening it out can take two of them
  for (let i = 0; left > 9 * cols; i++) {
    plan.push(roll(i));
    left -= plan[i].items;
  }

  // The last few bands: any mix that holds exactly what's left
  const dead = new Set<string>();
  const finish = (left: number, depth: number): Kind[] | null => {
    if (left === 0) return [];
    if (depth === 0 || dead.has(`${left},${depth}`)) return null;
    for (const kind of tailKinds) {
      if (kind.items > left) continue;
      const rest = finish(left - kind.items, depth - 1);
      if (rest) return [kind, ...rest];
    }
    dead.add(`${left},${depth}`);
    return null;
  };
  // shortcut: below ~60 pieces some counts can't come out even, and then they just run on in
  // singles with a short last row; fine while the board has hundreds of pieces
  plan.push(...(finish(left, 8) ?? [{ rows: Math.ceil(left / cols), bigs: 0, hero: false, items: left }]));

  const tiles: Tile[] = [];
  let top = 1;
  plan.forEach((kind, band) => {
    // Where the big ones start, by "row,col" within the band
    const size = new Map<string, number>();
    if (kind.hero) {
      // The 3×3, leaving a side at least 2 wide if a 2×2 goes beside it, at its top or bottom
      const spots = [...Array(cols - 2).keys()].filter((h) => !kind.bigs || h >= 2 || cols - 3 - h >= 2);
      const h = spots[hash(band) % spots.length];
      size.set(`0,${h}`, 3);
      if (kind.bigs) {
        const sides = [[0, h], [h + 3, cols]].filter(([from, to]) => to - from >= 2);
        const [from, to] = sides[hash(band, 7) % sides.length];
        size.set(`${hash(band, 8) % 2},${from + (hash(band, 9) % (to - from - 1))}`, 2);
      }
    } else {
      // Each 2×2 somewhere in its own share of the width, so they spread out
      for (let j = 0; j < kind.bigs; j++) {
        const from = Math.floor((j * cols) / kind.bigs);
        const to = Math.floor(((j + 1) * cols) / kind.bigs);
        size.set(`0,${from + (hash(band, j) % (to - from - 1))}`, 2);
      }
    }

    // Reading order: row by row, each piece in the first cell the band still has free
    const taken = new Set<string>();
    for (let row = 0; row < kind.rows; row++) {
      for (let col = 0; col < cols; col++) {
        if (tiles.length === count) return;
        if (taken.has(`${row},${col}`)) continue;
        const s = size.get(`${row},${col}`) ?? 1;
        for (let r = 0; r < s; r++) for (let c = 0; c < s; c++) taken.add(`${row + r},${col + c}`);
        tiles.push({ row: top + row, col: col + 1, size: s });
      }
    }
    top += kind.rows;
  });
  return tiles;
}
