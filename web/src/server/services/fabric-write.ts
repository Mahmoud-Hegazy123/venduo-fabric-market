import { and, asc, eq, inArray, notInArray } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import type { FabricInput } from "@/lib/catalog-input";
import { compositionText } from "@/lib/composition";
import { trimPairs } from "@/lib/trims";

/*
 * Writing a fabric: the fabrics row and everything around it (fibres, colours, end uses,
 * performance, the ready offer with its price tiers, sample options). Used by the catalog form,
 * the Excel import and the demo seed, so a fabric is stored the same way whoever adds it.
 */

const S = schema;
type Exec = Tx | typeof db;

/** Creates the fabric when `fabricId` is null, else replaces its description. Returns its id. */
export async function writeFabric(tx: Tx, supplierId: number, fabricId: number | null, input: FabricInput, opts: { updatedAt?: Date } = {}) {
  const { fibers, colorKeys, colorCodes, limitedColors, variants, endUses, performance, offer, samples, ...fields } = input;
  const values = {
    ...fields,
    compositionEn: fields.compositionEn || compositionText(fibers, "en"),
    compositionAr: fields.compositionAr || compositionText(fibers, "ar"),
    supplierId,
    catalogUpdatedAt: opts.updatedAt ?? new Date(),
  };
  let id = fabricId;
  if (id === null) [{ id }] = await tx.insert(S.fabrics).values(values).returning({ id: S.fabrics.id });
  else await tx.update(S.fabrics).set(values).where(eq(S.fabrics.id, id));
  const fabricRow = id;

  await tx.delete(S.fabricFibers).where(eq(S.fabricFibers.fabricId, fabricRow));
  if (fibers.length) await tx.insert(S.fabricFibers).values(fibers.map((f) => ({ fabricId: fabricRow, fiberKey: f.fiber, pct: f.pct, recycled: f.recycled })));

  // Colours: one variant per supplier colour (code) when known, else one per colour of ours. Variant
  // ids stay stable across edits and colours no longer offered are hidden, so past requests stay intact.
  const keys = [...new Set([...variants.map((v) => v.colorKey), ...colorKeys])];
  const colorRows = keys.length ? await tx.select({ id: S.colors.id, key: S.colors.key }).from(S.colors).where(inArray(S.colors.key, keys)) : [];
  const idOf = new Map(colorRows.map((c) => [c.key, c.id]));
  const wanted = [
    ...variants.map((v) => ({ colorKey: v.colorKey, code: v.code || null, name: v.name || null, hex: v.hex || null, limited: v.limited })),
    ...colorKeys.filter((k) => !variants.some((v) => v.colorKey === k))
      .map((k) => ({ colorKey: k, code: colorCodes[k] ?? null, name: null, hex: null, limited: limitedColors.includes(k) })),
  ];
  const keep: number[] = [];
  const seen = new Set<string>();
  for (const v of wanted) {
    const colorId = idOf.get(v.colorKey);
    // The same code twice under one colour is one colour.
    if (!colorId || seen.has(`${colorId}:${v.code}`)) continue;
    seen.add(`${colorId}:${v.code}`);
    const values = { supplierColorName: v.name, hex: v.hex, repeatSupply: v.limited ? ("limited" as const) : null, isActive: true };
    const [row] = await tx
      .insert(S.fabricVariants)
      .values({ fabricId: fabricRow, colorId, supplierColorCode: v.code, ...values })
      .onConflictDoUpdate({ target: [S.fabricVariants.fabricId, S.fabricVariants.colorId, S.fabricVariants.supplierColorCode], set: values })
      .returning({ id: S.fabricVariants.id });
    keep.push(row.id);
  }
  await tx
    .update(S.fabricVariants)
    .set({ isActive: false })
    .where(and(eq(S.fabricVariants.fabricId, fabricRow), keep.length ? notInArray(S.fabricVariants.id, keep) : undefined));

  await tx.delete(S.fabricEndUses).where(eq(S.fabricEndUses.fabricId, fabricRow));
  if (endUses.length) await tx.insert(S.fabricEndUses).values(endUses.map((garmentKey) => ({ fabricId: fabricRow, garmentKey })));
  await tx.delete(S.fabricPerformance).where(eq(S.fabricPerformance.fabricId, fabricRow));
  if (performance.length) await tx.insert(S.fabricPerformance).values(performance.map((propertyKey) => ({ fabricId: fabricRow, propertyKey })));

  // The one "ready" offer; its id stays the same across edits.
  const { prices, ...terms } = offer;
  const offerValues = {
    ...terms,
    fabricId: fabricRow,
    kind: "ready" as const,
    rollSizeUnit: terms.unit === "roll" ? terms.rollSizeUnit : terms.unit,
    isActive: true,
    updatedAt: new Date(),
  };
  let [current] = await tx
    .select({ id: S.fabricOffers.id })
    .from(S.fabricOffers)
    .where(and(eq(S.fabricOffers.fabricId, fabricRow), eq(S.fabricOffers.kind, "ready")))
    .orderBy(asc(S.fabricOffers.id))
    .limit(1);
  if (current) await tx.update(S.fabricOffers).set(offerValues).where(eq(S.fabricOffers.id, current.id));
  else [current] = await tx.insert(S.fabricOffers).values(offerValues).returning({ id: S.fabricOffers.id });
  await tx.delete(S.offerPriceTiers).where(eq(S.offerPriceTiers.offerId, current.id));
  await tx.insert(S.offerPriceTiers).values(prices.map((t) => ({ offerId: current.id, ...t })));

  await tx.delete(S.sampleOptions).where(eq(S.sampleOptions.fabricId, fabricRow));
  if (samples.length) await tx.insert(S.sampleOptions).values(samples.map((kind, sort) => ({ fabricId: fabricRow, kind, sort })));
  await relinkTrims(tx, supplierId);
  return fabricRow;
}

