// Colours as people write them, and as the tools' colour wheel needs them.
export type RGB = [number, number, number];
export type HSV = { h: number; s: number; v: number }; // hue 0-360, saturation and brightness 0-1

export const toHex = (rgb: RGB) => "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
/** Each channel from 0 to 1, as shaders and game engines take them; three decimals keep it exact */
export const toFloatText = (rgb: RGB) => rgb.map((v) => (v / 255).toFixed(3)).join(", ");
export const toRgbText = (rgb: RGB) => `rgb(${rgb.join(", ")})`;

/** Hex (#1af, 11aaff), RGB ("rgb(17, 170, 255)", "17 170 255") or floats ("0.07, 0.67, 1",
 *  "vec3(0.07, 0.67, 1.0)", "0.07f, 0.67f, 1f") as numbers; null if it's none of them. Whole numbers
 *  ("1, 0, 1") are RGB, unless `floats` says otherwise. */
export function parseColour(text: string, floats = false): RGB | null {
  const hex = text.trim().match(/^#?([\da-f]{3}|[\da-f]{6})$/i)?.[1];
  if (hex) return (hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)!).map((pair) => parseInt(pair, 16)) as RGB;
  // A fourth number is how see-through it is: left out
  const units = text.trim().match(/^[\w.\s]*?\(?\s*(\d*\.?\d+|\d+\.)f?[\s,]+(\d*\.?\d+|\d+\.)f?[\s,]+(\d*\.?\d+|\d+\.)f?(?:[\s,]+[\d.]+f?)?\s*\)?;?$/i)?.slice(1).map(Number);
  if (units && (floats || units.some((v) => v % 1)) && units.every((v) => v <= 1)) return units.map((v) => Math.round(v * 255)) as RGB;
  const rgb = text.trim().match(/^(?:rgb)?\s*\(?\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*\)?$/i)?.slice(1).map(Number);
  return rgb?.every((v) => v <= 255) ? (rgb as RGB) : null;
}

export function hsvToRgb({ h, s, v }: HSV): RGB {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return [channel(5), channel(3), channel(1)];
}

export function rgbToHsv([r, g, b]: RGB): HSV {
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  const sixth = !range ? 0 : max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return { h: sixth * 60, s: max ? range / max : 0, v: max / 255 };
}

export type Lab = { l: number; a: number; b: number };

/** A colour in OKLab, where the distance between two is about how different they look */
export function toOklab(rgb: RGB): Lab {
  const [r, g, b] = rgb.map((v) => (v / 255 > 0.04045 ? ((v / 255 + 0.055) / 1.055) ** 2.4 : v / 255 / 12.92));
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

export function fromOklab({ l, a, b }: Lab): RGB {
  const [x, y, z] = [l + 0.3963377774 * a + 0.2158037573 * b, l - 0.1055613458 * a - 0.0638541728 * b, l - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3);
  const linear = [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
  return linear.map((v) => Math.round(255 * Math.min(1, Math.max(0, v > 0.0031308 ? 1.055 * v ** (1 / 2.4) - 0.055 : 12.92 * v)))) as RGB;
}
