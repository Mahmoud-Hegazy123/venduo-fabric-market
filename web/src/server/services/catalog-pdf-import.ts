import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { inferFabric, type Draft } from "@/lib/fabric-inference";
import type { CurrentUser } from "../current-user";
import { formLists, getSupplier } from "./catalog";
import { readCatalogPages, type CatalogPage } from "./catalog-pdf";
import { assertCanManage } from "./supplier-catalog";

/** Draft fabrics from one catalog, each with sources, missing fields, warnings and whether it updates a fabric. */
export async function readCatalogDrafts(user: CurrentUser, supplierId: number, pages: CatalogPage[]) {
  assertCanManage(user, await getSupplier(supplierId));
  const lists = await formLists();
  const extracted = await readCatalogPages(pages, lists);
  const existing = await db
    .select({ id: schema.fabrics.id, supplierRef: schema.fabrics.supplierRef, nameEn: schema.fabrics.nameEn })
    .from(schema.fabrics)
    .where(eq(schema.fabrics.supplierId, supplierId));
  const drafts = extracted.map((x): Draft & { updatesFabricId: number | null } => {
    const draft = inferFabric(x, lists);
    const same = existing.find((f) => f.supplierRef === draft.input.supplierRef || f.nameEn.toLowerCase() === draft.input.nameEn.toLowerCase());
    return { ...draft, updatesFabricId: same?.id ?? null };
  });
  return { drafts, extracted };
}
