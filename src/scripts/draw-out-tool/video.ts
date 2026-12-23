// The Draw out tool's video: every frame of a run drawn on a canvas (the background, the paper
// print, the art at that moment through the camera, the vignette, the grain) and encoded with
// Mediabunny. It all happens in the browser.
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, WebMOutputFormat, canEncodeVideo } from "mediabunny";
import { viewBoxOf } from "src/helpers/draw-out";
import type { View } from "./camera";

/** The paper print: its border and shadow as shares of the art's width */
export const PRINT = { mat: 0.03, shadow: 0.025, paper: "#fbfaf6", edge: "#0c0b0e" };
const GRAIN_TILE = 0.18; // the grain tile repeats at this share of the frame's width
const VIGNETTE = 0.65; // how dark the vignette's corners get at full strength

/** A tile of grey noise: the grain, in the preview and the video */
export const noise = (() => {
  const tile = Object.assign(document.createElement("canvas"), { width: 160, height: 160 });
  const ctx = tile.getContext("2d")!;
  const pixels = ctx.createImageData(160, 160);
  for (let i = 0; i < pixels.data.length; i += 4) pixels.data.fill(Math.random() * 255, i, i + 3), (pixels.data[i + 3] = 255);
  ctx.putImageData(pixels, 0, 0);
  return tile;
})();

/** The video's size (`w`, `h`), and where the art sits in it (`dx`, `dy`, `dw`, `dh`), in video pixels */
export type Frame = { w: number; h: number; dw: number; dh: number; dx: number; dy: number };
export type Look = { background: string; gradientTo: string | null; print: boolean; tilt: number; grain: number; vignette: number };
export type Job = {
  svg: SVGSVGElement; // with the run's animations on it, paused
  anims: Animation[];
  frame: Frame;
  look: Look;
  fps: number;
  total: number; // the video's length, ms
  closest: number; // the closest the camera and the push in ever get, as a zoom
  show: (t: number) => View & { k: number }; // puts the run at video time t; says where the camera is, and the push in
  at: (t: number) => number; // the painting time at video time t
  signal: AbortSignal; // aborted: stops, and throws
  onProgress: (share: number) => void;
};

/** Makes the video: an MP4, or a WebM where the browser can't make those */
export async function makeVideo(job: Job): Promise<{ blob: Blob; type: "mp4" | "webm" }> {
  const { svg, anims, frame: f, fps, total } = job;
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.style.removeProperty("transform");
  await lighterImages(svg, copy, f.dw * job.closest);
  const svgAt = momentAsSvg(svg, copy, anims, f);

  const mp4 = await canEncodeVideo("avc", { width: f.w, height: f.h });
  if (!mp4 && !(await canEncodeVideo("vp9", { width: f.w, height: f.h }))) throw new Error("This browser can't make videos. Try Chrome or Edge.");
  const canvas = Object.assign(document.createElement("canvas"), { width: f.w, height: f.h });
  const draw = compositor(canvas.getContext("2d")!, f, job.look);
  const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat(), target: new BufferTarget() });
  const source = new CanvasSource(canvas, { codec: mp4 ? "avc" : "vp9", quality: new Quality("high") });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();

  const frames = Math.ceil((total / 1000) * fps);
  let art = new Image();
  let url = "";
  let shown = ""; // the moment `art` shows: a frame just like the last (the hold, the teaser) reuses it
  for (let i = 0; i <= frames; i++) {
    if (job.signal.aborted) {
      URL.revokeObjectURL(url);
      await output.cancel();
      job.signal.throwIfAborted();
    }
    const t = (i / fps) * 1000;
    const view = job.show(t);
    const moment = `${job.at(t)} ${view.s} ${view.x} ${view.y}`;
    if (moment !== shown) {
      // A new image each time: Firefox, given a reused one a new src, says it's decoded before
      // it's loaded, and the frame comes out blank
      URL.revokeObjectURL(url);
      url = URL.createObjectURL(new Blob([svgAt(view)], { type: "image/svg+xml" }));
      art = new Image();
      art.src = url;
      await art.decode();
      shown = moment;
    }
    draw(art, view);
    await source.add(i / fps, 1 / fps);
    job.onProgress(i / frames);
  }
  URL.revokeObjectURL(url);
  await output.finalize();
  return { blob: new Blob([output.target.buffer!], { type: mp4 ? "video/mp4" : "video/webm" }), type: mp4 ? "mp4" : "webm" };
}

// A moment of the run as svg text: the animated styles copied from each animated element onto its
// twin in `copy`, and just the camera's window of the art (a viewBox) at the size it's shown: sharp
// up close, and never bigger than the frame
function momentAsSvg(svg: SVGSVGElement, copy: SVGSVGElement, anims: Animation[], f: Frame) {
  const originals = [...svg.querySelectorAll("*")];
  const twins = [...copy.querySelectorAll("*")] as SVGElement[];
  const baked = anims.flatMap((a) => {
    const effect = a.effect as KeyframeEffect;
    const twin = twins[originals.indexOf(effect.target!)];
    const props = [...new Set(effect.getKeyframes().flatMap(Object.keys))].filter((p) => !["offset", "computedOffset", "easing", "composite"].includes(p));
    return twin ? [{ el: effect.target!, twin, props }] : [];
  });
  const vb = viewBoxOf(svg);
  const [vx, vy, vw, vh] = [vb.x, vb.y, vb.width, vb.height];
  return (view: View) => {
    for (const { el, twin, props } of baked) {
      const now = getComputedStyle(el) as unknown as Record<string, string>;
      for (const p of props) (twin.style as unknown as Record<string, string>)[p] = now[p];
    }
    copy.setAttribute("viewBox", `${vx - (view.x / view.s) * vw} ${vy - (view.y / view.s) * vh} ${vw / view.s} ${vh / view.s}`);
    copy.setAttribute("width", String(f.dw));
    copy.setAttribute("height", String(f.dh));
    return new XMLSerializer().serializeToString(copy);
  };
}

