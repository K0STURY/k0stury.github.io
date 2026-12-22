// The home page's Mac-style windows (src/components/mac-window.astro). Any element with
// data-open-window="<id>" opens that window; [data-close-window] inside one closes it. They're
// dragged by the title bar, the one last touched is in front, and Escape closes that one.

const EDGE = 12; // px kept between a window and the screen's edge when it's placed
const BAR = 34; // the menu bar's height: windows can't go under it
const openers = new WeakMap<HTMLDialogElement, HTMLElement>();
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const isPhone = () => matchMedia("(max-width: 640px)").matches; // there the CSS places them

function place(win: HTMLElement, left: number, top: number) {
  // Always enough of the title bar on screen to grab it again
  win.style.left = `${Math.min(innerWidth - 80, Math.max(80 - win.offsetWidth, left))}px`;
  win.style.top = `${Math.min(innerHeight - 44, Math.max(BAR, top))}px`;
}

function bringToFront(win: HTMLElement) {
  document.querySelectorAll<HTMLElement>(".win").forEach((w) => w.classList.toggle("is-front", w === win));
}

function openWindow(win: HTMLDialogElement, opener: HTMLElement) {
  openers.set(win, opener);
  bringToFront(win);
  if (win.open) return win.focus();

  win.show();
  win.focus({ preventScroll: true });
  if (!win.style.left && !isPhone()) {
    const free = innerWidth - win.offsetWidth;
    place(win, Math.max(EDGE, free / 2), Math.max(BAR + EDGE, (innerHeight - win.offsetHeight) * 0.4));
  }
  if (!still()) {
    win.animate([{ opacity: 0, transform: "scale(0.94)" }, { opacity: 1, transform: "none" }], {
      duration: 220,
      easing: "cubic-bezier(0.2, 0.9, 0.25, 1)",
    });
  }
}

function closeWindow(win: HTMLDialogElement) {
  win.close();
  // An item in a menu that has since shut can't take focus: its menu's button does
  const opener = openers.get(win);
  const menu = opener?.closest("[popover]");
  (menu ? document.querySelector<HTMLElement>(`[popovertarget="${menu.id}"]`) : opener)?.focus({ preventScroll: true });
}

document.addEventListener("click", (e) => {
  const target = e.target as Element;
  const opener = target.closest<HTMLElement>("[data-open-window]");
  if (opener) {
    const win = document.getElementById(opener.dataset.openWindow!);
    if (win) openWindow(win as HTMLDialogElement, opener);
  }
  const closing = target.closest("[data-close-window]")?.closest<HTMLDialogElement>(".win");
  if (closing) closeWindow(closing);
});

document.addEventListener("keydown", (e) => {
  // The viewer, a menu or the settings sheet on top gets the key first
  if (e.key !== "Escape" || document.querySelector(".lb, [popover]:popover-open, dialog:modal")) return;
  const win = document.querySelector<HTMLDialogElement>(".win.is-front[open]") ?? document.querySelector<HTMLDialogElement>(".win[open]");
  if (win) closeWindow(win);
});

document.addEventListener("pointerdown", (e) => {
  const target = e.target as Element;
  const win = target.closest<HTMLElement>(".win");
  if (!win) return;
  bringToFront(win);

  const bar = target.closest<HTMLElement>(".win-bar");
  if (!bar || target.closest("button") || e.button !== 0 || isPhone()) return;
  const dx = e.clientX - win.offsetLeft;
  const dy = e.clientY - win.offsetTop;
  const move = (m: PointerEvent) => place(win, m.clientX - dx, m.clientY - dy);
  const stop = () => {
    bar.removeEventListener("pointermove", move);
    bar.removeEventListener("pointerup", stop);
    bar.removeEventListener("pointercancel", stop);
  };
  bar.setPointerCapture(e.pointerId);
  bar.addEventListener("pointermove", move);
  bar.addEventListener("pointerup", stop);
  bar.addEventListener("pointercancel", stop);
});

// A smaller browser window mustn't leave one stranded off screen
addEventListener("resize", () =>
  document.querySelectorAll<HTMLElement>(".win[open]").forEach((win) => win.style.left && place(win, win.offsetLeft, win.offsetTop)),
);
