import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import * as REF from "@/db/reference-data";
import { parseFibers } from "@/lib/composition";

/*
 * Catalog v2 transition. The v1 columns (category, composition text, prices on the fabric) are
 * still what the screens edit, so the v2 tables are rebuilt from them: once on deploy for every
 * fabric, and again whenever a fabric is saved. When the catalog form writes v2 directly
 * (implementation step 4), the per-fabric rebuild and the deploy run are removed.
 */

const S = schema;
type Exec = Tx | typeof db;

/* ---------- reference lists ---------- */

/** `set` for an upsert: take these columns from the row being inserted. */
const fromInsert = (...cols: string[]) =>
  Object.fromEntries(cols.map((c) => [c, sql.raw(`excluded.${c.replace(/[A-Z]/g, (m) => "_" + m.toLowerCase())}`)]));

export async function syncReferenceData(tx: Exec) {
  const sorted = <T,>(list: T[]) => list.map((row, sort) => ({ row, sort }));
  const names = fromInsert("nameEn", "nameAr", "sort");

  await tx.insert(S.fibers)
    .values(sorted(REF.FIBERS).map(({ row: [key, nameEn, nameAr, cls], sort }) => ({ key, nameEn, nameAr, sort, class: cls })))
    .onConflictDoUpdate({ target: S.fibers.key, set: { ...names, ...fromInsert("class") } });
  await tx.insert(S.constructions)
    .values(sorted(REF.CONSTRUCTIONS).map(({ row: [key, nameEn, nameAr, defaultUnit], sort }) => ({ key, nameEn, nameAr, sort, defaultUnit })))
    .onConflictDoUpdate({ target: S.constructions.key, set: { ...names, ...fromInsert("defaultUnit") } });
  await tx.insert(S.structures)
    .values(sorted(REF.STRUCTURES).map(({ row: [key, nameEn, nameAr, constructionKey], sort }) => ({ key, nameEn, nameAr, sort, constructionKey })))
    .onConflictDoUpdate({ target: S.structures.key, set: { ...names, ...fromInsert("constructionKey") } });
  await tx.insert(S.fabricTypes)
    .values(sorted(REF.FABRIC_TYPES).map(({ row: [key, nameEn, nameAr, constructionKey], sort }) => ({
      key, nameEn, nameAr, sort, constructionKey, structureKey: REF.TYPE_STRUCTURE[key] ?? null,
    })))
    .onConflictDoUpdate({ target: S.fabricTypes.key, set: { ...names, ...fromInsert("constructionKey", "structureKey") } });
  const simpleLists = [
    [S.finishStates, REF.FINISH_STATES],
    [S.patternTypes, REF.PATTERN_TYPES],
    [S.patternMethods, REF.PATTERN_METHODS],
    [S.performanceProperties, REF.PERFORMANCE],
    [S.certifications, REF.CERTIFICATIONS],
  ] as const;
  for (const [table, list] of simpleLists) {
    await tx.insert(table)
      .values(sorted([...list]).map(({ row: [key, nameEn, nameAr], sort }) => ({ key, nameEn, nameAr, sort })))
      .onConflictDoUpdate({ target: table.key, set: names });
  }
  await tx.insert(S.colorFamilies)
    .values(sorted(REF.COLOR_FAMILIES).map(({ row: [key, nameEn, nameAr, swatch], sort }) => ({ key, nameEn, nameAr, sort, swatch })))
    .onConflictDoUpdate({ target: S.colorFamilies.key, set: { ...names, ...fromInsert("swatch") } });
  await tx.insert(S.countries)
    .values(sorted(REF.COUNTRIES).map(({ row: [code, nameEn, nameAr], sort }) => ({ code, nameEn, nameAr, sort })))
    .onConflictDoUpdate({ target: S.countries.code, set: names });

  for (const [colorKey, family] of Object.entries(REF.COLOR_FAMILY_OF)) {
    await tx.update(S.colors).set({ familyKey: family }).where(eq(S.colors.key, colorKey));
  }

  const syn = [
    ...REF.FIBERS.flatMap(([key, , , , terms]) => terms.map((term) => ({ entity: "fiber" as const, entityKey: key, term }))),
    ...REF.FABRIC_TYPES.flatMap(([key, , , , terms]) => terms.map((term) => ({ entity: "fabric_type" as const, entityKey: key, term }))),
  ];
  await tx.insert(S.synonyms).values(syn).onConflictDoNothing();
}

/* ---------- one fabric: v1 columns → v2 tables ---------- */

