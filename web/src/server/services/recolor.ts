import sharp from "sharp";
import { prepareSource, recolorPrepared, swatchColor as swatchColorOf, targetOf, type Pixels } from "@/lib/lab-recolor";
import { ValidationError } from "../errors";

/*
 * Colour previews on the server: sharp reads and writes the images, and the colour arithmetic is
 * lib/lab-recolor (the same the catalog review runs in the browser).
 */

export type { RecolorFlag } from "@/lib/lab-recolor";
export { hexOf } from "@/lib/lab-recolor";

async function pixels(data: Buffer, maxSide: number): Promise<Pixels> {
  try {
    const { data: px, info } = await sharp(data).rotate().resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data: px, width: info.width, height: info.height, channels: 3 };
  } catch {
    throw new ValidationError("That image could not be read");
  }
}

/** Errors from the arithmetic (too small a chip, too little fabric) are the caller's to fix. */
const asValidation = <T,>(fn: () => T): T => {
  try {
    return fn();
  } catch (err) {
    throw new ValidationError(err instanceof Error ? err.message : String(err));
  }
};

/** A chip's colour: the middle of the cut (away from borders and labels), and whether it is even. */
export async function swatchColor(data: Buffer) {
  const p = await pixels(data, 200);
  return asValidation(() => swatchColorOf(p));
}

/**
 * Recolours `source` (the photo of one colour) to a target colour: a hex, or a cut-out chip whose
 * pixels give the colour. Returns a JPEG and the flags that need a person to look.
 */
export async function recolor(source: Buffer, target: { hex?: string | null; swatch?: Buffer | null }) {
  const swatch = target.swatch ? await pixels(target.swatch, 200) : null;
  const t = asValidation(() => targetOf({ swatch, hex: target.hex }));
  const src = await pixels(source, 1200);
  const out = asValidation(() => recolorPrepared(prepareSource(src), t.lab, t.flags));
  const jpeg = await sharp(Buffer.from(out.data), { raw: { width: out.width, height: out.height, channels: 3 } }).jpeg({ quality: 85 }).toBuffer();
  return { jpeg, hex: out.hex, flags: out.flags };
}
