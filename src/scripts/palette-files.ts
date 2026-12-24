// Palettes in and out of files, for /workshop/palette. Reads .ase (Affinity, Adobe, Procreate), .aco
// (Photoshop), .gpl (Krita, GIMP, Inkscape, Aseprite), JASC .pal, and any text with colour codes in it.
import { hsvToRgb, parseColour, toHex, type RGB } from "src/helpers/colour";

export type Swatch = { hex: string; name: string };
export type Palette = { name: string; colours: Swatch[] };

const rgbOf = (hex: string) => parseColour(hex)!;
const fromUnit = (values: number[]) => toHex(values.map((v) => Math.round(255 * Math.min(1, Math.max(0, v)))) as RGB);
const fromCmyk = ([c, m, y, k]: number[]) => fromUnit([c, m, y].map((ink) => (1 - ink) * (1 - k)));

/** Lab (L 0-100, measured in D50 as Adobe does) as sRGB */
function fromLab(l: number, a: number, b: number) {
  const fy = (l + 16) / 116;
  const curve = (t: number) => (t > 6 / 29 ? t ** 3 : (3 * 36 * (t - 4 / 29)) / 841);
  const [x, y, z] = [0.9642 * curve(fy + a / 500), curve(fy), 0.8249 * curve(fy - b / 200)];
  const linear = [3.1339 * x - 1.6169 * y - 0.4906 * z, -0.9788 * x + 1.9161 * y + 0.0335 * z, 0.0719 * x - 0.229 * y + 1.4052 * z];
  return fromUnit(linear.map((v) => (v > 0.0031308 ? 1.055 * v ** (1 / 2.4) - 0.055 : 12.92 * v)));
}

// ---- .ase: "ASEF", a version, a count, then blocks, all big-endian. A name's length counts its
// characters (two bytes each) and the zero that ends it.
const COLOUR = 1;

function readAse(view: DataView): Swatch[] {
  const colours: Swatch[] = [];
  for (let at = 12; at + 6 <= view.byteLength; ) {
    const type = view.getUint16(at);
    const next = at + 6 + view.getUint32(at + 2);
    if (type === COLOUR) {
      const length = view.getUint16(at + 6);
      const name = String.fromCharCode(...Array.from({ length }, (_, i) => view.getUint16(at + 8 + i * 2))).replace(/\0/g, "");
      const model = at + 8 + length * 2;
      const values = (count: number) => Array.from({ length: count }, (_, i) => view.getFloat32(model + 4 + i * 4));
      const read: Record<string, () => string> = {
        RGB: () => fromUnit(values(3)),
        CMYK: () => fromCmyk(values(4)),
        GRAY: () => fromUnit(Array(3).fill(values(1)[0])),
        LAB: () => (([l, a, b]) => fromLab(l * 100, a, b))(values(3)),
      };
      const hex = read[String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(model + i))).trim().toUpperCase()]?.();
      if (hex) colours.push({ hex, name });
    }
    at = next;
  }
  return colours;
}

function writeAse({ colours }: Palette) {
  const size = 12 + colours.reduce((sum, { name }) => sum + 28 + name.length * 2, 0);
  const view = new DataView(new ArrayBuffer(size));
  let at = 0;
  const u16 = (v: number) => (view.setUint16(at, v), (at += 2));
  const u32 = (v: number) => (view.setUint32(at, v), (at += 4));
  const ascii = (text: string) => [...text].forEach((c) => view.setUint8(at++, c.charCodeAt(0)));
  ascii("ASEF");
  u16(1);
  u16(0);
  u32(colours.length);
  for (const { hex, name } of colours) {
    u16(COLOUR);
    u32(22 + name.length * 2);
    u16(name.length + 1);
    for (let i = 0; i < name.length; i++) u16(name.charCodeAt(i));
    u16(0);
    ascii("RGB ");
    for (const v of rgbOf(hex)) view.setFloat32(at, v / 255), (at += 4);
    u16(2); // a normal colour, not global or spot
  }
  return view.buffer;
}

