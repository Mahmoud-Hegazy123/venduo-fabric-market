import { and, asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db, schema } from "@/db";
import type { CurrentUser } from "../current-user";
import { NotFoundError, ValidationError } from "../errors";
import { saveFile } from "../storage";
import { getSupplier } from "./catalog";
import { assertCanManage } from "./supplier-catalog";

const { fabrics, fabricMedia, fabricVariants, colors } = schema;

/** swatch/model/detail: photos; chip: a supplier's colour chip; preview: a recoloured colour preview (not a photo). */
export type MediaKind = "swatch" | "model" | "detail" | "chip" | "preview";
export type MediaSource = "upload" | "catalog" | "generated";

/** A fabric's photos, in display order, with the colour each one shows (null = all colours). */
export function listFabricMedia(fabricId: number) {
  return db
    .select({ id: fabricMedia.id, url: fabricMedia.url, kind: fabricMedia.kind, sort: fabricMedia.sort, variantId: fabricMedia.variantId, colorKey: colors.key, code: fabricVariants.supplierColorCode, source: fabricMedia.source, meta: fabricMedia.meta })
    .from(fabricMedia)
    .leftJoin(fabricVariants, eq(fabricVariants.id, fabricMedia.variantId))
    .leftJoin(colors, eq(colors.id, fabricVariants.colorId))
    .where(eq(fabricMedia.fabricId, fabricId))
    .orderBy(asc(fabricMedia.sort), asc(fabricMedia.id));
}

/** The colours a fabric is offered in, one per supplier colour, with our colour's names. */
export function listFabricVariants(fabricId: number) {
  return db
    .select({ id: fabricVariants.id, colorKey: colors.key, nameEn: colors.nameEn, nameAr: colors.nameAr, code: fabricVariants.supplierColorCode, supplierName: fabricVariants.supplierColorName, hex: fabricVariants.hex, swatch: colors.swatch })
    .from(fabricVariants)
    .innerJoin(colors, eq(colors.id, fabricVariants.colorId))
    .where(and(eq(fabricVariants.fabricId, fabricId), eq(fabricVariants.isActive, true)))
    .orderBy(asc(fabricVariants.id));
}

/** Which colour a photo shows: a variant by id, or one of our colours with (optionally) the supplier's code. */
export type MediaColour = { variantId?: number | null; colorKey?: string | null; code?: string | null };

/** The fabric's variant for a colour, or null for "all colours". Throws when the fabric isn't offered in it. */
async function variantFor(fabricId: number, c: MediaColour) {
  if (c.variantId) {
    const [row] = await db.select({ id: fabricVariants.id }).from(fabricVariants).where(and(eq(fabricVariants.fabricId, fabricId), eq(fabricVariants.id, c.variantId)));
    if (!row) throw new ValidationError("This fabric isn't offered in that colour");
    return row.id;
  }
  if (!c.colorKey) return null;
  const rows = await db
    .select({ id: fabricVariants.id, code: fabricVariants.supplierColorCode })
    .from(fabricVariants)
    .innerJoin(colors, eq(colors.id, fabricVariants.colorId))
    .where(and(eq(fabricVariants.fabricId, fabricId), eq(colors.key, c.colorKey), eq(fabricVariants.isActive, true)))
    .orderBy(asc(fabricVariants.id));
  const row = (c.code ? rows.find((r) => r.code === c.code) : null) ?? rows[0];
  if (!row) throw new ValidationError(`This fabric isn't offered in "${c.colorKey}"`);
  return row.id;
}

async function assertFabric(user: CurrentUser, fabricId: number) {
  const [fabric] = await db.select({ supplierId: fabrics.supplierId }).from(fabrics).where(eq(fabrics.id, fabricId));
  if (!fabric) throw new NotFoundError("Fabric");
  assertCanManage(user, await getSupplier(fabric.supplierId));
}

/** Sets which colour a photo shows (null = all colours). */
export async function setMediaColor(user: CurrentUser, fabricId: number, mediaId: number, colour: MediaColour) {
  await assertFabric(user, fabricId);
  const variantId = await variantFor(fabricId, colour);
  await db.update(fabricMedia).set({ variantId }).where(and(eq(fabricMedia.id, mediaId), eq(fabricMedia.fabricId, fabricId)));
  return listFabricMedia(fabricId);
}

/** Adds photos (JPEG/PNG/WebP, base64) after the existing ones. */
export async function addFabricMedia(user: CurrentUser, fabricId: number, images: ({ data: string; mime: string; kind: MediaKind; source?: MediaSource; meta?: Record<string, unknown> } & MediaColour)[]) {
  await assertFabric(user, fabricId);
  const existing = await listFabricMedia(fabricId);
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as Record<string, string>;
  const rows = [];
  for (const [i, img] of images.entries()) {
    if (!ext[img.mime]) throw new ValidationError("Photos must be JPEG, PNG or WebP");
    const data = Buffer.from(img.data, "base64");
    if (data.length > 3 * 1024 * 1024) throw new ValidationError("Each photo must be under 3 MB");
    const url = await saveFile(`fabrics/${fabricId}/${randomUUID()}.${ext[img.mime]}`, data, img.mime);
    // A generated preview always says so, whatever the caller sent.
    const source = img.kind === "preview" ? "generated" : img.source === "generated" ? "upload" : (img.source ?? "upload");
    rows.push({ fabricId, url, kind: img.kind, sort: existing.length + i, variantId: await variantFor(fabricId, img), source, meta: img.meta ?? {} });
  }
  if (rows.length) await db.insert(fabricMedia).values(rows);
  return listFabricMedia(fabricId);
}

/** Removes one photo from the fabric (the file stays in storage). */
export async function removeFabricMedia(user: CurrentUser, fabricId: number, mediaId: number) {
  await assertFabric(user, fabricId);
  await db.delete(fabricMedia).where(and(eq(fabricMedia.id, mediaId), eq(fabricMedia.fabricId, fabricId)));
  return listFabricMedia(fabricId);
}
