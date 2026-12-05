import sharp from "sharp";
import { ValidationError } from "../errors";

/*
 * Colour previews of a fabric: the catalog's photo of one colour, recoloured to another colour's
 * swatch. Plain image arithmetic in CIE Lab, no generative model: each pixel keeps its lightness
 * relative to the photo's average (weave, folds, lighting and shadows), and its colour moves to the
 * target. A preview is an approximation, never a photo of the real colour, and is stored and shown
 * as one. When the result is likely wrong it is flagged for review instead of being trusted.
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

type Lab = [number, number, number];

const LIN = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
const fInv = (t: number) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
const gamma = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function labOfLinear(r: number, g: number, b: number): Lab {
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const labOf = (r: number, g: number, b: number) => labOfLinear(LIN[r], LIN[g], LIN[b]);

/** Lab to sRGB bytes; `clipped` is true when a channel had to be cut to fit. */
function rgbOf([L, A, B]: Lab): { rgb: [number, number, number]; clipped: boolean } {
  const y = (L + 16) / 116;
  const X = 0.95047 * fInv(y + A / 500), Y = fInv(y), Z = 1.08883 * fInv(y - B / 200);
  const lin = [3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z, -0.969266 * X + 1.8760108 * Y + 0.041556 * Z, 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z];
  let clipped = false;
  const rgb = lin.map((c) => {
    const v = Math.round(gamma(Math.max(0, Math.min(1, c))));
    if (c < -0.02 || c > 1.02) clipped = true;
    return v;
  }) as [number, number, number];
  return { rgb, clipped };
}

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

export const hexOf = ([r, g, b]: number[]) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const parseHex = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const deltaE = (p: Lab, q: Lab) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

async function pixels(data: Buffer, maxSide: number) {
  try {
    const { data: px, info } = await sharp(data).rotate().resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return { px, width: info.width, height: info.height };
  } catch {
    throw new ValidationError("That image could not be read");
  }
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
export async function swatchColor(data: Buffer) {
  const { px, width, height } = await pixels(data, 200);
  const labs: number[] = [];
  for (let y = Math.floor(height * 0.25); y < Math.ceil(height * 0.75); y++)
    for (let x = Math.floor(width * 0.25); x < Math.ceil(width * 0.75); x++) {
      const i = (y * width + x) * 3;
      labs.push(...labOf(px[i], px[i + 1], px[i + 2]));
    }
  if (!labs.length) throw new ValidationError("The colour chip is too small");
  const { mean, sd } = stats(Float64Array.from(labs));
  return { lab: mean, hex: hexOf(rgbOf(mean).rgb), even: Math.hypot(...sd) < 9 };
}

/**
 * Recolours `source` (the photo of one colour) to a target colour: a hex, or a cut-out chip whose
 * pixels give the colour. Returns a JPEG and the flags that need a person to look.
 */
export async function recolor(source: Buffer, target: { hex?: string | null; swatch?: Buffer | null }) {
  const flags: RecolorFlag[] = [];
  let targetLab: Lab;
  if (target.swatch) {
    const chip = await swatchColor(target.swatch);
    targetLab = chip.lab;
    if (!chip.even) flags.push("unevenSwatch");
  } else if (target.hex && /^#[0-9a-f]{6}$/i.test(target.hex)) {
    targetLab = labOf(...parseHex(target.hex));
    flags.push("noSwatch");
  } else {
    throw new ValidationError("Give the target colour as a chip image or a #rrggbb colour");
  }

  const { px, width, height } = await pixels(source, 1200);
  const all = new Float64Array(px.length);
  for (let i = 0; i < px.length; i += 3) all.set(labOf(px[i], px[i + 1], px[i + 2]), i);
  // The page around a cut-out swatch (pinked edges, corners) is not fabric: it stays as it is and is
  // left out of the averages.
  const page = backgroundMask(all, width, height);
  const fabricPx: number[] = [];
  for (let j = 0; j < page.length; j++) if (!page[j]) fabricPx.push(all[j * 3], all[j * 3 + 1], all[j * 3 + 2]);
  if (fabricPx.length < page.length * 0.2) throw new ValidationError("The photo shows too little fabric to make previews from");
  const labs = all;
  const { mean, sd } = stats(Float64Array.from(fabricPx));
  const n = fabricPx.length / 3;
  if (Math.hypot(sd[1], sd[2]) > 12) flags.push("multicolour");

  // Lightness keeps the photo's relief, scaled (the same for shadows and highlights, so the average
  // stays the target's) until nearly all of it fits between black and white around the target. A
  // near-white or near-black target keeps a little relief even if its extremes are cut.
  const devs = Float64Array.from({ length: n }, (_, k) => fabricPx[k * 3] - mean[0]).sort();
  const lo = -devs[Math.floor(n * 0.02)] || 1, hi = devs[Math.floor(n * 0.98)] || 1;
  const gain = Math.max(0.12, Math.min(1, (100 - targetLab[0]) / hi, targetLab[0] / lo));
  const out = Buffer.alloc(px.length);
  let clippedCount = 0;
  const sum = [0, 0, 0];
  let sampled = 0;
  for (let i = 0, j = 0; i < px.length; i += 3, j++) {
    if (page[j]) { out[i] = px[i]; out[i + 1] = px[i + 1]; out[i + 2] = px[i + 2]; continue; }
    const d = labs[i] - mean[0];
    let L = targetLab[0] + d * gain;
    if (L < 0 || L > 100) { clippedCount++; L = Math.max(0, Math.min(100, L)); }
    const lab: Lab = [L, targetLab[1] + (labs[i + 1] - mean[1]) * 0.3, targetLab[2] + (labs[i + 2] - mean[2]) * 0.3];
    // Out of the screen's range: pull the colour toward grey a little at a time, keeping its lightness.
    let { rgb, clipped } = rgbOf(lab);
    for (let k = 0; clipped && k < 8; k++) {
      lab[1] *= 0.85; lab[2] *= 0.85;
      ({ rgb, clipped } = rgbOf(lab));
    }
    out[i] = rgb[0]; out[i + 1] = rgb[1]; out[i + 2] = rgb[2];
    // The fabric's flat colour, away from deep shadows and highlights, is what is compared with the target.
    if (Math.abs(d) < 4) {
      sampled++;
      const back = labOf(rgb[0], rgb[1], rgb[2]);
      sum[0] += back[0]; sum[1] += back[1]; sum[2] += back[2];
    }
  }
  // A near-white or near-black colour always loses its brightest or darkest relief: that is how such
  // fabric looks, not a fault to check.
  if (clippedCount / n > 0.05 && targetLab[0] > 12 && targetLab[0] < 90) flags.push("clipped");
  if (sampled && deltaE(sum.map((v) => v / sampled) as Lab, targetLab) > 6) flags.push("offTarget");

  const jpeg = await sharp(out, { raw: { width, height, channels: 3 } }).jpeg({ quality: 85 }).toBuffer();
  return { jpeg, hex: hexOf(rgbOf(targetLab).rgb), flags };
}