// ---- .aco: a version and a count, then ten bytes a colour. A second copy with names can follow; the
// first is enough.
function readAco(view: DataView): Swatch[] {
  const count = view.getUint16(2);
  const colours: Swatch[] = [];
  const named = view.getUint16(0) === 2;
  for (let i = 0, at = 4; i < count && at + 10 <= view.byteLength; i++) {
    const space = view.getUint16(at);
    const v = [2, 4, 6, 8].map((offset) => view.getUint16(at + offset) / 65535);
    const lab = [view.getUint16(at + 2), view.getInt16(at + 4), view.getInt16(at + 6)].map((n) => n / 100);
    const hex =
      space === 0 ? fromUnit(v.slice(0, 3))
      : space === 1 ? toHex(hsvToRgb({ h: v[0] * 360, s: v[1], v: v[2] }))
      : space === 2 ? fromCmyk(v.map((ink) => 1 - ink)) // stored the other way round
      : space === 7 ? fromLab(lab[0], lab[1], lab[2])
      : space === 8 ? fromUnit(Array(3).fill(1 - (v[0] * 65535) / 10000))
      : null;
    if (hex) colours.push({ hex, name: "" });
    at += 10;
    if (named) at += 4 + view.getUint32(at) * 2;
  }
  return colours;
}

// ---- Text: rows of "r g b name" (.gpl, .pal), or else every colour code in it
export function readText(text: string): Swatch[] {
  if (/^\s*(GIMP Palette|JASC-PAL)/i.test(text))
    return text.split(/\r?\n/).flatMap((line) => {
      const row = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)(?:\s+(.*))?$/);
      const rgb = row && parseColour(row.slice(1, 4).join(" "));
      return rgb ? [{ hex: toHex(rgb), name: /^(untitled|#?[\da-f]{6})?$/i.test(row[4]?.trim() ?? "") ? "" : row[4].trim() }] : [];
    });
  const marked = text.match(/#[\da-f]{3,8}\b|rgba?\([^)]*\)/gi);
  // Bare codes, as Lospec's .hex files have them; eight digits are paint.net's, see-through part first
  const codes = marked ?? text.match(/\b(?:[\da-f]{8}|[\da-f]{6})\b/gi)?.map((code) => code.slice(-6)) ?? [];
  return codes.flatMap((code) => {
    const plain = code.startsWith("#") ? (code.length > 7 ? code.slice(0, 7) : code.length === 5 ? code.slice(0, 4) : code) : /^rgba/i.test(code) ? code.replace(/^rgba/i, "rgb").replace(/,[^,]*\)$/, ")") : code;
    const rgb = parseColour(plain);
    return rgb ? [{ hex: toHex(rgb), name: "" }] : [];
  });
}

/** The palette in a file; no colours if there's none to be found */
export async function readPalette(file: File): Promise<Palette> {
  const buffer = await file.arrayBuffer();
  const view = new DataView(buffer);
  const text = new TextDecoder().decode(buffer);
  const name = text.match(/^GIMP Palette\s+Name:[ \t]*(.+)/i)?.[1].trim() || file.name.replace(/\.[^.]+$/, "");
  try {
    return { name, colours: text.startsWith("ASEF") ? readAse(view) : /\.aco$/i.test(file.name) ? readAco(view) : text.includes("\0") ? [] : readText(text) };
  } catch {
    return { name, colours: [] }; // cut short, or not what it says it is
  }
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const writeGpl = ({ name, colours }: Palette) =>
  `GIMP Palette\nName: ${oneLine(name)}\nColumns: 8\n#\n${colours.map(({ hex, name }) => `${rgbOf(hex).map((v) => String(v).padStart(3)).join(" ")}\t${oneLine(name) || hex}\n`).join("")}`;

/** The palette as a picture: each colour with its code on it */
function drawPalette({ colours }: Palette): Promise<Blob> {
  const [side, columns] = [240, Math.min(colours.length, Math.max(4, Math.ceil(Math.sqrt(colours.length * 1.6))))];
  const canvas = Object.assign(document.createElement("canvas"), { width: side * columns, height: side * Math.ceil(colours.length / columns) });
  const ctx = canvas.getContext("2d")!;
  ctx.font = "600 30px system-ui, sans-serif";
  colours.forEach(({ hex }, i) => {
    const [x, y] = [(i % columns) * side, Math.floor(i / columns) * side];
    const [r, g, b] = rgbOf(hex);
    ctx.fillStyle = hex;
    ctx.fillRect(x, y, side, side);
    ctx.fillStyle = r * 0.299 + g * 0.587 + b * 0.114 > 140 ? "#111" : "#fff";
    ctx.fillText(hex, x + 20, y + side - 24);
  });
  return new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("no picture"))), "image/png"));
}

export const EXPORTS: Record<string, (palette: Palette) => Blob | Promise<Blob>> = {
  ase: (palette) => new Blob([writeAse(palette)]),
  gpl: (palette) => new Blob([writeGpl(palette)]),
  hex: ({ colours }) => new Blob([colours.map(({ hex }) => hex.slice(1) + "\n").join("")]),
  png: drawPalette,
};