type V1Fabric = typeof S.fabrics.$inferSelect;
type Attrs = Record<string, unknown>;

/** Fabric type from the v1 category and its details, e.g. viscose + poplin weave → poplin. */
export function fabricTypeFor(f: Pick<V1Fabric, "categoryId" | "nameEn">, a: Attrs): string | null {
  const pick = (v: unknown, map: Record<string, string>, fallback: string | null) => (typeof v === "string" && map[v]) || fallback;
  switch (f.categoryId) {
    case "cotton": return pick(a.weave, { poplin: "poplin", oxford: "oxford", twill: "twill", drill: "drill", canvas: "canvas" }, "poplin");
    case "linen": return "linen_weave";
    case "denim": return "denim";
    case "jersey": return pick(a.knit, { single: "single_jersey", interlock: "interlock", pique: "pique" }, "single_jersey");
    case "fleece": return pick(a.back, { brushed: "melton", terry: "french_terry" }, "melton");
    case "rib": return "rib";
    case "viscose": return pick(a.weave, { challis: "viscose_challis", crepe: "crepe", poplin: "poplin", twill: "twill" }, "viscose_challis");
    case "crepe": return pick(a.ftype, { crepe: "crepe", chiffon: "chiffon", georgette: "chiffon", satin: "satin", nida: "nida" }, "crepe");
    case "sport": return pick(a.sknit, { mesh: "mesh", scuba: "scuba", interlock: "interlock", birdeye: "performance_knit" }, "performance_knit");
    case "suiting": return pick(a.sweave, { gabardine: "gabardine" }, "suiting");
    default: return null;
  }
}

type V1Source = Pick<V1Fabric, "categoryId" | "nameEn" | "compositionEn" | "attributes">;

/**
 * The v2 description of a fabric worked out from its v1 fields. Pure, so the fixed test catalog
 * (seed file) is converted exactly like the database.
 */
export function deriveV2(f: V1Source, colorKeys: string[]) {
  const a = f.attributes as Attrs;
  const fibers = parseFibers(f.compositionEn);
  if (a.recyc === true) fibers.filter((s) => s.fiber === "polyester").forEach((s) => { s.recycled = true; });
  return { spec: specFor(f, colorKeys), fibers, performance: performanceFor(a) };
}

function specFor(f: V1Source, colorKeys: string[]) {
  const a = f.attributes as Attrs;
  const printed = a.pattern === "print" || a.printm === "digital" || a.printm === "rotary" || colorKeys.includes("print");
  const finish = a.pfd === true ? "rfd" : printed ? "printed" : /optic white/i.test(f.nameEn) ? "optic_white" : "dyed";
  const stretch =
    a.stretch === "rigid" ? "none"
    : a.stretch === "comfort" || a.stretch === "super" ? "two_way"
    : a.sstretch === "four" ? "four_way"
    : a.sstretch === "two" || a.elas === true ? "two_way"
    : null; // not stated: read as derived from elastane
  return {
    fabricTypeKey: fabricTypeFor(f, a),
    // Suitings state their weave; other v1 details don't change the type's usual structure.
    structureKey: ({ herringbone: "herringbone", plain: "plain" } as const)[a.sweave as "plain"] ?? null,
    widthForm: a.form === "open" || a.form === "tubular" ? (a.form as "open" | "tubular") : null,
    stretch: stretch as "none" | "two_way" | "four_way" | null,
    finishStateKey: finish,
    patternTypeKey: printed ? "other_print" : "solid",
    patternMethodKey: printed ? (a.printm === "digital" ? "digital_print" : a.printm === "rotary" ? "rotary_print" : "printed") : null,
    opacity: ({ sheer: "sheer", semi: "semi_opaque", opaque: "opaque" } as const)[a.opacity as "sheer"] ?? null,
    drape: ({ high: "high", med: "medium" } as const)[a.drape as "high"] ?? null,
  } satisfies Partial<typeof S.fabrics.$inferInsert>;
}

function performanceFor(a: Attrs) {
  const out = new Set<string>();
  const func: Record<string, string> = { wick: "moisture_wicking", quick: "quick_dry", uv: "uv_protection", odor: "anti_odor" };
  for (const v of (a.func as string[]) ?? []) if (func[v]) out.add(func[v]);
  if (a.repel === true) out.add("water_repellent");
  if (a.wrinkle === true) out.add("wrinkle_resistant");
  if (a.pill === true) out.add("anti_pilling");
  return [...out];
}

