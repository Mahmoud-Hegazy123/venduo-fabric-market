import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema, type Tx } from "@/db";
import type { FabricInput, SupplierInput } from "@/lib/catalog-input";
import type { CurrentUser } from "../current-user";
import { ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { fromPriceSql, getSupplier } from "./catalog";
import { syncFabricV2 } from "./catalog-v2-sync";

/*
 * Managing a supplier's profile and catalog. For now the Venduo team does this for every
 * supplier. When a supplier takes over its account (`managed_by = 'supplier'`), its own staff
 * will use the same functions; `assertCanManage` is where that access check will grow.
 */

const { suppliers, fabrics, fabricPrices, fabricColors, colors, garments, categoryFilters, categories, compositions } = schema;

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
  const rows = await db
    .select({
      id: fabrics.id,
      supplierRef: fabrics.supplierRef,
      nameEn: fabrics.nameEn,
      nameAr: fabrics.nameAr,
      categoryId: fabrics.categoryId,
      unit: fabrics.unit,
      gsm: fabrics.gsm,
      moq: fabrics.moq,
      repeatSupply: fabrics.repeatSupply,
      isActive: fabrics.isActive,
      catalogUpdatedAt: fabrics.catalogUpdatedAt,
      fromPrice: fromPriceSql,
    })
    .from(fabrics)
    .where(eq(fabrics.supplierId, supplierId))
    .orderBy(asc(fabrics.categoryId), asc(fabrics.nameEn));
  return rows;
}

/** A fabric in the shape the edit form uses. */
export async function getFabricForEdit(id: number) {
  const [fabric] = await db.select().from(fabrics).where(eq(fabrics.id, id));
  if (!fabric) throw new NotFoundError("Fabric");
  const [prices, colorRows] = await Promise.all([
    db.select({ minQty: fabricPrices.minQty, price: fabricPrices.price }).from(fabricPrices).where(eq(fabricPrices.fabricId, id)).orderBy(asc(fabricPrices.minQty)),
    db.select({ key: colors.key }).from(fabricColors).innerJoin(colors, eq(colors.id, fabricColors.colorId)).where(eq(fabricColors.fabricId, id)),
  ]);
  const input: FabricInput = {
    categoryId: fabric.categoryId,
    supplierRef: fabric.supplierRef,
    nameEn: fabric.nameEn,
    nameAr: fabric.nameAr,
    unit: fabric.unit,
    gsm: fabric.gsm,
    widthCm: fabric.widthCm,
    compositionEn: fabric.compositionEn,
    compositionAr: fabric.compositionAr,
    compositionKey: fabric.compositionKey,
    shrinkagePct: fabric.shrinkagePct,
    sanforized: fabric.sanforized,
    moq: fabric.moq,
    rollSize: fabric.rollSize,
    sampleAvailable: fabric.sampleAvailable,
    repeatSupply: fabric.repeatSupply,
    garments: fabric.garments,
    feels: fabric.feels,
    attributes: fabric.attributes as FabricInput["attributes"],
    colorKeys: colorRows.map((c) => c.key),
    swatch: fabric.swatch,
    prices,
    isActive: fabric.isActive,
  };
  return { id: fabric.id, supplierId: fabric.supplierId, input };
}

/** Checks references and category-specific values. Returns a list of problems (empty when valid). */
export async function checkFabricInput(input: FabricInput, tx: Tx | typeof db = db): Promise<string[]> {
  const problems: string[] = [];
  const [category] = await tx.select({ id: categories.id }).from(categories).where(eq(categories.id, input.categoryId));
  if (!category) return [`Unknown category "${input.categoryId}"`];

  if (input.colorKeys.length) {
    const found = await tx.select({ key: colors.key }).from(colors).where(inArray(colors.key, input.colorKeys));
    const missing = input.colorKeys.filter((k) => !found.some((f) => f.key === k));
    if (missing.length) problems.push(`Unknown colour: ${missing.join(", ")}`);
  }
  if (input.garments.length) {
    const found = await tx.select({ key: garments.key }).from(garments).where(inArray(garments.key, input.garments));
    const missing = input.garments.filter((k) => !found.some((f) => f.key === k));
    if (missing.length) problems.push(`Unknown garment: ${missing.join(", ")}`);
  }

  if (input.compositionKey) {
    const [comp] = await tx.select({ key: compositions.key }).from(compositions).where(eq(compositions.key, input.compositionKey));
    if (!comp) problems.push(`Unknown composition "${input.compositionKey}"`);
  }

  const filters = await tx.select().from(categoryFilters).where(eq(categoryFilters.categoryId, input.categoryId));
  for (const [key, value] of Object.entries(input.attributes)) {
    const filter = filters.find((f) => f.key === key);
    if (!filter) {
      problems.push(`"${key}" is not a filter of this category`);
      continue;
    }
    const allowed = filter.options.map((o) => o.value);
    if ((filter.type === "bool" || filter.type === "yesno") && typeof value !== "boolean") problems.push(`"${key}" must be yes or no`);
    if (filter.type === "one" && (typeof value !== "string" || !allowed.includes(value))) problems.push(`"${key}" must be one of: ${allowed.join(", ")}`);
    if (filter.type === "many" && (!Array.isArray(value) || value.some((v) => !allowed.includes(v)))) problems.push(`"${key}" values must be from: ${allowed.join(", ")}`);
  }
  return problems;
}

/** Writes a fabric with its prices and colours. Creates it when `fabricId` is null. */
export async function writeFabric(tx: Tx, supplierId: number, fabricId: number | null, input: FabricInput) {
  const { colorKeys, prices, ...fields } = input;
  const values = { ...fields, supplierId, catalogUpdatedAt: new Date() };
  let id = fabricId;
  if (id === null) {
    const [row] = await tx.insert(fabrics).values(values).returning({ id: fabrics.id });
    id = row.id;
  } else {
    await tx.update(fabrics).set(values).where(eq(fabrics.id, id));
    await tx.delete(fabricPrices).where(eq(fabricPrices.fabricId, id));
    await tx.delete(fabricColors).where(eq(fabricColors.fabricId, id));
  }
  await tx.insert(fabricPrices).values(prices.map((p) => ({ fabricId: id!, ...p })));
  if (colorKeys.length) {
    const colorRows = await tx.select({ id: colors.id }).from(colors).where(inArray(colors.key, colorKeys));
    await tx.insert(fabricColors).values(colorRows.map((c) => ({ fabricId: id!, colorId: c.id })));
  }
  // Keep the catalog v2 tables in step until the form writes them directly.
  await syncFabricV2(tx, id);
  return id;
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

/** Hides or shows a fabric. Fabrics are never deleted, since past requests refer to them. */
export async function setFabricActive(user: CurrentUser, id: number, isActive: boolean) {
  const current = await getFabricForEdit(id);
  assertCanManage(user, await getSupplier(current.supplierId));
  await db.update(fabrics).set({ isActive }).where(eq(fabrics.id, id));
  await syncFabricV2(db, id);
  return { id, isActive };
}
