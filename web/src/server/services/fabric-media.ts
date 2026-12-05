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
    .select({ id: fabricMedia.id, url: fabricMedia.url, kind: fabricMedia.kind, sort: fabricMedia.sort, colorKey: colors.key, source: fabricMedia.source, meta: fabricMedia.meta })
    .from(fabricMedia)
    .leftJoin(fabricVariants, eq(fabricVariants.id, fabricMedia.variantId))
    .leftJoin(colors, eq(colors.id, fabricVariants.colorId))
    .where(eq(fabricMedia.fabricId, fabricId))
    .orderBy(asc(fabricMedia.sort), asc(fabricMedia.id));
}

/** The fabric's variant for a colour key, or null for "all colours". Throws when the fabric isn't offered in that colour. */
async function variantFor(fabricId: number, colorKey: string | null | undefined) {
  if (!colorKey) return null;
  const [row] = await db
    .select({ id: fabricVariants.id })
    .from(fabricVariants)
    .innerJoin(colors, eq(colors.id, fabricVariants.colorId))
    .where(and(eq(fabricVariants.fabricId, fabricId), eq(colors.key, colorKey)));
  if (!row) throw new ValidationError(`This fabric isn't offered in "${colorKey}"`);
  return row.id;
}

async function assertFabric(user: CurrentUser, fabricId: number) {
  const [fabric] = await db.select({ supplierId: fabrics.supplierId }).from(fabrics).where(eq(fabrics.id, fabricId));
  if (!fabric) throw new NotFoundError("Fabric");
  assertCanManage(user, await getSupplier(fabric.supplierId));
}

/** Sets which colour a photo shows (null = all colours). */
export async function setMediaColor(user: CurrentUser, fabricId: number, mediaId: number, colorKey: string | null) {
  await assertFabric(user, fabricId);
  const variantId = await variantFor(fabricId, colorKey);
  await db.update(fabricMedia).set({ variantId }).where(and(eq(fabricMedia.id, mediaId), eq(fabricMedia.fabricId, fabricId)));
  return listFabricMedia(fabricId);
}

/** Adds photos (JPEG/PNG/WebP, base64) after the existing ones. */
export async function addFabricMedia(user: CurrentUser, fabricId: number, images: { data: string; mime: string; kind: MediaKind; colorKey?: string | null; source?: MediaSource; meta?: Record<string, unknown> }[]) {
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
    rows.push({ fabricId, url, kind: img.kind, sort: existing.length + i, variantId: await variantFor(fabricId, img.colorKey), source, meta: img.meta ?? {} });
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
