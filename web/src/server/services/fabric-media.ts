import { asc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db, schema } from "@/db";
import type { CurrentUser } from "../current-user";
import { NotFoundError, ValidationError } from "../errors";
import { saveFile } from "../storage";
import { getSupplier } from "./catalog";
import { assertCanManage } from "./supplier-catalog";

const { fabrics, fabricMedia } = schema;

export type MediaKind = "swatch" | "model" | "detail";

/** A fabric's photos, in display order. */
export function listFabricMedia(fabricId: number) {
  return db.select().from(fabricMedia).where(eq(fabricMedia.fabricId, fabricId)).orderBy(asc(fabricMedia.sort), asc(fabricMedia.id));
}

/** Adds photos (JPEG/PNG/WebP, base64) after the existing ones. */
export async function addFabricMedia(user: CurrentUser, fabricId: number, images: { data: string; mime: string; kind: MediaKind }[]) {
  const [fabric] = await db.select({ id: fabrics.id, supplierId: fabrics.supplierId }).from(fabrics).where(eq(fabrics.id, fabricId));
  if (!fabric) throw new NotFoundError("Fabric");
  assertCanManage(user, await getSupplier(fabric.supplierId));
  const existing = await listFabricMedia(fabricId);
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as Record<string, string>;
  const rows = [];
  for (const [i, img] of images.entries()) {
    if (!ext[img.mime]) throw new ValidationError("Photos must be JPEG, PNG or WebP");
    const data = Buffer.from(img.data, "base64");
    if (data.length > 3 * 1024 * 1024) throw new ValidationError("Each photo must be under 3 MB");
    const url = await saveFile(`fabrics/${fabricId}/${randomUUID()}.${ext[img.mime]}`, data, img.mime);
    rows.push({ fabricId, url, kind: img.kind, sort: existing.length + i });
  }
  if (rows.length) await db.insert(fabricMedia).values(rows);
  return listFabricMedia(fabricId);
}

/** Removes one photo from the fabric (the file stays in storage). */
export async function removeFabricMedia(user: CurrentUser, fabricId: number, mediaId: number) {
  const [fabric] = await db.select({ supplierId: fabrics.supplierId }).from(fabrics).where(eq(fabrics.id, fabricId));
  if (!fabric) throw new NotFoundError("Fabric");
  assertCanManage(user, await getSupplier(fabric.supplierId));
  await db.delete(fabricMedia).where(eq(fabricMedia.id, mediaId));
  return listFabricMedia(fabricId);
}
