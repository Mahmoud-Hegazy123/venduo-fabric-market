import * as REF from "@/db/reference-data";
import seed from "@/db/seed/catalog.json";
import { prototypeFabricInput } from "@/db/seed/prototype";
import { facetsOf } from "@/lib/catalog-facets";
import type { Catalog, CatalogFabric } from "@/lib/catalog-types";
import { searchWords } from "@/lib/search-words";
import { catalogSections, classification } from "./catalog-snapshot";

/*
 * A fixed catalog for test API keys, built from the demo seed file the same way the seed stores it.
 * It never changes with the live database, so integrations can rely on the same answers while they
 * are being built.
 */

let cached: Catalog | null = null;

export function getTestCatalog(): Catalog {
  if (cached) return cached;
  const supplierIds = new Map(seed.suppliers.map((s, i) => [s.slug, i + 1]));
  const constructionOf = new Map(REF.FABRIC_TYPES.map(([key, , , construction]) => [key, construction]));
  const sections = catalogSections(
    REF.SECTIONS.map((x) => ({ key: x.key, nameEn: x.en, nameAr: x.ar, aliasesAr: x.aliasesAr, image: x.image, swatch: x.swatch, weightBands: x.weightBands })),
    REF.SECTIONS.flatMap((x) => x.types.map((fabricTypeKey) => ({ sectionKey: x.key, fabricTypeKey }))),
  );
  const fabrics: CatalogFabric[] = seed.fabrics.map((f) => {
    const input = prototypeFabricInput(f);
    const unit = input.offer.unit;
    const fabric: Omit<CatalogFabric, "facets"> = {
      id: f.legacyId,
      ref: input.supplierRef,
      nameEn: input.nameEn,
      nameAr: input.nameAr,
      section: REF.SECTION_OF_TYPE[input.fabricTypeKey] ?? null,
      sup: f.supplier,
      supplierId: supplierIds.get(f.supplier)!,
      av: input.offer.repeatSupply,
      unit,
      gsm: input.gsm ?? 0,
      w: input.widthCm ?? 0,
      compEn: input.compositionEn,
      compAr: input.compositionAr,
      p: input.offer.prices,
      moq: input.offer.moq,
      roll: input.offer.rollSize ?? 0,
      rollUnit: input.offer.rollSizeUnit ?? (unit === "kg" ? "kg" : "m"),
      shr: input.shrinkagePct ?? 0,
      sanf: input.sanforized,
      col: input.colorKeys,
      sample: input.samples.length > 0,
      prod: input.endUses,
      sw: input.swatch ?? "",
      photos: [],
      colorPhotos: {}, previews: [], modelPhotos: [], media: [], colCodes: {}, variants: [], variantPhotos: {}, stock: null, availability: null,
      upd: f.daysSinceUpdate,
      attrs: input.attributes,
      fabricType: input.fabricTypeKey,
      construction: constructionOf.get(input.fabricTypeKey) ?? null,
      structure: input.structureKey ?? REF.TYPE_STRUCTURE[input.fabricTypeKey] ?? null,
      ...classification(input.fibers.map((x) => ({ ...x, recycled: x.recycled ?? false })), { stretch: input.stretch ?? null }),
      finish: input.finishStateKey ?? null,
      patternType: input.patternTypeKey ?? null,
      patternMethod: input.patternMethodKey ?? null,
      widthForm: input.widthForm ?? null,
      opacity: input.opacity ?? null,
      drape: input.drape ?? null,
      origin: null,
      performance: input.performance,
      offerId: null,
      leadDays: [null, null],
      trims: [],
      chips: {},
    };
    return { ...fabric, facets: facetsOf(fabric) };
  });
  cached = {
    fabrics,
    trimFabrics: [],
    sections,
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
    colors: seed.colors.map((c, i) => ({ id: i + 1, ...c, familyKey: REF.COLOR_FAMILY_OF[c.key] ?? null })),
    colorFamilies: REF.COLOR_FAMILIES.map(([key, nameEn, nameAr, swatch]) => ({ key, nameEn, nameAr, swatch })),
    garments: seed.garments.map(({ key, nameEn, nameAr }) => ({ key, nameEn, nameAr })),
    synonyms: searchWords(),
    popular: seed.popular.map((p) => p.id),
    fibers: REF.FIBERS.map(([key, nameEn, nameAr, cls]) => ({ key, nameEn, nameAr, class: cls })),
    constructions: REF.CONSTRUCTIONS.map(([key, nameEn, nameAr]) => ({ key, nameEn, nameAr })),
    structures: REF.STRUCTURES.map(([key, nameEn, nameAr, construction]) => ({ key, nameEn, nameAr, construction })),
    fabricTypes: REF.FABRIC_TYPES.map(([key, nameEn, nameAr, construction]) => ({ key, nameEn, nameAr, construction, structure: REF.TYPE_STRUCTURE[key] ?? null })),
    finishStates: REF.FINISH_STATES.map(([key, nameEn, nameAr]) => ({ key, nameEn, nameAr })),
    patternTypes: REF.PATTERN_TYPES.map(([key, nameEn, nameAr]) => ({ key, nameEn, nameAr })),
    performanceProperties: REF.PERFORMANCE.map(([key, nameEn, nameAr]) => ({ key, nameEn, nameAr })),
    countries: REF.COUNTRIES.map(([key, nameEn, nameAr]) => ({ key, nameEn, nameAr })),
    typeSynonyms: REF.FABRIC_TYPES.map(([key, , , , terms]) => ({ key, terms })),
  };
  return cached;
}
