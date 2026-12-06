/*
 * Colour previews of a fabric: the catalog's photo of one colour, recoloured to another colour's
 * chip. Plain image arithmetic in CIE Lab, no generative model: each pixel keeps its lightness
 * relative to the photo's average (weave, folds, lighting and shadows), and its colour moves to the
 * target. A preview is an approximation, never a photo of the real colour, and is stored and shown
 * as one. When the result is likely wrong it is flagged for review instead of being trusted.
 *
 * Pure functions on raw pixels, with no dependencies: the server runs them through sharp
 * (server/services/recolor.ts) and the catalog review runs them in the browser on a canvas, so a
 * fabric's 80 previews take seconds instead of 80 requests.
 */

export type RecolorFlag =
  /** The photo has several colours (a print, a melange): recolouring it would be wrong. */
  | "multicolour"
  /** The target came from the reader's reading of the chip, not from the chip's pixels. */
  | "noSwatch"
  /** The chip isn't one even colour (a label, a border, a shadow inside the cut). */
  | "unevenSwatch"
  /** Too much of the photo hit pure black or white: the texture is partly lost. */
  | "clipped"
  /** The preview's average colour is far from the target. */
  | "offTarget";

export type Lab = [number, number, number];
/** Raw pixels, RGB or RGBA (a canvas's ImageData, or sharp's raw output). */
export type Pixels = { data: Uint8Array | Uint8ClampedArray; width: number; height: number; channels: number };

const LIN = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
const fInv = (t: number) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
// Linear light to an sRGB byte, from a table: the power function per pixel is what made 80 previews slow.
const GAMMA = Uint8Array.from({ length: 4096 }, (_, i) => {
  const c = i / 4095;
  return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
});
const gamma = (c: number) => GAMMA[Math.round(c * 4095)];

function labOfLinear(r: number, g: number, b: number): Lab {
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export const labOf = (r: number, g: number, b: number) => labOfLinear(LIN[r], LIN[g], LIN[b]);

/** Lab to sRGB bytes; `clipped` is true when a channel had to be cut to fit. */
export function rgbOf([L, A, B]: Lab): { rgb: [number, number, number]; clipped: boolean } {
  const y = (L + 16) / 116;
  const X = 0.95047 * fInv(y + A / 500), Y = fInv(y), Z = 1.08883 * fInv(y - B / 200);
  const lin = [3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z, -0.969266 * X + 1.8760108 * Y + 0.041556 * Z, 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z];
  let clipped = false;
  const rgb = lin.map((c) => {
    const v = gamma(Math.max(0, Math.min(1, c)));
    if (c < -0.02 || c > 1.02) clipped = true;
    return v;
  }) as [number, number, number];
  return { rgb, clipped };
}

export const hexOf = ([r, g, b]: number[]) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
export const labOfHex = (hex: string) => labOf(...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]));
const deltaE = (p: Lab, q: Lab) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

/**
 * The page around a cut-out swatch: near-white, low-colour pixels joined to the photo's border. A
 * photo of fabric edge to edge has none.
 */
function backgroundMask(labs: Float64Array, width: number, height: number) {
  const n = width * height;
  const light = (j: number) => labs[j * 3] > 88 && Math.hypot(labs[j * 3 + 1], labs[j * 3 + 2]) < 8;
  const mask = new Uint8Array(n);
  const stack: number[] = [];
  for (let x = 0; x < width; x++) { stack.push(x, (height - 1) * width + x); }
  for (let y = 0; y < height; y++) { stack.push(y * width, y * width + width - 1); }
  while (stack.length) {
    const j = stack.pop()!;
    if (mask[j] || !light(j)) continue;
    mask[j] = 1;
    const x = j % width;
    if (x > 0) stack.push(j - 1);
    if (x < width - 1) stack.push(j + 1);
    if (j >= width) stack.push(j - width);
    if (j < n - width) stack.push(j + width);
  }
  return mask;
}

function stats(labs: Float64Array) {
  const n = labs.length / 3;
  const mean = [0, 0, 0];
  for (let i = 0; i < labs.length; i++) mean[i % 3] += labs[i] / n;
  const sd = [0, 0, 0];
  for (let i = 0; i < labs.length; i++) sd[i % 3] += (labs[i] - mean[i % 3]) ** 2 / n;
  return { mean: mean as Lab, sd: sd.map(Math.sqrt) as Lab };
}

/** A chip's colour: the middle of the cut (away from borders and labels), and whether it is even. */
export function swatchColor(p: Pixels) {
  const { data, width, height, channels } = p;
  const labs: number[] = [];
  for (let y = Math.floor(height * 0.25); y < Math.ceil(height * 0.75); y++)
    for (let x = Math.floor(width * 0.25); x < Math.ceil(width * 0.75); x++) {
      const i = (y * width + x) * channels;
      labs.push(...labOf(data[i], data[i + 1], data[i + 2]));
    }
  if (!labs.length) throw new Error("The colour chip is too small");
  const { mean, sd } = stats(Float64Array.from(labs));
  return { lab: mean, hex: hexOf(rgbOf(mean).rgb), even: Math.hypot(...sd) < 9 };
}

/** A fabric photo read once (colours, the page around it, averages), then recoloured to any number of colours. */
export type PreparedSource = {
  width: number; height: number; channels: number;
  original: Uint8Array | Uint8ClampedArray;
  labs: Float64Array; page: Uint8Array;
  mean: Lab; n: number; lo: number; hi: number; multicolour: boolean;
};

