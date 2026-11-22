import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { NotFoundError, ValidationError } from "../errors";
import { fabricCards } from "./catalog";

/* A brand's saved fabrics, optionally grouped into collections (e.g. "Winter 27"). */

const { collections, savedFabrics, requests, requestItems } = schema;

export function listCollections(brandId: string) {
  return db.select().from(collections).where(eq(collections.brandExternalId, brandId)).orderBy(asc(collections.createdAt));
}

export async function createCollection(brandId: string, name: string) {
  const clean = name.trim();
  if (!clean) throw new ValidationError("Collection name is required");
  const [row] = await db
    .insert(collections)
    .values({ brandExternalId: brandId, name: clean })
    .onConflictDoUpdate({ target: [collections.brandExternalId, collections.name], set: { name: clean } })
    .returning();
  return row;
}

async function ownCollection(brandId: string, id: number) {
  const [row] = await db.select().from(collections).where(and(eq(collections.id, id), eq(collections.brandExternalId, brandId)));
  if (!row) throw new NotFoundError("Collection");
  return row;
}

export async function renameCollection(brandId: string, id: number, name: string) {
  await ownCollection(brandId, id);
  const [row] = await db.update(collections).set({ name: name.trim() }).where(eq(collections.id, id)).returning();
  return row;
}

/** Deletes the collection; its fabrics stay saved without a collection. */
export async function deleteCollection(brandId: string, id: number) {
  await ownCollection(brandId, id);
  await db.delete(collections).where(eq(collections.id, id));
}

/** Saves a fabric, or moves it to another collection if already saved. */
export async function saveFabric(brandId: string, fabricId: number, collectionId: number | null) {
  if (collectionId !== null) await ownCollection(brandId, collectionId);
  const [row] = await db
    .insert(savedFabrics)
    .values({ brandExternalId: brandId, fabricId, collectionId })
    .onConflictDoUpdate({ target: [savedFabrics.brandExternalId, savedFabrics.fabricId], set: { collectionId } })
    .returning();
  return row;
}

export async function unsaveFabric(brandId: string, fabricId: number) {
  await db.delete(savedFabrics).where(and(eq(savedFabrics.brandExternalId, brandId), eq(savedFabrics.fabricId, fabricId)));
}

/** Map of saved fabric id → collection id (or null), for marking cards as saved. */
export async function savedMap(brandId: string) {
  const rows = await db
    .select({ fabricId: savedFabrics.fabricId, collectionId: savedFabrics.collectionId })
    .from(savedFabrics)
    .where(eq(savedFabrics.brandExternalId, brandId));
  return Object.fromEntries(rows.map((r) => [r.fabricId, r.collectionId])) as Record<number, number | null>;
}

/** Fabrics this brand has received through a purchase, with the latest purchase for each. */
export async function purchaseHistory(brandId: string) {
  const rows = await db
    .select({ fabricId: requestItems.fabricId, colorId: requestItems.colorId, requestId: requests.id, quantity: requests.quantity, date: requests.createdAt })
    .from(requests)
    .innerJoin(requestItems, eq(requestItems.requestId, requests.id))
    .where(and(eq(requests.brandExternalId, brandId), inArray(requests.type, ["buy", "reorder"]), eq(requests.status, "delivered")))
    .orderBy(desc(requests.createdAt));
  const latest = new Map<number, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(r.fabricId)) latest.set(r.fabricId, r);
  return latest;
}

export async function getLibrary(brandId: string) {
  const [cols, saved, bought] = await Promise.all([
    listCollections(brandId),
    db.select().from(savedFabrics).where(eq(savedFabrics.brandExternalId, brandId)).orderBy(desc(savedFabrics.createdAt)),
    purchaseHistory(brandId),
  ]);
  const ids = [...new Set([...saved.map((s) => s.fabricId), ...bought.keys()])];
  const cards = await fabricCards(ids);
  const items = cards.map((card) => {
    const s = saved.find((x) => x.fabricId === card.id);
    const b = bought.get(card.id);
    return {
      ...card,
      saved: !!s,
      collectionId: s?.collectionId ?? null,
      savedAt: s?.createdAt ?? null,
      lastPurchase: b ? { requestId: b.requestId, quantity: b.quantity, date: b.date, colorId: b.colorId } : null,
    };
  });
  return { collections: cols, items };
}

export type LibraryItem = Awaited<ReturnType<typeof getLibrary>>["items"][number];
