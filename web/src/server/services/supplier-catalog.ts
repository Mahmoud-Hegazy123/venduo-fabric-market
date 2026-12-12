import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import type { FabricInput, SupplierInput } from "@/lib/catalog-input";
import type { CurrentUser } from "../current-user";
import { ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { fromPriceSql, getSupplier } from "./catalog";
import { deleteStored } from "../storage";
import { readFabricInput, writeFabric } from "./fabric-write";

export { writeFabric };

/*
 * Managing a supplier's profile and catalog. For now the Venduo team does this for every
 * supplier. When a supplier takes over its account (`managed_by = 'supplier'`), its own staff
 * will use the same functions; `assertCanManage` is where that access check will grow.
 */

const { suppliers, fabrics, fabricOffers, colors, garments, fabricTypes, fibers, structures, finishStates, patternTypes, patternMethods, performanceProperties, countries } = schema;

export function assertCanManage(user: CurrentUser, _supplier: typeof suppliers.$inferSelect) {
  if (user.role !== "venduo") throw new ForbiddenError("Not allowed to manage this supplier");
}

export async function createSupplier(user: CurrentUser, input: SupplierInput) {
  if (user.role !== "venduo") throw new ForbiddenError("Only the Venduo team can add suppliers");
  const [exists] = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.slug, input.slug));
  if (exists) throw new ValidationError("A supplier with this short name already exists");
  const [row] = await db.insert(suppliers).values(input).returning();
  return row;
}

export async function updateSupplier(user: CurrentUser, id: number, input: Partial<SupplierInput>) {
  const supplier = await getSupplier(id);
  assertCanManage(user, supplier);
  if (input.slug && input.slug !== supplier.slug) {
    const [exists] = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.slug, input.slug));
    if (exists) throw new ValidationError("A supplier with this short name already exists");
  }
  const [row] = await db.update(suppliers).set(input).where(eq(suppliers.id, id)).returning();
  return row;
}

/** All fabrics of a supplier, including hidden ones, for the catalog management screen. */
export async function listSupplierFabrics(supplierId: number) {
  return db
    .select({
      id: fabrics.id,
      supplierRef: fabrics.supplierRef,
      nameEn: fabrics.nameEn,
      nameAr: fabrics.nameAr,
      fabricType: { key: fabricTypes.key, nameEn: fabricTypes.nameEn, nameAr: fabricTypes.nameAr },
      unit: fabricOffers.unit,
      gsm: fabrics.gsm,
      moq: fabricOffers.moq,
      repeatSupply: fabricOffers.repeatSupply,
      isActive: fabrics.isActive,
      catalogUpdatedAt: fabrics.catalogUpdatedAt,
      fromPrice: fromPriceSql,
    })
    .from(fabrics)
    .leftJoin(fabricTypes, eq(fabricTypes.key, fabrics.fabricTypeKey))
    .leftJoin(fabricOffers, sql`${fabricOffers.id} = (select o.id from fabric_offers o where o.fabric_id = "fabrics"."id" and o.kind = 'ready' order by o.id limit 1)`)
    .where(eq(fabrics.supplierId, supplierId))
    .orderBy(asc(fabricTypes.sort), asc(fabrics.nameEn));
}

/** A fabric in the shape the edit form uses. */
export async function getFabricForEdit(id: number) {
  const found = await readFabricInput(db, id);
  if (!found) throw new NotFoundError("Fabric");
  return { id, ...found };
}

/** Checks every value against the platform lists. Returns a list of problems (empty when valid). */
export async function checkFabricInput(input: FabricInput, tx: Tx | typeof db = db): Promise<string[]> {
  const problems: string[] = [];
  const check = async (label: string, values: (string | null | undefined)[], lookup: (wanted: string[]) => Promise<{ v: string }[]>) => {
    const wanted = [...new Set(values.filter((v): v is string => !!v))];
    if (!wanted.length) return;
    const found = (await lookup(wanted)).map((r) => r.v);
    const missing = wanted.filter((v) => !found.includes(v));
    if (missing.length) problems.push(`Unknown ${label}: ${missing.join(", ")}`);
  };
  await check("fabric type", [input.fabricTypeKey], (w) => tx.select({ v: fabricTypes.key }).from(fabricTypes).where(inArray(fabricTypes.key, w)));
  await check("structure", [input.structureKey], (w) => tx.select({ v: structures.key }).from(structures).where(inArray(structures.key, w)));
  await check("fibre", input.fibers.map((f) => f.fiber), (w) => tx.select({ v: fibers.key }).from(fibers).where(inArray(fibers.key, w)));
  await check("finish", [input.finishStateKey], (w) => tx.select({ v: finishStates.key }).from(finishStates).where(inArray(finishStates.key, w)));
  await check("pattern", [input.patternTypeKey], (w) => tx.select({ v: patternTypes.key }).from(patternTypes).where(inArray(patternTypes.key, w)));
  await check("pattern method", [input.patternMethodKey], (w) => tx.select({ v: patternMethods.key }).from(patternMethods).where(inArray(patternMethods.key, w)));
  await check("country", [input.originCountry], (w) => tx.select({ v: countries.code }).from(countries).where(inArray(countries.code, w)));
  await check("colour", input.colorKeys, (w) => tx.select({ v: colors.key }).from(colors).where(inArray(colors.key, w)));
  await check("garment", input.endUses, (w) => tx.select({ v: garments.key }).from(garments).where(inArray(garments.key, w)));
  await check("performance property", input.performance, (w) => tx.select({ v: performanceProperties.key }).from(performanceProperties).where(inArray(performanceProperties.key, w)));
  if (new Set(input.fibers.map((f) => `${f.fiber}:${f.recycled}`)).size !== input.fibers.length) problems.push("Each fibre can appear once (or once recycled)");
  return problems;
}