export function prepareSource(p: Pixels): PreparedSource {
  const { data, width, height, channels } = p;
  const count = width * height;
  const labs = new Float64Array(count * 3);
  for (let j = 0; j < count; j++) labs.set(labOf(data[j * channels], data[j * channels + 1], data[j * channels + 2]), j * 3);
  // The page around a cut-out swatch (pinked edges, corners) is not fabric: it stays as it is and is
  // left out of the averages.
  const page = backgroundMask(labs, width, height);
  const fabricPx: number[] = [];
  for (let j = 0; j < count; j++) if (!page[j]) fabricPx.push(labs[j * 3], labs[j * 3 + 1], labs[j * 3 + 2]);
  if (fabricPx.length < count * 3 * 0.2) throw new Error("The photo shows too little fabric to make previews from");
  const { mean, sd } = stats(Float64Array.from(fabricPx));
  const n = fabricPx.length / 3;
  const devs = Float64Array.from({ length: n }, (_, k) => fabricPx[k * 3] - mean[0]).sort();
  return {
    width, height, channels, original: data, labs, page, mean, n,
    lo: -devs[Math.floor(n * 0.02)] || 1, hi: devs[Math.floor(n * 0.98)] || 1,
    multicolour: Math.hypot(sd[1], sd[2]) > 12,
  };
}

/**
 * The prepared photo recoloured to a target colour: pixels with the source's channels, the target as
 * a hex, and the flags that need a person to look.
 */
export function recolorPrepared(src: PreparedSource, targetLab: Lab, startFlags: RecolorFlag[] = []) {
  const flags = [...startFlags];
  if (src.multicolour) flags.push("multicolour");
  const { width, height, channels, original, labs, page, mean, n, lo, hi } = src;
  // Lightness keeps the photo's relief, scaled (the same for shadows and highlights, so the average
  // stays the target's) until nearly all of it fits between black and white around the target. A
  // near-white or near-black target keeps a little relief even if its extremes are cut.
  const gain = Math.max(0.12, Math.min(1, (100 - targetLab[0]) / hi, targetLab[0] / lo));
  const out = new Uint8ClampedArray(width * height * channels);
  let clippedCount = 0;
  let sL = 0, sA = 0, sB = 0;
  let sampled = 0;
  const E = 216 / 24389, K = 24389 / 27;
  // The same arithmetic as labOf / rgbOf, written out without allocating anything per pixel (this
  // loop runs for every pixel of every colour).
  for (let j = 0; j < width * height; j++) {
    const o = j * channels, i = j * 3;
    if (channels === 4) out[o + 3] = 255;
    if (page[j]) { out[o] = original[o]; out[o + 1] = original[o + 1]; out[o + 2] = original[o + 2]; continue; }
    const d = labs[i] - mean[0];
    let L = targetLab[0] + d * gain;
    if (L < 0 || L > 100) { clippedCount++; L = L < 0 ? 0 : 100; }
    let A = targetLab[1] + (labs[i + 1] - mean[1]) * 0.3;
    let B = targetLab[2] + (labs[i + 2] - mean[2]) * 0.3;
    let r = 0, g = 0, b = 0;
    // Out of the screen's range: pull the colour toward grey a little at a time, keeping its lightness.
    for (let k = 0; k <= 8; k++) {
      const fy = (L + 16) / 116, fx = fy + A / 500, fz = fy - B / 200;
      const X = 0.95047 * (fx * fx * fx > E ? fx * fx * fx : (116 * fx - 16) / K);
      const Y = fy * fy * fy > E ? fy * fy * fy : (116 * fy - 16) / K;
      const Z = 1.08883 * (fz * fz * fz > E ? fz * fz * fz : (116 * fz - 16) / K);
      r = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z;
      g = -0.969266 * X + 1.8760108 * Y + 0.041556 * Z;
      b = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;
      if (r >= -0.02 && r <= 1.02 && g >= -0.02 && g <= 1.02 && b >= -0.02 && b <= 1.02) break;
      A *= 0.85; B *= 0.85;
    }
    out[o] = GAMMA[Math.round((r < 0 ? 0 : r > 1 ? 1 : r) * 4095)];
    out[o + 1] = GAMMA[Math.round((g < 0 ? 0 : g > 1 ? 1 : g) * 4095)];
    out[o + 2] = GAMMA[Math.round((b < 0 ? 0 : b > 1 ? 1 : b) * 4095)];
    // The fabric's flat colour, away from deep shadows and highlights, is what is compared with the target.
    if (d < 4 && d > -4) { sampled++; sL += L; sA += A; sB += B; }
  }
  // A near-white or near-black colour always loses its brightest or darkest relief: that is how such
  // fabric looks, not a fault to check.
  if (clippedCount / n > 0.05 && targetLab[0] > 12 && targetLab[0] < 90) flags.push("clipped");
  if (sampled && deltaE([sL / sampled, sA / sampled, sB / sampled], targetLab) > 6) flags.push("offTarget");
  return { data: out, width, height, channels, hex: hexOf(rgbOf(targetLab).rgb), flags };
}

/** The target colour from a chip's pixels (preferred) or a hex, with the flags that come with it. */
export function targetOf(target: { swatch?: Pixels | null; hex?: string | null }): { lab: Lab; flags: RecolorFlag[] } {
  if (target.swatch) {
    const chip = swatchColor(target.swatch);
    return { lab: chip.lab, flags: chip.even ? [] : ["unevenSwatch"] };
  }
  if (target.hex && /^#[0-9a-f]{6}$/i.test(target.hex)) return { lab: labOfHex(target.hex), flags: ["noSwatch"] };
  throw new Error("Give the target colour as a chip image or a #rrggbb colour");
}
