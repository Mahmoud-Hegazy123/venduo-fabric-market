import { and, asc, count, desc, eq, inArray, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import catalogSeed from "@/db/seed/catalog.json";
import type { Catalog, CatalogFabric } from "@/lib/catalog-types";

/*
 * The whole active catalog in one payload, for the brand screens. Searching, filter counts and the
 * fabric finder then run in the browser, as in the prototype. Fine for a catalog of a few thousand
 * fabrics; past that, filtering and counts should move to the server (see services/catalog.ts).
 */

const { fabrics, suppliers, fabricPrices, fabricColors, colors, categories, categoryFilters, garments, compositions, feels, requests, requestItems } = schema;

export async function getCatalogSnapshot(): Promise<Catalog> {
  const [fabricRows, priceRows, colorLinks, cats, filters, sups, cols, gars, comps, feelRows, popular] = await Promise.all([
    db
      .select({ f: fabrics, sup: suppliers.slug })
      .from(fabrics)
      .innerJoin(suppliers, eq(suppliers.id, fabrics.supplierId))
      .where(and(eq(fabrics.isActive, true), eq(suppliers.isActive, true)))
      .orderBy(asc(fabrics.id)),
    db.select().from(fabricPrices).orderBy(asc(fabricPrices.minQty)),
    db.select({ fabricId: fabricColors.fabricId, key: colors.key }).from(fabricColors).innerJoin(colors, eq(colors.id, fabricColors.colorId)).orderBy(asc(colors.id)),
    db.select().from(categories).orderBy(asc(categories.sort)),
    db.select().from(categoryFilters).orderBy(asc(categoryFilters.sort)),
    db.select().from(suppliers).where(eq(suppliers.isActive, true)).orderBy(asc(suppliers.id)),
    db.select().from(colors).orderBy(asc(colors.id)),
    db.select().from(garments).orderBy(asc(garments.sort)),
    db.select().from(compositions),
    db.select().from(feels).orderBy(asc(feels.sort)),
    popularFabricIds(8),
  ]);

  const now = Date.now();
  const list: CatalogFabric[] = fabricRows.map(({ f, sup }) => ({
    id: f.id,
    ref: f.supplierRef,
    nameEn: f.nameEn,
    nameAr: f.nameAr,
    cat: f.categoryId,
    sup,
    supplierId: f.supplierId,
    av: f.repeatSupply,
    unit: f.unit,
    gsm: f.gsm ?? 0,
    w: f.widthCm ?? 0,
    comp: f.compositionKey,
    compEn: f.compositionEn,
    compAr: f.compositionAr,
    p: priceRows.filter((p) => p.fabricId === f.id).map(({ minQty, price }) => ({ minQty, price })),
    moq: f.moq,
    roll: f.rollSize ?? (f.unit === "kg" ? 25 : 50),
    shr: f.shrinkagePct ?? 0,
    sanf: f.sanforized,
    col: colorLinks.filter((c) => c.fabricId === f.id).map((c) => c.key),
    sample: f.sampleAvailable,
    prod: f.garments,
    feel: f.feels,
    sw: f.swatch ?? cats.find((c) => c.id === f.categoryId)?.swatch ?? "",
    upd: Math.max(1, Math.round((now - f.catalogUpdatedAt.getTime()) / 86_400_000)),
    attrs: f.attributes,
  }));

  return {
    fabrics: list,
    categories: cats.map((c) => ({
      id: c.id,
      nameEn: c.nameEn,
      nameAr: c.nameAr,
      aliasesAr: c.aliasesAr,
      image: c.image,
      swatch: c.swatch,
      weightBands: c.weightBands,
      filters: filters
        .filter((f) => f.categoryId === c.id)
        .map(({ key, type, labelEn, labelAr, options, noteEn, noteAr, sort }) => ({ key, type, labelEn, labelAr, options, noteEn, noteAr, sort })),
    })),
    suppliers: sups.map((s) => ({
      id: s.id,
      slug: s.slug,
      nameEn: s.nameEn,
      nameAr: s.nameAr,
      type: s.type,
      areaEn: s.areaEn,
      areaAr: s.areaAr,
      reply: s.replyHours,
      verified: s.verified,
      logo: s.logo,
    })),
    colors: cols.map(({ id, key, nameEn, nameAr, swatch }) => ({ id, key, nameEn, nameAr, swatch })),
    garments: gars.map(({ key, nameEn, nameAr }) => ({ key, nameEn, nameAr })),
    compositions: comps,
    feels: feelRows.map(({ key, nameEn, nameAr }) => ({ key, nameEn, nameAr })),
    synonyms: catalogSeed.synonyms.map((s) => ({ words: s.words, type: s.type, value: String(s.value) })),
    popular: popular.filter((id) => list.some((f) => f.id === id)),
  };
}

/** Fabrics with the most purchase requests (any brand), excluding cancelled ones. */
export async function popularFabricIds(limit: number) {
  const rows = await db
    .select({ fabricId: requestItems.fabricId, n: count() })
    .from(requestItems)
    .innerJoin(requests, eq(requests.id, requestItems.requestId))
    .where(and(inArray(requests.type, ["buy", "reorder"]), ne(requests.status, "cancelled")))
    .groupBy(requestItems.fabricId)
    .orderBy(desc(count()))
    .limit(limit);
  return rows.map((r) => r.fabricId);
}