async function assertRefFree(supplierId: number, supplierRef: string, exceptId: number | null) {
  const [clash] = await db
    .select({ id: fabrics.id })
    .from(fabrics)
    .where(and(eq(fabrics.supplierId, supplierId), eq(fabrics.supplierRef, supplierRef)));
  if (clash && clash.id !== exceptId) throw new ValidationError(`Article code "${supplierRef}" is already used by another fabric of this supplier`);
}

export async function createFabric(user: CurrentUser, supplierId: number, input: FabricInput) {
  assertCanManage(user, await getSupplier(supplierId));
  const problems = await checkFabricInput(input);
  if (problems.length) throw new ValidationError(problems.join(". "), { problems });
  await assertRefFree(supplierId, input.supplierRef, null);
  const id = await db.transaction((tx) => writeFabric(tx, supplierId, null, input));
  return { id };
}

export async function updateFabric(user: CurrentUser, id: number, input: FabricInput) {
  const current = await getFabricForEdit(id);
  assertCanManage(user, await getSupplier(current.supplierId));
  const problems = await checkFabricInput(input);
  if (problems.length) throw new ValidationError(problems.join(". "), { problems });
  await assertRefFree(current.supplierId, input.supplierRef, id);
  await db.transaction((tx) => writeFabric(tx, current.supplierId, id, input));
  return { id };
}

/**
 * Deletes a fabric that no brand has requested: its colours, prices, photos (and their files) go with
 * it, and a catalog draft it came from goes back to review. A requested fabric can only be hidden,
 * so its requests stay intact.
 */
export async function deleteFabric(user: CurrentUser, id: number) {
  const current = await getFabricForEdit(id);
  assertCanManage(user, await getSupplier(current.supplierId));
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.requestItems).where(eq(schema.requestItems.fabricId, id));
  if (n > 0) throw new ValidationError("Brands have requested this fabric, so it can't be deleted. Hide it instead.");
  const media = await db.select({ url: schema.fabricMedia.url }).from(schema.fabricMedia).where(eq(schema.fabricMedia.fabricId, id));
  await db.transaction(async (tx) => {
    await tx.update(schema.catalogImportDrafts).set({ status: "draft", fabricId: null }).where(eq(schema.catalogImportDrafts.fabricId, id));
    await tx.delete(fabrics).where(eq(fabrics.id, id));
  });
  await Promise.all(media.map((m) => deleteStored(m.url)));
  return { id, deleted: true };
}

/** Hides or shows a fabric. A fabric brands have requested is hidden, not deleted, so its requests stay intact. */
export async function setFabricActive(user: CurrentUser, id: number, isActive: boolean) {
  const current = await getFabricForEdit(id);
  assertCanManage(user, await getSupplier(current.supplierId));
  await db.update(fabrics).set({ isActive }).where(eq(fabrics.id, id));
  return { id, isActive };
}

export type SupplierTerms = {
  /** In each fabric's own sale unit; 0 = no minimum. Left out = unchanged. */
  moq?: number;
  /** What one roll holds, in each fabric's sale unit (kg or m). Null clears it. Left out = unchanged. */
  rollSize?: number | null;
  /** The sample kinds every fabric offers; [] = no samples. Left out = unchanged. */
  samples?: ("swatch" | "hanger" | "metre" | "yardage")[];
};

/**
 * Sets the same sales terms on every fabric of a supplier at once (its minimum order, roll size and
 * samples), as a supplier states them for its whole range. Prices and colours are not touched.
 */
export async function applySupplierTerms(user: CurrentUser, supplierId: number, terms: SupplierTerms) {
  assertCanManage(user, await getSupplier(supplierId));
  const ids = (await db.select({ id: fabrics.id }).from(fabrics).where(eq(fabrics.supplierId, supplierId))).map((r) => r.id);
  if (!ids.length) return { fabrics: 0 };
  await db.transaction(async (tx) => {
    const offers = and(inArray(fabricOffers.fabricId, ids), eq(fabricOffers.kind, "ready"));
    if (terms.moq !== undefined) await tx.update(fabricOffers).set({ moq: terms.moq, updatedAt: new Date() }).where(offers);
    if (terms.rollSize !== undefined) {
      // A fabric sold by the roll keeps its unit; the roll's size is in the unit it is sold by otherwise.
      await tx.update(fabricOffers).set({
        rollSize: terms.rollSize,
        rollSizeUnit: terms.rollSize === null ? null : sql`case when ${fabricOffers.unit} = 'roll' then ${fabricOffers.rollSizeUnit} else ${fabricOffers.unit}::text::fabric_unit end`,
        updatedAt: new Date(),
      }).where(and(offers, terms.rollSize === null ? sql`${fabricOffers.unit} <> 'roll'` : undefined));
    }
    if (terms.samples !== undefined) {
      await tx.delete(schema.sampleOptions).where(inArray(schema.sampleOptions.fabricId, ids));
      const kinds = [...new Set(terms.samples)];
      if (kinds.length) await tx.insert(schema.sampleOptions).values(ids.flatMap((fabricId) => kinds.map((kind, sort) => ({ fabricId, kind, sort }))));
    }
  });
  return { fabrics: ids.length };
}
