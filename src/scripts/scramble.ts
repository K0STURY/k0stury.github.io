// The "Kostur." title scramble: the letters tumble through symbols and settle left to right, with
// "tur." in the accent colour. Runs straight away and again on every hover. Used by the nav's title
// and anywhere else the name appears as a logo; style .glitching for the jitter while it runs.

const SYMBOLS = "!@#$%&*?/\\|<>{}[]~^";
const DURATION = 800;
const STEPS = 12;

// The symbols include < > &, which would be read as markup
const escape = (ch: string) => (ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : ch === "&" ? "&amp;" : ch);

export function scrambleTitle(el: HTMLElement, text = "Kostur.", accentStart = 3) {
  let step = 0;
  let timer: ReturnType<typeof setTimeout>;

  const tick = () => {
    if (step >= STEPS) {
      el.innerHTML = `${text.slice(0, accentStart)}<span class="text-accent">${text.slice(accentStart)}</span>`;
      el.classList.remove("glitching");
      return;
    }
    let html = "";
    for (let i = 0; i < text.length; i++) {
      const settled = i / text.length < step / STEPS;
      const ch = escape(settled ? text[i] : SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)]);
      html += i >= accentStart ? `<span class="text-accent">${ch}</span>` : ch;
    }
    el.innerHTML = html;
    step++;
    timer = setTimeout(tick, DURATION / STEPS);
  };

  const run = () => {
    clearTimeout(timer);
    step = 0;
    el.classList.add("glitching");
    tick();
  };

  // Hooked up once per element, however often the page asks (the nav lives across page changes)
  if (!el.dataset.scramble) {
    el.dataset.scramble = "on";
    el.addEventListener("mouseenter", run);
  }
  run();
}