/**
 * Rewrites which trims go with which of a supplier's fabrics (lib/trims), after any of them changes.
 * Links set by hand are kept.
 */
export async function relinkTrims(tx: Exec, supplierId: number) {
  const rows = await tx
    .select({ id: S.fabrics.id, nameAr: S.fabrics.nameAr, nameEn: S.fabrics.nameEn, fabricTypeKey: S.fabrics.fabricTypeKey })
    .from(S.fabrics)
    .where(eq(S.fabrics.supplierId, supplierId));
  if (!rows.length) return;
  const ids = rows.map((r) => r.id);
  const colours = await tx
    .select({ fabricId: S.fabricVariants.fabricId, colorId: S.fabricVariants.colorId })
    .from(S.fabricVariants)
    .where(and(inArray(S.fabricVariants.fabricId, ids), eq(S.fabricVariants.isActive, true)));
  const pairs = trimPairs(rows.map((r) => ({ ...r, colorIds: colours.filter((c) => c.fabricId === r.id).map((c) => c.colorId) })));
  await tx.delete(S.fabricTrims).where(and(inArray(S.fabricTrims.fabricId, ids), eq(S.fabricTrims.source, "rule")));
  if (pairs.length) await tx.insert(S.fabricTrims).values(pairs.map((p) => ({ ...p, source: "rule" }))).onConflictDoNothing();
}

