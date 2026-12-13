import { and, asc, count, desc, eq, inArray, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { COLOR_FAMILIES, COLOR_FAMILY_OF, EXTRA_COLORS, SECTIONS } from "@/db/reference-data";
import { facetsOf } from "@/lib/catalog-facets";
import type { Catalog, CatalogFabric, CatalogSection } from "@/lib/catalog-types";
import { summarize, type FiberShare } from "@/lib/composition";
import { searchWords } from "@/lib/search-words";

/*
 * The whole active catalog in one payload, for the brand screens. Searching, filter counts and the
 * fabric finder then run in the browser, as in the prototype. Fine for a catalog of a few thousand
 * fabrics; past that, filtering and counts should move to the server (see services/catalog.ts).
 */

const {
  fabrics, suppliers, colors, garments, requests, requestItems, sections, sectionTypes, fabricMedia,
  fabricTypes, fabricFibers, fabricVariants, fabricEndUses, fabricPerformance, fabricOffers, offerPriceTiers, sampleOptions,
  fibers, constructions, structures, finishStates, patternTypes, performanceProperties, countries, synonyms, colorFamilies,
} = schema;

const FALLBACK_FAMILY_OF: Record<string, string> = {
  ...COLOR_FAMILY_OF,
  ...Object.fromEntries(EXTRA_COLORS.map(([key, , , , family]) => [key, family])),
};

/** The v2 classification fields every catalog fabric carries, from its fibres and stated values. */
export function classification(shares: FiberShare[], stated: { stretch: CatalogFabric["stretch"] | null }) {
  const composition = summarize(shares);
  return {
    fibers: shares,
    composition,
    // Not stated by the supplier: stretchy when it has elastane.
    stretch: stated.stretch ?? (composition.elastanePct > 0 ? ("two_way" as const) : ("none" as const)),
    stretchStated: stated.stretch !== null,
  };
}

export async function getCatalogSnapshot(): Promise<Catalog> {
  const [fabricRows, offerRows, tierRows, variantRows, fiberRows, endUseRows, perfRows, sampleRows, secs, secTypes, sups, cols, gars, popular, ref, mediaRows, trimRows] = await Promise.all([
    db
      .select({ f: fabrics, sup: suppliers.slug, construction: fabricTypes.constructionKey, typeStructure: fabricTypes.structureKey })
      .from(fabrics)
      .innerJoin(suppliers, eq(suppliers.id, fabrics.supplierId))
      .leftJoin(fabricTypes, eq(fabricTypes.key, fabrics.fabricTypeKey))
      .where(and(eq(fabrics.isActive, true), eq(suppliers.isActive, true)))
      .orderBy(asc(fabrics.id)),
    // Each fabric's "ready" offer: what retail brands buy today.
    db.select().from(fabricOffers).where(and(eq(fabricOffers.kind, "ready"), eq(fabricOffers.isActive, true))).orderBy(asc(fabricOffers.id)),
    db.select().from(offerPriceTiers).orderBy(asc(offerPriceTiers.minQty)),
    db
      .select({ fabricId: fabricVariants.fabricId, id: fabricVariants.id, key: colors.key, code: fabricVariants.supplierColorCode, name: fabricVariants.supplierColorName, hex: fabricVariants.hex, repeatSupply: fabricVariants.repeatSupply })
      .from(fabricVariants)
      .innerJoin(colors, eq(colors.id, fabricVariants.colorId))
      .where(eq(fabricVariants.isActive, true))
      .orderBy(asc(fabricVariants.id)),
    db.select().from(fabricFibers),
    db.select().from(fabricEndUses),
    db.select().from(fabricPerformance),
    db.select({ fabricId: sampleOptions.fabricId }).from(sampleOptions),
    db.select().from(sections).orderBy(asc(sections.sort)),
    db.select().from(sectionTypes),
    db.select().from(suppliers).where(eq(suppliers.isActive, true)).orderBy(asc(suppliers.id)),
    db.select().from(colors).orderBy(asc(colors.id)),
    db.select().from(garments).orderBy(asc(garments.sort)),
    popularFabricIds(8),
    referenceLists(),
    db
      .select({ fabricId: fabricMedia.fabricId, url: fabricMedia.url, variantId: fabricMedia.variantId, colorKey: colors.key, kind: fabricMedia.kind, source: fabricMedia.source, code: fabricVariants.supplierColorCode })
      .from(fabricMedia)
      .leftJoin(fabricVariants, eq(fabricVariants.id, fabricMedia.variantId))
      .leftJoin(colors, eq(colors.id, fabricVariants.colorId))
      .orderBy(asc(fabricMedia.sort), asc(fabricMedia.id)),
    db.select({ fabricId: schema.fabricTrims.fabricId, trimId: schema.fabricTrims.trimId }).from(schema.fabricTrims).orderBy(asc(schema.fabricTrims.trimId)),
  ]);
  const listed = new Set(fabricRows.map((r) => r.f.id));
  const trimsOf = new Map<number, number[]>();
  // Only trims brands can see: active, from an active supplier.
  for (const t of trimRows) if (listed.has(t.trimId)) trimsOf.set(t.fabricId, [...(trimsOf.get(t.fabricId) ?? []), t.trimId]);
  // A trim sold in its fabric's colour (no colours of its own, like Alwan's rib and derby) is shown beside
  // that fabric, not browsed on its own. Rib sold in its own colours stays a fabric to browse.
  const coloured = new Set(variantRows.map((v) => v.fabricId));
  const trimIds = new Set(trimRows.filter((t) => listed.has(t.fabricId) && !coloured.has(t.trimId)).map((t) => t.trimId));

  const now = Date.now();
  const group = <T extends { fabricId: number }>(rows: T[]) => {
    const m = new Map<number, T[]>();
    for (const r of rows) m.set(r.fabricId, [...(m.get(r.fabricId) ?? []), r]);
    return m;
  };
  const offerOf = new Map<number, (typeof offerRows)[number]>();
  for (const o of offerRows) if (!offerOf.has(o.fabricId)) offerOf.set(o.fabricId, o);
  const tiersOf = new Map<number, typeof tierRows>();
  for (const t of tierRows) tiersOf.set(t.offerId, [...(tiersOf.get(t.offerId) ?? []), t]);
  const variantsOf = group(variantRows);
  const fibersOf = group(fiberRows);
  const endUsesOf = group(endUseRows);
  const perfOf = group(perfRows);
  const samplesOf = new Set(sampleRows.map((r) => r.fabricId));
  const mediaOf = group(mediaRows);
  const sectionList = catalogSections(secs, secTypes);
  const sectionOf = (type: string | null) => sectionList.find((x) => type && x.types.includes(type)) ?? null;

  const list: CatalogFabric[] = fabricRows.flatMap(({ f, sup, construction, typeStructure }) => {
    const offer = offerOf.get(f.id);
    if (!offer) return []; // not for sale
    const shares = (fibersOf.get(f.id) ?? []).map((x) => ({ fiber: x.fiberKey, pct: x.pct, recycled: x.recycled })).sort((a, b) => b.pct - a.pct);
    const rollUnit = offer.rollSizeUnit ?? (offer.unit === "kg" ? "kg" : "m");
    const section = sectionOf(f.fabricTypeKey);
    const fabric: Omit<CatalogFabric, "facets"> = {
      id: f.id,
      ref: f.supplierRef,
      nameEn: f.nameEn,
      nameAr: f.nameAr,
      section: section?.id ?? null,
      sup,
      supplierId: f.supplierId,
      av: offer.repeatSupply,
      unit: offer.unit,
      gsm: f.gsm ?? 0,
      w: f.widthCm ?? 0,
      // The supplier's own wording when there is one; it can carry details like "combed".
      // A trim may be listed before its supplier states the composition.
      compEn: f.compositionEn || "The supplier confirms the composition",
      compAr: f.compositionAr || "الخامة هيأكدها المورد",
      p: (tiersOf.get(offer.id) ?? []).map(({ minQty, price }) => ({ minQty, price })),
      moq: offer.moq,
      roll: offer.rollSize ?? (rollUnit === "kg" ? 25 : 50),
      rollUnit,
      shr: f.shrinkagePct ?? 0,
      sanf: f.sanforized,
      col: [...new Set((variantsOf.get(f.id) ?? []).map((v) => v.key))],
      colCodes: Object.fromEntries([...new Set((variantsOf.get(f.id) ?? []).map((v) => v.key))].map((k) => [k, (variantsOf.get(f.id) ?? []).filter((v) => v.key === k && v.code).map((v) => v.code).join(", ")]).filter(([, c]) => c)),
      variants: (variantsOf.get(f.id) ?? []).map((v) => ({ id: v.id, key: v.key, code: v.code, name: v.name, hex: v.hex, limited: v.repeatSupply === "limited" })),
      variantPhotos: (mediaOf.get(f.id) ?? []).filter((m) => m.variantId && m.kind !== "chip").reduce<Record<number, string[]>>((acc, m) => {
        acc[m.variantId!] = [...(acc[m.variantId!] ?? []), m.url];
        return acc;
      }, {}),
      sample: samplesOf.has(f.id),
      prod: (endUsesOf.get(f.id) ?? []).map((e) => e.garmentKey),
      sw: f.swatch ?? section?.swatch ?? "",
      // Colour chips are small samples, not photos: they stay out of the gallery.
      photos: (mediaOf.get(f.id) ?? []).filter((m) => !m.colorKey && m.kind !== "chip").map((m) => m.url),
      colorPhotos: (mediaOf.get(f.id) ?? []).filter((m) => m.kind !== "chip").reduce<Record<string, string[]>>((acc, m) => {
        if (m.colorKey) acc[m.colorKey] = [...(acc[m.colorKey] ?? []), m.url];
        return acc;
      }, {}),
      previews: (mediaOf.get(f.id) ?? []).filter((m) => m.source === "generated").map((m) => m.url),
      // Each supplier colour's chip cut from the catalog: shown for a colour that has no photo of its own.
      chips: Object.fromEntries((mediaOf.get(f.id) ?? []).filter((m) => m.kind === "chip" && m.variantId).map((m) => [m.variantId!, m.url])),
      modelPhotos: (mediaOf.get(f.id) ?? []).filter((m) => !m.colorKey && m.kind === "model").map((m) => m.url),
      media: (mediaOf.get(f.id) ?? []).map((m) => ({ url: m.url, kind: m.kind, variantId: m.variantId, colorKey: m.colorKey, generated: m.source === "generated", supplierCode: m.code })),
      stock: offer.stockQty,
      availability: offer.availability,
      upd: Math.max(1, Math.round((now - f.catalogUpdatedAt.getTime()) / 86_400_000)),
      attrs: f.attributes,
      fabricType: f.fabricTypeKey,
      construction,
      // Stated on the fabric only when it differs from its type.
      structure: f.structureKey ?? typeStructure,
      ...classification(shares, { stretch: f.stretch }),
      finish: f.finishStateKey,
      patternType: f.patternTypeKey,
      patternMethod: f.patternMethodKey,
      widthForm: f.widthForm,
      opacity: f.opacity,
      drape: f.drape,
      origin: f.originCountry,
      performance: (perfOf.get(f.id) ?? []).map((p) => p.propertyKey),
      offerId: offer.id,
      leadDays: [offer.leadDaysMin, offer.leadDaysMax] as [number | null, number | null],
      trims: trimsOf.get(f.id) ?? [],
    };
    return [{ ...fabric, facets: facetsOf(fabric) }];
  });

  const browsed = list.filter((f) => !trimIds.has(f.id));
  return {
    fabrics: browsed,
    trimFabrics: list.filter((f) => trimIds.has(f.id)),
    // A section whose fabrics are all trims has nothing to browse.
    sections: sectionList.filter((s) => browsed.some((f) => f.section === s.id)),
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
    colors: cols.map(({ id, key, nameEn, nameAr, swatch, familyKey }) => ({ id, key, nameEn, nameAr, swatch, familyKey: familyKey ?? FALLBACK_FAMILY_OF[key] ?? null })),
    garments: gars.map(({ key, nameEn, nameAr }) => ({ key, nameEn, nameAr })),
    synonyms: searchWords(),
    popular: popular.filter((id) => list.some((f) => f.id === id)),
    ...ref,
  };
}

/** Sections as the screens use them: names and fabric types from the database, filters from reference-data. */
export function catalogSections(
  secs: { key: string; nameEn: string; nameAr: string; aliasesAr: string; image: string | null; swatch: string | null; weightBands: CatalogSection["weightBands"] }[],
  secTypes: { sectionKey: string; fabricTypeKey: string }[],
): CatalogSection[] {
  return secs.map((x) => ({
    id: x.key,
    nameEn: x.nameEn,
    nameAr: x.nameAr,
    aliasesAr: x.aliasesAr,
    image: x.image,
    swatch: x.swatch,
    types: secTypes.filter((t) => t.sectionKey === x.key).map((t) => t.fabricTypeKey),
    weightBands: x.weightBands,
    filters: (SECTIONS.find((d) => d.key === x.key)?.filters ?? []).map((f) => ({ ...f, noteEn: f.noteEn ?? null, noteAr: f.noteAr ?? null })),
  }));
}

/** The catalog v2 reference lists, in the shape the screens use. */
export async function referenceLists() {
  const [fib, cons, strs, types, fin, pat, perf, ctry, syn, fams] = await Promise.all([
    db.select().from(fibers).orderBy(asc(fibers.sort)),
    db.select().from(constructions).orderBy(asc(constructions.sort)),
    db.select().from(structures).orderBy(asc(structures.sort)),
    db.select().from(fabricTypes).orderBy(asc(fabricTypes.sort)),
    db.select().from(finishStates).orderBy(asc(finishStates.sort)),
    db.select().from(patternTypes).orderBy(asc(patternTypes.sort)),
    db.select().from(performanceProperties).orderBy(asc(performanceProperties.sort)),
    db.select().from(countries).orderBy(asc(countries.sort)),
    db.select().from(synonyms).where(eq(synonyms.entity, "fabric_type")),
    db.select().from(colorFamilies).orderBy(asc(colorFamilies.sort)),
  ]);
  const ref = (r: { key: string; nameEn: string; nameAr: string }) => ({ key: r.key, nameEn: r.nameEn, nameAr: r.nameAr });
  const colorFamilyList = fams.length
    ? fams.map((f) => ({ ...ref(f), swatch: f.swatch ?? "#8a8f99" }))
    : COLOR_FAMILIES.map(([key, nameEn, nameAr, swatch]) => ({ key, nameEn, nameAr, swatch }));
  return {
    colorFamilies: colorFamilyList,
    fibers: fib.map((f) => ({ ...ref(f), class: f.class })),
    constructions: cons.map(ref),
    structures: strs.map((s) => ({ ...ref(s), construction: s.constructionKey })),
    fabricTypes: types.map((t) => ({ ...ref(t), construction: t.constructionKey, structure: t.structureKey })),
    finishStates: fin.map(ref),
    patternTypes: pat.map(ref),
    performanceProperties: perf.map(ref),
    countries: ctry.map((c) => ({ key: c.code, nameEn: c.nameEn, nameAr: c.nameAr })),
    typeSynonyms: types.map((t) => ({ key: t.key, terms: syn.filter((s) => s.entityKey === t.key).map((s) => s.term) })),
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
