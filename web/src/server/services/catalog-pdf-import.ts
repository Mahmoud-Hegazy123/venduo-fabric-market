import { and, asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { FabricInput } from "@/lib/catalog-input";
import { inferFabric, type Draft } from "@/lib/fabric-inference";
import type { CurrentUser } from "../current-user";
import { NotFoundError, ValidationError } from "../errors";
import { deleteStored, readStored, saveFile } from "../storage";
import { formLists, getSupplier } from "./catalog";
import { readCatalogPages, type CatalogPage } from "./catalog-pdf";
import { assertCanManage, checkFabricInput, writeFabric } from "./supplier-catalog";

/*
 * Supplier PDF catalogs, from upload to fabrics:
 *   1. the PDF arrives in parts (each request stays under the host's size limit) and is kept whole;
 *   2. its pages, rendered in the browser with their own text, are read into drafts, one per fabric;
 *   3. each draft is reviewed and becomes a fabric only when confirmed, with price, stock, minimum
 *      and availability filled in by a person (catalogs rarely give them, and they are never guessed).
 */

const { catalogImports, catalogImportDrafts, fabrics } = schema;

export const MAX_PDF_BYTES = 50 * 1024 * 1024;
export const MAX_PART_BYTES = 3 * 1024 * 1024;

export type ImportDraft = Draft & { updatesFabricId: number | null };

async function importFor(user: CurrentUser, importId: number) {
  const [row] = await db.select().from(catalogImports).where(eq(catalogImports.id, importId));
  if (!row) throw new NotFoundError("Catalog import");
  assertCanManage(user, await getSupplier(row.supplierId));
  return row;
}

/** Starts an upload. The file must be a PDF of at most 50 MB. */
export async function startImport(user: CurrentUser, supplierId: number, file: { fileName: string; fileBytes: number }) {
  assertCanManage(user, await getSupplier(supplierId));
  if (!/\.pdf$/i.test(file.fileName)) throw new ValidationError("Choose a PDF file");
  if (file.fileBytes <= 0 || file.fileBytes > MAX_PDF_BYTES) throw new ValidationError("The PDF must be under 50 MB");
  const [row] = await db.insert(catalogImports).values({ supplierId, fileName: file.fileName.slice(0, 200), fileBytes: file.fileBytes }).returning({ id: catalogImports.id });
  return row;
}

/** Stores one part of the PDF, in order. */
export async function addImportPart(user: CurrentUser, importId: number, index: number, data: string) {
  const row = await importFor(user, importId);
  if (row.status !== "uploading") throw new ValidationError("This catalog is already uploaded");
  if (index !== row.parts.length) throw new ValidationError("Parts must arrive in order");
  const bytes = Buffer.from(data, "base64");
  if (!bytes.length || bytes.length > MAX_PART_BYTES) throw new ValidationError("A part is too large");
  if (index === 0 && bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw new ValidationError("This file is not a PDF");
  const url = await saveFile(`imports/${importId}/part-${index}`, bytes, "application/octet-stream");
  await db.update(catalogImports).set({ parts: [...row.parts, url] }).where(eq(catalogImports.id, importId));
  return { received: index + 1 };
}

/** Joins the parts into the original PDF and keeps it. */
export async function finishImportUpload(user: CurrentUser, importId: number, pageCount: number) {
  const row = await importFor(user, importId);
  if (row.status !== "uploading") throw new ValidationError("This catalog is already uploaded");
  const pdf = Buffer.concat(await Promise.all(row.parts.map(readStored)));
  if (pdf.length !== row.fileBytes) throw new ValidationError("The upload is incomplete, try again");
  const name = row.fileName.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "catalog.pdf";
  const pdfUrl = await saveFile(`imports/${importId}/${name}`, pdf, "application/pdf");
  await db.update(catalogImports).set({ pdfUrl, parts: [], pageCount, status: "reading", error: null }).where(eq(catalogImports.id, importId));
  await Promise.all(row.parts.map(deleteStored));
  return { pdfUrl };
}

/** Reads the catalog's pages into drafts, replacing any earlier reading that wasn't acted on. */
export async function readImport(user: CurrentUser, importId: number, pages: CatalogPage[]) {
  const row = await importFor(user, importId);
  if (!row.pdfUrl) throw new ValidationError("Upload the catalog first");
  await db.update(catalogImports).set({ status: "reading", error: null }).where(eq(catalogImports.id, importId));
  try {
    const lists = await formLists();
    const extracted = await readCatalogPages(pages, lists);
    const existing = await db
      .select({ id: fabrics.id, supplierRef: fabrics.supplierRef, nameEn: fabrics.nameEn })
      .from(fabrics)
      .where(eq(fabrics.supplierId, row.supplierId));
    const drafts = extracted.map((x): ImportDraft => {
      const draft = inferFabric(x, lists);
      const same = existing.find((f) => f.supplierRef === draft.input.supplierRef || f.nameEn.toLowerCase() === draft.input.nameEn.toLowerCase());
      return { ...draft, updatesFabricId: same?.id ?? null };
    });
    await db.transaction(async (tx) => {
      await tx.delete(catalogImportDrafts).where(and(eq(catalogImportDrafts.importId, importId), eq(catalogImportDrafts.status, "draft")));
      if (drafts.length) await tx.insert(catalogImportDrafts).values(drafts.map((d, sort) => ({ importId, sort, data: d as unknown as Record<string, unknown> })));
      await tx.update(catalogImports).set({ status: "ready" }).where(eq(catalogImports.id, importId));
    });
  } catch (err) {
    await db.update(catalogImports).set({ status: "failed", error: err instanceof Error ? err.message : String(err) }).where(eq(catalogImports.id, importId));
    throw err;
  }
  return getImport(user, importId);
}

/** An import with its drafts. */
export async function getImport(user: CurrentUser, importId: number) {
  const row = await importFor(user, importId);
  const drafts = await db.select().from(catalogImportDrafts).where(eq(catalogImportDrafts.importId, importId)).orderBy(asc(catalogImportDrafts.sort));
  const { parts: _parts, ...rest } = row;
  return { ...rest, drafts: drafts.map((d) => ({ id: d.id, status: d.status, fabricId: d.fabricId, draft: d.data as unknown as ImportDraft })) };
}

/** A supplier's catalog imports, newest first. */
export async function listImports(supplierId: number) {
  return db
    .select({ id: catalogImports.id, fileName: catalogImports.fileName, status: catalogImports.status, pageCount: catalogImports.pageCount, error: catalogImports.error, createdAt: catalogImports.createdAt })
    .from(catalogImports)
    .where(eq(catalogImports.supplierId, supplierId))
    .orderBy(desc(catalogImports.id))
    .limit(20);
}

async function draftFor(user: CurrentUser, draftId: number) {
  const [d] = await db.select().from(catalogImportDrafts).where(eq(catalogImportDrafts.id, draftId));
  if (!d) throw new NotFoundError("Draft");
  const imp = await importFor(user, d.importId);
  return { d, imp };
}

/** Removes a draft from the review, or brings it back. */
export async function setDraftRemoved(user: CurrentUser, draftId: number, removed: boolean) {
  const { d } = await draftFor(user, draftId);
  if (d.status === "saved") throw new ValidationError("This draft is already saved as a fabric");
  await db.update(catalogImportDrafts).set({ status: removed ? "removed" : "draft" }).where(eq(catalogImportDrafts.id, draftId));
  return { status: removed ? "removed" : "draft" };
}

/** What a person must fill in before an imported fabric is saved: none of it is ever guessed. */
export function salesProblems(input: FabricInput) {
  const problems: string[] = [];
  if (input.offer.prices.some((t) => t.price === null)) problems.push("Enter a price for every quantity tier");
  if (input.offer.stockQty === null || input.offer.stockQty === undefined) problems.push("Enter the stock on hand");
  if (!input.offer.availability) problems.push("Choose the availability");
  return problems;
}

/** Saves a reviewed draft as a fabric. Only here does an imported draft become a listing. */
export async function confirmDraft(user: CurrentUser, draftId: number, input: FabricInput) {
  const { d, imp } = await draftFor(user, draftId);
  if (d.status !== "draft") throw new ValidationError(d.status === "saved" ? "This draft is already saved as a fabric" : "This draft was removed");
  const problems = [...salesProblems(input), ...(await checkFabricInput(input))];
  if (problems.length) throw new ValidationError(problems.join(". "), { problems });
  const [clash] = await db.select({ id: fabrics.id }).from(fabrics).where(and(eq(fabrics.supplierId, imp.supplierId), eq(fabrics.supplierRef, input.supplierRef)));
  if (clash) throw new ValidationError(`Article code "${input.supplierRef}" is already used by another fabric of this supplier`);
  const id = await db.transaction(async (tx) => {
    const fabricId = await writeFabric(tx, imp.supplierId, null, input);
    await tx.update(catalogImportDrafts).set({ status: "saved", fabricId }).where(eq(catalogImportDrafts.id, draftId));
    return fabricId;
  });
  return { id };
}