// Draws a frame: the background, then (pushed in about the art's middle) the print and the art,
// then the vignette and the grain over everything
function compositor(ctx: CanvasRenderingContext2D, f: Frame, look: Look) {
  const background = (() => {
    if (!look.gradientTo) return look.background;
    const g = ctx.createLinearGradient(0, 0, 0, f.h);
    g.addColorStop(0, look.background);
    g.addColorStop(1, look.gradientTo);
    return g;
  })();
  const vignette = (() => {
    if (!look.vignette) return null;
    const r = Math.hypot(f.w, f.h) / 2;
    const g = ctx.createRadialGradient(f.w / 2, f.h / 2, r * 0.55, f.w / 2, f.h / 2, r);
    g.addColorStop(0, "rgba(0, 0, 0, 0)");
    g.addColorStop(1, `rgba(0, 0, 0, ${VIGNETTE * look.vignette})`);
    return g;
  })();
  const grain = look.grain ? ctx.createPattern(noise, "repeat") : null;
  const [cx, cy] = [f.dx + f.dw / 2, f.dy + f.dh / 2];
  const about = (transform: () => void) => (ctx.translate(cx, cy), transform(), ctx.translate(-cx, -cy));

  return (art: HTMLImageElement, view: View & { k: number }) => {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, f.w, f.h);
    ctx.save();
    about(() => ctx.scale(view.k, view.k));
    if (look.print) {
      const [mat, shadow] = [PRINT.mat * f.dw, PRINT.shadow * f.dw];
      about(() => ctx.rotate((look.tilt * Math.PI) / 180));
      ctx.fillStyle = PRINT.edge;
      ctx.fillRect(f.dx - mat + shadow, f.dy - mat + shadow, f.dw + 2 * mat, f.dh + 2 * mat);
      ctx.fillStyle = PRINT.paper;
      ctx.fillRect(f.dx - mat, f.dy - mat, f.dw + 2 * mat, f.dh + 2 * mat);
    }
    ctx.beginPath();
    ctx.rect(f.dx, f.dy, f.dw, f.dh);
    ctx.clip();
    ctx.drawImage(art, f.dx, f.dy, f.dw, f.dh);
    ctx.restore();
    if (vignette) {
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, f.w, f.h);
    }
    if (grain) {
      // Moved every frame, so it shimmers like film instead of sitting on the picture
      grain.setTransform(new DOMMatrix().translate(Math.random() * f.w, Math.random() * f.h).scale((GRAIN_TILE * f.w) / noise.width));
      Object.assign(ctx, { globalCompositeOperation: "overlay", globalAlpha: look.grain * 0.5, fillStyle: grain });
      ctx.fillRect(0, 0, f.w, f.h);
      Object.assign(ctx, { globalCompositeOperation: "source-over", globalAlpha: 1 });
    }
  };
}

// Pictures placed in the art (a texture layer, say) are decoded all over again every frame, and a
// big PNG is most of a frame's time. Made WebP once, no bigger than the video ever shows them
// (`artPx`: the art's width at the closest camera), they decode several times faster.
async function lighterImages(svg: SVGSVGElement, copy: SVGSVGElement, artPx: number) {
  const art = svg.getBoundingClientRect();
  const originals = [...svg.querySelectorAll("image")];
  for (const [i, image] of [...copy.querySelectorAll("image")].entries()) {
    const attr = image.hasAttribute("href") ? "href" : "xlink:href";
    const href = image.getAttribute(attr) ?? "";
    if (!href.startsWith("data:image/")) continue;
    // Its widest showing: drawn itself, or by a <use>; half again for bounces and rounding
    const uses = [...svg.querySelectorAll("use")].filter((use) => image.id && (use.getAttribute("href") ?? use.getAttribute("xlink:href")) === `#${image.id}`);
    const widest = Math.max(...[originals[i], ...uses].map((el) => el.getBoundingClientRect().width));
    const pic = new Image();
    pic.src = href;
    if (!(await pic.decode().then(() => true, () => false)) || !pic.naturalWidth) continue;
    const scale = widest > 0 ? Math.min(1, ((widest / art.width) * artPx * 1.5) / pic.naturalWidth) : 1;
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(pic.naturalWidth * scale)), height: Math.max(1, Math.round(pic.naturalHeight * scale)) });
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(pic, 0, 0, canvas.width, canvas.height);
    image.setAttribute(attr, canvas.toDataURL("image/webp", 0.92)); // a PNG where WebP can't be made: still smaller
  }
}
