import { and, asc, eq, inArray, notInArray } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import type { FabricInput } from "@/lib/catalog-input";
import { compositionText } from "@/lib/composition";

/*
 * Writing a fabric: the fabrics row and everything around it (fibres, colours, end uses,
 * performance, the ready offer with its price tiers, sample options). Used by the catalog form,
 * the Excel import and the demo seed, so a fabric is stored the same way whoever adds it.
 */

const S = schema;
type Exec = Tx | typeof db;

/** Creates the fabric when `fabricId` is null, else replaces its description. Returns its id. */
export async function writeFabric(tx: Tx, supplierId: number, fabricId: number | null, input: FabricInput, opts: { updatedAt?: Date } = {}) {
  const { fibers, colorKeys, colorCodes, limitedColors, endUses, performance, offer, samples, ...fields } = input;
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
  await tx.insert(S.fabricFibers).values(fibers.map((f) => ({ fabricId: fabricRow, fiberKey: f.fiber, pct: f.pct, recycled: f.recycled })));

  // Colours: keep variant ids stable and hide colours no longer offered, so past requests stay intact.
  const colorRows = colorKeys.length ? await tx.select({ id: S.colors.id, key: S.colors.key }).from(S.colors).where(inArray(S.colors.key, colorKeys)) : [];
  for (const c of colorRows) {
    const variant = {
      supplierColorCode: colorCodes[c.key] ?? null,
      repeatSupply: limitedColors.includes(c.key) ? ("limited" as const) : null,
      isActive: true,
    };
    await tx
      .insert(S.fabricVariants)
      .values({ fabricId: fabricRow, colorId: c.id, ...variant })
      .onConflictDoUpdate({ target: [S.fabricVariants.fabricId, S.fabricVariants.colorId], set: variant });
  }
  await tx
    .update(S.fabricVariants)
    .set({ isActive: false })
    .where(and(eq(S.fabricVariants.fabricId, fabricRow), colorRows.length ? notInArray(S.fabricVariants.colorId, colorRows.map((c) => c.id)) : undefined));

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
  return fabricRow;
}

/** A stored fabric in the input shape, for the edit form and for checks. */
export async function readFabricInput(exec: Exec, id: number): Promise<{ supplierId: number; input: FabricInput } | null> {
  const [f] = await exec.select().from(S.fabrics).where(eq(S.fabrics.id, id));
  if (!f) return null;
  const [fiberRows, colorRows, endUseRows, perfRows, [offer], sampleRows] = await Promise.all([
    exec.select().from(S.fabricFibers).where(eq(S.fabricFibers.fabricId, id)),
    exec
      .select({ key: S.colors.key, code: S.fabricVariants.supplierColorCode, repeatSupply: S.fabricVariants.repeatSupply })
      .from(S.fabricVariants)
      .innerJoin(S.colors, eq(S.colors.id, S.fabricVariants.colorId))
      .where(and(eq(S.fabricVariants.fabricId, id), eq(S.fabricVariants.isActive, true)))
      .orderBy(asc(S.colors.id)),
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
      colorKeys: colorRows.map((c) => c.key),
      colorCodes: Object.fromEntries(colorRows.filter((c) => c.code).map((c) => [c.key, c.code!])),
      limitedColors: colorRows.filter((c) => c.repeatSupply === "limited").map((c) => c.key),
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
        prices: tiers,
      },
      samples: sampleRows.map((s) => s.kind),
      isActive: f.isActive,
    },
  };
}
