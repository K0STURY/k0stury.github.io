// The tools' colour picker: the wheel (components/colour-wheel.astro) and the code boxes
// (components/colour-codes.astro) inside `root`, kept in step. Sets --picked on `root`.
import { hsvToRgb, parseColour, rgbToHsv, toFloatText, toHex, toRgbText, type HSV, type RGB } from "src/helpers/colour";

const FORMATS: Record<string, (rgb: RGB) => string> = { hex: toHex, rgb: toRgbText, float: toFloatText };
const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Calls `onPick` with every colour picked by hand; returns a way to show another one */
export function setUpColourPicker(root: HTMLElement, onPick: (hex: string) => void) {
  const ring = root.querySelector<HTMLElement>("[data-ring]")!;
  const shade = root.querySelector<HTMLElement>("[data-shade]")!;
  const boxes = [...root.querySelectorAll<HTMLInputElement>("[data-format]")];

  // The wheel's position is what's kept: a grey has no hue of its own, so the codes alone would lose it
  let hsv: HSV = { h: 0, s: 0, v: 0 };

  /** Shows a colour everywhere, but for the box being typed in */
  function show(rgb: RGB, typing?: HTMLInputElement) {
    const vars = { picked: toHex(rgb), hue: hsv.h, s: hsv.s, v: hsv.v };
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(`--${name}`, String(value));
    for (const box of boxes) {
      if (box === typing) continue;
      box.value = FORMATS[box.dataset.format!](rgb);
      box.removeAttribute("aria-invalid");
    }
    ring.setAttribute("aria-valuenow", String(Math.round(hsv.h) % 360));
    shade.setAttribute("aria-valuenow", String(Math.round(hsv.s * 100)));
    shade.setAttribute("aria-valuetext", `${Math.round(hsv.s * 100)}% saturation, ${Math.round(hsv.v * 100)}% brightness`);
  }
  function pick(change: Partial<HSV>) {
    hsv = { ...hsv, ...change };
    const rgb = hsvToRgb(hsv);
    show(rgb);
    onPick(toHex(rgb));
  }
  function find(rgb: RGB, typing?: HTMLInputElement) {
    const next = rgbToHsv(rgb);
    hsv = { ...next, h: next.s ? next.h : hsv.h };
    show(rgb, typing);
  }

  // Dragging, and the arrow keys (with Shift, bigger steps)
  const onDrag = (el: HTMLElement, move: (x: number, y: number) => void) => {
    const at = (event: PointerEvent) => {
      const box = el.getBoundingClientRect();
      move((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
    };
    el.addEventListener("pointerdown", (event) => (el.setPointerCapture(event.pointerId), at(event)));
    el.addEventListener("pointermove", (event) => el.hasPointerCapture(event.pointerId) && at(event));
  };
  const onArrows = (el: HTMLElement, move: (x: number, y: number) => void) =>
    el.addEventListener("keydown", (event) => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
      if (!step) return;
      event.preventDefault();
      move(...(step.map((n) => n * (event.shiftKey ? 10 : 1)) as [number, number]));
    });
  onDrag(ring, (x, y) => pick({ h: ((Math.atan2(x - 0.5, 0.5 - y) * 180) / Math.PI + 360) % 360 }));
  onDrag(shade, (x, y) => pick({ s: clamp(x), v: clamp(1 - y) }));
  onArrows(ring, (x, y) => pick({ h: (hsv.h + x + y + 360) % 360 }));
  onArrows(shade, (x, y) => pick({ s: clamp(hsv.s + x / 100), v: clamp(hsv.v + y / 100) }));

  // Every box takes every format; half-typed codes go back to the real colour
  for (const box of boxes) {
    box.addEventListener("input", () => {
      const rgb = parseColour(box.value, box.dataset.format === "float");
      box.toggleAttribute("aria-invalid", !rgb);
      if (!rgb) return;
      find(rgb, box);
      onPick(toHex(rgb));
    });
    box.addEventListener("focus", () => box.select());
    box.addEventListener("change", () => show(hsvToRgb(hsv)));
  }

  root.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((button) =>
    button.addEventListener("click", async () => {
      const box = boxes.find((b) => b.dataset.format === button.dataset.copy)!;
      const copied = await navigator.clipboard.writeText(box.value).then(() => true, () => false);
      if (!copied) box.select(); // not allowed to: ready for Ctrl+C instead
      button.textContent = copied ? "Copied" : "Press Ctrl+C";
      setTimeout(() => (button.textContent = "Copy"), 1400);
    }),
  );

  return (hex: string) => find(parseColour(hex) ?? [0, 0, 0]);
}
