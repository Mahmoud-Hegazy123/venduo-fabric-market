import seed from "@/db/seed/catalog.json";
import type { Catalog, CatalogFabric } from "@/lib/catalog-types";

/*
 * A fixed catalog for test API keys, built from the demo seed file. It never changes with the live
 * database, so integrations can rely on the same answers while they are being built.
 */

let cached: Catalog | null = null;

export function getTestCatalog(): Catalog {
  if (cached) return cached;
  const supplierIds = new Map(seed.suppliers.map((s, i) => [s.slug, i + 1]));
  const fabrics: CatalogFabric[] = seed.fabrics.map((f) => ({
    id: f.legacyId,
    ref: f.supplierRef,
    nameEn: f.nameEn,
    nameAr: f.nameAr,
    cat: f.category,
    sup: f.supplier,
    supplierId: supplierIds.get(f.supplier)!,
    av: f.repeatSupply as CatalogFabric["av"],
    unit: f.unit as CatalogFabric["unit"],
    gsm: f.gsm,
    w: f.widthCm,
    comp: f.compositionKey,
    compEn: f.compositionEn,
    compAr: f.compositionAr,
    p: f.prices,
    moq: f.moq,
    roll: f.rollSize,
    shr: f.shrinkagePct ?? 0,
    sanf: f.sanforized,
    col: f.colors,
    sample: f.sampleAvailable,
    prod: f.garments,
    feel: f.feels,
    sw: f.swatch,
    upd: f.daysSinceUpdate,
    attrs: f.attributes as Record<string, unknown>,
  }));
  cached = {
    fabrics,
    categories: seed.categories.map((c) => ({
      id: c.id,
      nameEn: c.nameEn,
      nameAr: c.nameAr,
      aliasesAr: c.aliasesAr,
      image: c.image,
      swatch: c.swatch,
      weightBands: c.weightBands as Catalog["categories"][number]["weightBands"],
      filters: c.filters.map((f) => ({ noteEn: null, noteAr: null, ...f })) as Catalog["categories"][number]["filters"],
    })),
    suppliers: seed.suppliers.map((s) => ({
      id: supplierIds.get(s.slug)!,
      slug: s.slug,
      nameEn: s.nameEn,
      nameAr: s.nameAr,
      type: s.type as "mill" | "trader",
      areaEn: s.areaEn,
      areaAr: s.areaAr,
      reply: s.replyHours,
      verified: true,
      logo: s.logo,
    })),
    colors: seed.colors.map((c, i) => ({ id: i + 1, ...c })),
    garments: seed.garments.map(({ key, nameEn, nameAr }) => ({ key, nameEn, nameAr })),
    compositions: seed.compositions,
    feels: seed.feels.map(({ key, nameEn, nameAr }) => ({ key, nameEn, nameAr })),
    synonyms: seed.synonyms.map((s) => ({ words: s.words, type: s.type, value: String(s.value) })),
    popular: seed.popular.map((p) => p.id),
  };
  return cached;
}
