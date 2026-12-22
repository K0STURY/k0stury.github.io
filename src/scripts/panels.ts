// The gallery's breaks, read as they're scrolled to. On a manga page the [data-panel]s come in from
// the right, one after another; on a webtoon strip (data-band="strip") each one surfaces as you
// get down to it. Once each, and not at all for reduced motion.
export function setUpPanels(root: HTMLElement) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const show = (panel: HTMLElement, from: string, duration: number, delay = 0) => {
    panel.classList.remove("is-waiting");
    panel.animate([{ opacity: 0, translate: from }, { opacity: 1, translate: "0 0" }], {
      duration,
      delay,
      easing: "cubic-bezier(0.16, 1, 0.3, 1)",
      fill: "backwards",
    });
  };

  const seen = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        seen.unobserve(target);
        const panel = target as HTMLElement;
        if (panel.dataset.panel != null) show(panel, "0 70px", 1000);
        else panel.querySelectorAll<HTMLElement>("[data-panel]").forEach((p, i) => show(p, "60px 0", 520, i * 130));
      }
    },
    { rootMargin: "0px 0px -20% 0px" },
  );

  root.querySelectorAll<HTMLElement>("[data-band]").forEach((band) => {
    const panels = band.querySelectorAll<HTMLElement>("[data-panel]");
    panels.forEach((panel) => panel.classList.add("is-waiting"));
    if (band.dataset.band === "strip") panels.forEach((panel) => seen.observe(panel));
    else seen.observe(band);
  });
}
