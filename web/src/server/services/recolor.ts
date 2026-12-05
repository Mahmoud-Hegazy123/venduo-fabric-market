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
  const labs = new Float64Array(px.length);
  for (let i = 0; i < px.length; i += 3) labs.set(labOf(px[i], px[i + 1], px[i + 2]), i);
  const { mean, sd } = stats(labs);
  if (Math.hypot(sd[1], sd[2]) > 12) flags.push("multicolour");

  // Lightness keeps the photo's relief, scaled down when the target is near black or white so
  // shadows and highlights still fit; colour keeps a little of the photo's own variation (light).
  const room = Math.min(targetLab[0], 100 - targetLab[0]);
  const gain = Math.max(0.35, Math.min(1, room / (2.5 * sd[0] || 1)));
  const out = Buffer.alloc(px.length);
  let clippedCount = 0;
  const sum = [0, 0, 0];
  for (let i = 0; i < px.length; i += 3) {
    const lab: Lab = [
      targetLab[0] + (labs[i] - mean[0]) * gain,
      targetLab[1] + (labs[i + 1] - mean[1]) * 0.3,
      targetLab[2] + (labs[i + 2] - mean[2]) * 0.3,
    ];
    // Out of the screen's range: pull the colour toward grey a little at a time, keeping its lightness.
    let { rgb, clipped } = rgbOf(lab);
    for (let k = 0; clipped && k < 6; k++) {
      lab[1] *= 0.85; lab[2] *= 0.85;
      ({ rgb, clipped } = rgbOf(lab));
    }
    if (clipped || rgb.every((v) => v === 0) || rgb.every((v) => v === 255)) clippedCount++;
    out[i] = rgb[0]; out[i + 1] = rgb[1]; out[i + 2] = rgb[2];
    if ((i / 3) % 4 === 0) {
      const back = labOf(rgb[0], rgb[1], rgb[2]);
      sum[0] += back[0]; sum[1] += back[1]; sum[2] += back[2];
    }
  }
  const n = px.length / 3;
  if (clippedCount / n > 0.05) flags.push("clipped");
  const sampled = Math.ceil(n / 4);
  if (deltaE(sum.map((v) => v / sampled) as Lab, targetLab) > 6) flags.push("offTarget");

  const jpeg = await sharp(out, { raw: { width, height, channels: 3 } }).jpeg({ quality: 85 }).toBuffer();
  return { jpeg, hex: hexOf(rgbOf(targetLab).rgb), flags };
}