export async function syncFabricV2(tx: Exec, fabricId: number) {
  const [f] = await tx.select().from(S.fabrics).where(eq(S.fabrics.id, fabricId));
  if (!f) return;
  const colorRows = await tx
    .select({ id: S.colors.id, key: S.colors.key })
    .from(S.fabricColors)
    .innerJoin(S.colors, eq(S.colors.id, S.fabricColors.colorId))
    .where(eq(S.fabricColors.fabricId, fabricId));
  const v2 = deriveV2(f, colorRows.map((c) => c.key));

  // Specification columns.
  await tx.update(S.fabrics).set(v2.spec).where(eq(S.fabrics.id, fabricId));

  // Composition as percentages.
  const shares = v2.fibers;
  await tx.delete(S.fabricFibers).where(eq(S.fabricFibers.fabricId, fabricId));
  if (shares.length) await tx.insert(S.fabricFibers).values(shares.map((s) => ({ fabricId, fiberKey: s.fiber, pct: s.pct, recycled: s.recycled })));

  // Colours: keep variant ids stable (requests will point at them); hide colours no longer offered.
  if (colorRows.length) {
    await tx.insert(S.fabricVariants).values(colorRows.map((c) => ({ fabricId, colorId: c.id }))).onConflictDoUpdate({
      target: [S.fabricVariants.fabricId, S.fabricVariants.colorId],
      set: { isActive: true },
    });
  }
  await tx
    .update(S.fabricVariants)
    .set({ isActive: false })
    .where(and(eq(S.fabricVariants.fabricId, fabricId), colorRows.length ? notInArray(S.fabricVariants.colorId, colorRows.map((c) => c.id)) : undefined));

  // End uses and performance.
  await tx.delete(S.fabricEndUses).where(eq(S.fabricEndUses.fabricId, fabricId));
  if (f.garments.length) {
    const known = await tx.select({ key: S.garments.key }).from(S.garments).where(inArray(S.garments.key, f.garments));
    if (known.length) await tx.insert(S.fabricEndUses).values(known.map((g) => ({ fabricId, garmentKey: g.key })));
  }
  await tx.delete(S.fabricPerformance).where(eq(S.fabricPerformance.fabricId, fabricId));
  const perf = v2.performance;
  if (perf.length) await tx.insert(S.fabricPerformance).values(perf.map((propertyKey) => ({ fabricId, propertyKey })));

  // The one "ready" offer, with the fabric's price tiers.
  const offerValues = {
    fabricId,
    kind: "ready" as const,
    unit: f.unit,
    rollSize: f.rollSize,
    rollSizeUnit: f.unit,
    moq: f.moq,
    repeatSupply: f.repeatSupply,
    // Hiding a fabric hides the fabric itself; its offer stays as it is, so the team still sees its price.
    isActive: true,
  };
  let [offer] = await tx.select({ id: S.fabricOffers.id }).from(S.fabricOffers).where(and(eq(S.fabricOffers.fabricId, fabricId), eq(S.fabricOffers.kind, "ready")));
  if (offer) await tx.update(S.fabricOffers).set(offerValues).where(eq(S.fabricOffers.id, offer.id));
  else [offer] = await tx.insert(S.fabricOffers).values(offerValues).returning({ id: S.fabricOffers.id });
  const tiers = await tx.select({ minQty: S.fabricPrices.minQty, price: S.fabricPrices.price }).from(S.fabricPrices).where(eq(S.fabricPrices.fabricId, fabricId));
  await tx.delete(S.offerPriceTiers).where(eq(S.offerPriceTiers.offerId, offer.id));
  if (tiers.length) await tx.insert(S.offerPriceTiers).values(tiers.map((t) => ({ offerId: offer.id, ...t })));

  // Sample options: the three sizes brands can ask for today.
  await tx.delete(S.sampleOptions).where(eq(S.sampleOptions.fabricId, fabricId));
  if (f.sampleAvailable) {
    await tx.insert(S.sampleOptions).values((["swatch", "metre", "hanger"] as const).map((kind, sort) => ({ fabricId, kind, sort })));
  }
}

/** Reference lists, then every fabric. Safe to run again: it rebuilds v2 from v1. */
export async function syncCatalogV2() {
  await db.transaction(async (tx) => {
    await syncReferenceData(tx);
    const ids = await tx.select({ id: S.fabrics.id }).from(S.fabrics);
    for (const { id } of ids) await syncFabricV2(tx, id);
  });
}
