// When a character steps out of its print (a .tile with a .figure, see piece-tile.astro), the prints
// around it get shoved: the ones beside it outwards, the ones above it up off its head. They spring
// back when it steps back in. How they move is in piece-tile.astro (.tile-frame).
export function setUpShove(grid: HTMLElement) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let out: HTMLElement | null = null;
  let shoved: HTMLElement[] = [];

  const update = () => {
    // The same condition the stylesheet pops a character out on
    const print = grid.querySelector(".tile:not([data-band]):has(.figure) .print:is(:hover, :focus-visible)");
    const tile = print?.closest<HTMLElement>(".tile") ?? null;
    if (tile === out) return;
    out = tile;
    shoved.forEach((frame) => frame.style.removeProperty("translate"));
    shoved.forEach((frame) => frame.style.removeProperty("rotate"));
    shoved = [];
    if (!tile) return;
    for (const other of grid.querySelectorAll<HTMLElement>(".tile:not([data-band]):not([hidden])")) {
      // How many tiles away it is, across and down (by layout, so a print still moving doesn't matter)
      const across = Math.round((other.offsetLeft - tile.offsetLeft) / tile.offsetWidth);
      const down = Math.round((other.offsetTop - tile.offsetTop) / tile.offsetHeight);
      if (other === tile || Math.abs(across) > 1 || down > 0 || down < -1) continue;
      const frame = other.querySelector<HTMLElement>(".tile-frame")!;
      frame.style.translate = down ? `${across * 6}px -9px` : `${across * 15}px 0`;
      frame.style.rotate = `${down ? across * 1.5 || -2 : across * 4}deg`;
      shoved.push(frame);
    }
  };

  for (const type of ["pointerover", "pointerout", "pointerleave", "focusin", "focusout"]) grid.addEventListener(type, update);
}