/** A stored fabric in the input shape, for the edit form and for checks. */
export async function readFabricInput(exec: Exec, id: number): Promise<{ supplierId: number; input: FabricInput } | null> {
  const [f] = await exec.select().from(S.fabrics).where(eq(S.fabrics.id, id));
  if (!f) return null;
  const [fiberRows, colorRows, endUseRows, perfRows, [offer], sampleRows] = await Promise.all([
    exec.select().from(S.fabricFibers).where(eq(S.fabricFibers.fabricId, id)),
    exec
      .select({ key: S.colors.key, code: S.fabricVariants.supplierColorCode, name: S.fabricVariants.supplierColorName, hex: S.fabricVariants.hex, repeatSupply: S.fabricVariants.repeatSupply })
      .from(S.fabricVariants)
      .innerJoin(S.colors, eq(S.colors.id, S.fabricVariants.colorId))
      .where(and(eq(S.fabricVariants.fabricId, id), eq(S.fabricVariants.isActive, true)))
      .orderBy(asc(S.fabricVariants.id)),
    exec.select().from(S.fabricEndUses).where(eq(S.fabricEndUses.fabricId, id)),
    exec.select().from(S.fabricPerformance).where(eq(S.fabricPerformance.fabricId, id)),
    exec.select().from(S.fabricOffers).where(and(eq(S.fabricOffers.fabricId, id), eq(S.fabricOffers.kind, "ready"))).orderBy(asc(S.fabricOffers.id)).limit(1),
    exec.select().from(S.sampleOptions).where(eq(S.sampleOptions.fabricId, id)).orderBy(asc(S.sampleOptions.sort)),
  ]);
  const tiers = offer
    ? await exec.select({ minQty: S.offerPriceTiers.minQty, price: S.offerPriceTiers.price }).from(S.offerPriceTiers).where(eq(S.offerPriceTiers.offerId, offer.id)).orderBy(asc(S.offerPriceTiers.minQty))
    : [];
  return {
    supplierId: f.supplierId,
    input: {
      supplierRef: f.supplierRef,
      nameEn: f.nameEn,
      nameAr: f.nameAr,
      fabricTypeKey: f.fabricTypeKey ?? "",
      structureKey: f.structureKey,
      gsm: f.gsm,
      glm: f.glm,
      widthCm: f.widthCm,
      widthForm: f.widthForm,
      fibers: fiberRows.sort((a, b) => b.pct - a.pct).map((x) => ({ fiber: x.fiberKey, pct: x.pct, recycled: x.recycled })),
      compositionEn: f.compositionEn,
      compositionAr: f.compositionAr,
      stretch: f.stretch,
      stretchPct: f.stretchPct,
      finishStateKey: f.finishStateKey,
      patternTypeKey: f.patternTypeKey,
      patternMethodKey: f.patternMethodKey,
      opacity: f.opacity,
      drape: f.drape,
      originCountry: f.originCountry,
      careInstructions: f.careInstructions,
      shrinkagePct: f.shrinkagePct,
      sanforized: f.sanforized,
      colorKeys: [...new Set(colorRows.map((c) => c.key))],
      colorCodes: Object.fromEntries(colorRows.filter((c) => c.code).map((c) => [c.key, colorRows.filter((x) => x.key === c.key && x.code).map((x) => x.code).join(", ")])),
      limitedColors: [...new Set(colorRows.filter((c) => c.repeatSupply === "limited").map((c) => c.key))],
      // Supplier colours (with a code, name or chip colour) are kept as they are across edits.
      variants: colorRows.filter((c) => c.code || c.name || c.hex).map((c) => ({ colorKey: c.key, code: c.code, name: c.name, hex: c.hex, limited: c.repeatSupply === "limited" })),
      season: f.season,
      fieldSources: f.fieldSources,
      endUses: endUseRows.map((e) => e.garmentKey),
      performance: perfRows.map((p) => p.propertyKey),
      attributes: f.attributes as FabricInput["attributes"],
      swatch: f.swatch,
      offer: {
        unit: offer?.unit ?? "m",
        rollSize: offer?.rollSize ?? null,
        rollSizeUnit: offer?.rollSizeUnit ?? null,
        moq: offer?.moq ?? 0,
        leadDaysMin: offer?.leadDaysMin ?? null,
        leadDaysMax: offer?.leadDaysMax ?? null,
        repeatSupply: offer?.repeatSupply ?? "regular",
        customColor: offer?.customColor ?? false,
        customColorMoq: offer?.customColorMoq ?? null,
        stockQty: offer?.stockQty ?? null,
        availability: offer?.availability ?? null,
        pricingMeta: (offer?.pricingMeta ?? {}) as Record<string, unknown>,
        prices: tiers,
      },
      samples: sampleRows.map((s) => s.kind),
      isActive: f.isActive,
    },
  };
}
