// /screentone.svg: manga shading, dots that swell from nothing to nearly touching towards the
// bottom left corner. Used as a mask, so it takes any colour.
const [W, H, STEP, BIGGEST] = [880, 620, 20, 9.4];

export function GET() {
  let dots = "";
  for (let row = 0; row * (STEP / 2) <= H; row++) {
    for (let x = row % 2 ? STEP / 2 : 0; x <= W; x += STEP) {
      const y = H - row * (STEP / 2);
      const r = BIGGEST * (1 - (x / W) * 0.95 - ((H - y) / H) * 0.85);
      if (r > 0.7) dots += `<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}"/>`;
    }
  }
  return new Response(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${dots}</svg>`, {
    headers: { "Content-Type": "image/svg+xml" },
  });
}
