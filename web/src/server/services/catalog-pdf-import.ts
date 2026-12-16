import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { FabricInput } from "@/lib/catalog-input";
import { inferFabric, type Draft, type Extracted } from "@/lib/fabric-inference";
import type { CurrentUser } from "../current-user";
import { NotFoundError, ValidationError } from "../errors";
import { deleteStored, readStored, saveFile } from "../storage";
import { formLists, getSupplier } from "./catalog";
import type { PricingMeta } from "@/db/schema";
import { matchRow, normalizeFabricName, type MatchTarget } from "@/lib/price-list-match";
import { TRIM_TYPES, trimTypeFromName } from "@/lib/trims";
import { readCatalogPages, readChipCodes, readLayout, readPriceList, readSpecs, type CatalogPage, type ExtractedPriceList, type PageLayout, type PriceListRow } from "./catalog-pdf";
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
export async function startImport(user: CurrentUser, supplierId: number, file: { fileName: string; fileBytes: number; fileHash?: string | null }) {
  assertCanManage(user, await getSupplier(supplierId));
  if (!/\.pdf$/i.test(file.fileName)) throw new ValidationError("Choose a PDF file");
  if (file.fileBytes <= 0 || file.fileBytes > MAX_PDF_BYTES) throw new ValidationError("The PDF must be under 50 MB");
  const [row] = await db.insert(catalogImports).values({ supplierId, fileName: file.fileName.slice(0, 200), fileBytes: file.fileBytes, fileHash: file.fileHash ?? null }).returning({ id: catalogImports.id });
  return row;
}

/**
 * Files uploaded before, from any supplier: by their SHA-256, or for older uploads kept without one,
 * by the same name and size. Uploads that never finished don't count.
 */
export async function findUploadedBefore(user: CurrentUser, files: { fileName: string; fileBytes: number; fileHash: string }[]) {
  if (user.role !== "venduo") throw new ValidationError("Not allowed");
  if (!files.length) return { files: [] };
  const rows = await db
    .select({ id: catalogImports.id, supplierId: catalogImports.supplierId, supplierAr: schema.suppliers.nameAr, supplierEn: schema.suppliers.nameEn, fileName: catalogImports.fileName, fileBytes: catalogImports.fileBytes, fileHash: catalogImports.fileHash, createdAt: catalogImports.createdAt })
    .from(catalogImports)
    .innerJoin(schema.suppliers, eq(schema.suppliers.id, catalogImports.supplierId))
    .where(and(ne(catalogImports.status, "uploading"), sql`(${catalogImports.fileHash} in (${sql.join(files.map((f) => sql`${f.fileHash}`), sql`, `)}) or (${catalogImports.fileHash} is null and (${catalogImports.fileName}, ${catalogImports.fileBytes}) in (${sql.join(files.map((f) => sql`(${f.fileName}, ${f.fileBytes})`), sql`, `)})))`))
    .orderBy(desc(catalogImports.id));
  return {
    files: files.map((f) => {
      const same = rows.find((r) => r.fileHash === f.fileHash) ?? rows.find((r) => !r.fileHash && r.fileName === f.fileName && r.fileBytes === f.fileBytes);
      return { fileHash: f.fileHash, before: same ? { importId: same.id, supplierId: same.supplierId, supplierAr: same.supplierAr, supplierEn: same.supplierEn, fileName: same.fileName, createdAt: same.createdAt } : null };
    }),
  };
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
  // Waits its turn: catalogs picked together are read one after the other, even after the page was closed.
  await db.update(catalogImports).set({ pdfUrl, parts: [], pageCount, status: "queued", error: null }).where(eq(catalogImports.id, importId));
  await Promise.all(row.parts.map(deleteStored));
  return { pdfUrl };
}

/**
 * Reads a few pages of the catalog (`first` is the first one's page number in the PDF, 1-based) and
 * rebuilds the drafts from everything read so far. Big catalogs are read this way, batch by batch, so
 * each request stays short; a fabric spread over two batches comes out as one draft. Page 1 starts a
 * new reading, replacing drafts that weren't acted on.
 */
export async function readImport(user: CurrentUser, importId: number, pages: CatalogPage[], batch: { first: number; total: number } = { first: 1, total: pages.length }) {
  const row = await importFor(user, importId);
  if (!row.pdfUrl) throw new ValidationError("Upload the catalog first");
  const restart = batch.first === 1;
  await db.update(catalogImports).set({ status: "reading", error: null, ...(restart ? { extracted: [], pagesRead: 0 } : {}) }).where(eq(catalogImports.id, importId));
  try {
    const lists = await formLists();
    const found = (await readCatalogPages(pages, lists)).map((x) => shiftPages(x, batch.first - 1));
    const all = combine([...(restart ? [] : (row.extracted as Extracted[])), ...found]);
    await saveDrafts(row, all, lists, batch.first + pages.length - 1, batch.first + pages.length - 1 >= batch.total);
  } catch (err) {
    await db.update(catalogImports).set({ status: "failed", error: err instanceof Error ? err.message : String(err) }).where(eq(catalogImports.id, importId));
    throw err;
  }
  return getImport(user, importId);
}

/** Rebuilds an import's drafts from what was read; drafts already saved or removed stay as they are. */
async function saveDrafts(row: typeof catalogImports.$inferSelect, all: Extracted[], lists: Awaited<ReturnType<typeof formLists>>, pagesRead: number, done: boolean) {
  const importId = row.id;
  const existing = await db
    .select({ id: fabrics.id, supplierRef: fabrics.supplierRef, nameEn: fabrics.nameEn, nameAr: fabrics.nameAr })
    .from(fabrics)
    .where(eq(fabrics.supplierId, row.supplierId));
  // The supplier already has it: same article code, or the same name in Arabic or English once spelling
  // differences are ironed out ("ميلتون اسفنجي" is "ميلتون إسفنجي"). Such a draft points at that fabric.
  const names = (f: { nameEn: string; nameAr: string }) => [f.nameEn, f.nameAr].map(normalizeFabricName).filter(Boolean);
  const drafts = all.map((x): ImportDraft => {
    const draft = inferFabric(x, lists);
    const mine = names(draft.input);
    const same = existing.find((f) => f.supplierRef === draft.input.supplierRef || names(f).some((n) => mine.includes(n)));
    return { ...draft, updatesFabricId: same?.id ?? null };
  });
  await db.transaction(async (tx) => {
    // Drafts already saved or removed stay as they are; the rest are rebuilt.
    const kept = await tx.select({ data: catalogImportDrafts.data }).from(catalogImportDrafts).where(and(eq(catalogImportDrafts.importId, importId), ne(catalogImportDrafts.status, "draft")));
    const keptNames = new Set(kept.map((k) => nameKey((k.data as unknown as ImportDraft).input)));
    await tx.delete(catalogImportDrafts).where(and(eq(catalogImportDrafts.importId, importId), eq(catalogImportDrafts.status, "draft")));
    const fresh = drafts.filter((d) => !keptNames.has(nameKey(d.input)));
    if (fresh.length) await tx.insert(catalogImportDrafts).values(fresh.map((d, sort) => ({ importId, sort: kept.length + sort, data: d as unknown as Record<string, unknown> })));
    await tx.update(catalogImports).set({ extracted: all, pagesRead, status: done ? "ready" : "reading" }).where(eq(catalogImports.id, importId));
  });
}

/** What each page of an import is (cover, specs, colours, models…), from small copies of its pages. */
export async function readImportLayout(user: CurrentUser, importId: number, thumbs: CatalogPage[]) {
  const row = await importFor(user, importId);
  if (!row.pdfUrl) throw new ValidationError("Upload the catalog first");
  await db.update(catalogImports).set({ status: "reading", error: null }).where(eq(catalogImports.id, importId));
  try {
    return { layout: await readLayout(thumbs) };
  } catch (err) {
    await db.update(catalogImports).set({ status: "failed", error: err instanceof Error ? err.message : String(err) }).where(eq(catalogImports.id, importId));
    throw err;
  }
}

/** Whether an entry has any detail of a fabric (not just a name, like a colour group taken for a fabric). */
const hasSpecs = (f: Extracted) => !!(f.gsm || f.fibers?.length || f.widthCm || f.metersPerKg || f.compositionText);

/**
 * The reader sometimes takes a heading ("Gray and Black colors") for another fabric. Entries without
 * any detail are folded into the fabric before them (or the first one) when one with details exists.
 */
function withSpecs(list: Extracted[]) {
  if (list.length < 2) return list;
  // Nothing with details at all: most catalogs are one fabric, so it is read as one.
  if (!list.some(hasSpecs)) return [{ ...list[0], pages: [...new Set(list.flatMap((f) => f.pages ?? []))] }];
  const out: Extracted[] = [];
  for (const f of list) {
    if (hasSpecs(f) || !out.length) { out.push({ ...f }); continue; }
    const target = out[out.length - 1];
    target.pages = [...new Set([...(target.pages ?? []), ...(f.pages ?? [])])];
  }
  // A first entry without details (a cover) joins the first fabric with details.
  if (!hasSpecs(out[0]) && out.length > 1) {
    const [cover, ...rest] = out;
    rest[0] = { ...rest[0], nameEn: rest[0].nameEn || cover.nameEn, nameAr: rest[0].nameAr || cover.nameAr, season: rest[0].season || cover.season, pages: [...new Set([...(cover.pages ?? []), ...(rest[0].pages ?? [])])] };
    return rest;
  }
  return out;
}

/** A colour chip found on a page (box in thousandths of the page), with its colour read from its pixels. */
export type ScannedChip = { page: number; box: number[]; hex: string };

/**
 * The light reading: the specs from the cover and details pages, the codes of the chips (found in the
 * browser from the pixels) from one sheet of their labels, and the photos from the page layout. Each
 * chip and photo goes to the fabric whose pages come before it.
 */
/**
 * The fabrics' details from a few of an import's cover, specs and fabric pages (at most 4 per call,
 * to keep each request small and the reading accurate). Saves nothing: the browser sends every batch's
 * findings to scanImport.
 */
export async function readImportSpecs(user: CurrentUser, importId: number, pages: (CatalogPage & { page: number })[]) {
  const row = await importFor(user, importId);
  if (!row.pdfUrl) throw new ValidationError("Upload the catalog first");
  try {
    return { fabrics: await readSpecs(pages, await formLists()) };
  } catch (err) {
    await db.update(catalogImports).set({ status: "failed", error: err instanceof Error ? err.message : String(err) }).where(eq(catalogImports.id, importId));
    throw err;
  }
}

export async function scanImport(user: CurrentUser, importId: number, input: { layout: PageLayout[]; specPages?: (CatalogPage & { page: number })[]; specs?: Extracted[]; chips: ScannedChip[]; codeSheet: CatalogPage | null }) {
  const row = await importFor(user, importId);
  if (!row.pdfUrl) throw new ValidationError("Upload the catalog first");
  try {
    const lists = await formLists();
    // The details come already read (batch by batch, from readImportSpecs) or, for older pages that
    // send the spec pages themselves, are read here.
    const [found, codes] = await Promise.all([
      input.specs ? Promise.resolve(combine(input.specs)) : input.specPages?.length ? readSpecs(input.specPages, lists) : Promise.resolve([] as Extracted[]),
      input.codeSheet && input.chips.length ? readChipCodes(input.codeSheet, input.chips.length) : Promise.resolve([] as (string | null)[]),
    ]);
    const specs = withSpecs(found);
    // A season on the cover ("AUTUMN WINTER 2026") is the whole catalog's: fabrics without their own get it.
    const seasons = specs.map((f) => f.season).filter((x): x is string => !!x);
    const catalogSeason = seasons.sort((a, b) => seasons.filter((x) => x === b).length - seasons.filter((x) => x === a).length)[0];
    if (catalogSeason) for (const f of specs) if (!f.season) f.season = catalogSeason;
    const named = input.layout.find((p) => p.fabric)?.fabric ?? null;
    const fabricsFound: Extracted[] = specs.length ? specs : [{ nameEn: named, nameAr: null, pages: input.layout.filter((p) => p.role === "cover" || p.role === "specs" || p.role === "fabric_sheet").map((p) => p.page) }];
    // Each fabric starts at its first page; what comes after belongs to it until the next fabric.
    const starts = fabricsFound.map((f, i) => ({ i, at: Math.min(...(f.pages?.length ? f.pages : [i === 0 ? 1 : Infinity])) })).sort((a, b) => a.at - b.at);
    const role = (page: number) => input.layout.find((p) => p.page === page)?.role;
    // A chip or photo on a page that is one whole fabric belongs to the fabric read from that page;
    // elsewhere (colour and model pages) to the fabric whose pages come before it.
    const owner = (page: number) => {
      if (role(page) === "fabric_sheet" || role(page) === "specs") {
        const here = fabricsFound.find((f) => f.pages?.includes(page));
        if (here) return here;
      }
      return fabricsFound[[...starts].reverse().find((s) => s.at <= page)?.i ?? starts[0].i];
    };
    input.chips.forEach((c, k) => {
      const [code, name] = (codes[k] ?? "").split("|");
      const f = owner(c.page);
      f.colors = [...(f.colors ?? []), { code: code || null, name: name || null, hex: c.hex, limited: role(c.page) === "limited_colors", page: c.page, box: c.box }];
      f.pages = [...new Set([...(f.pages ?? []), c.page])];
    });
    for (const p of input.layout) {
      for (const ph of p.photos) {
        const f = owner(p.page);
        f.photos = [...(f.photos ?? []), { page: p.page, box: ph.box, kind: ph.kind === "texture" ? "swatch" : "model" }];
        f.pages = [...new Set([...(f.pages ?? []), p.page])];
      }
    }
    await saveDrafts(row, fabricsFound, lists, row.pageCount ?? input.layout.length, true);
  } catch (err) {
    await db.update(catalogImports).set({ status: "failed", error: err instanceof Error ? err.message : String(err) }).where(eq(catalogImports.id, importId));
    throw err;
  }
  return getImport(user, importId);
}

const nameKey = (x: { nameEn?: string | null; nameAr?: string | null }) => (x.nameEn || x.nameAr || "").trim().toLowerCase();

/** A batch's findings with page numbers counted in the whole PDF. */
function shiftPages(x: Extracted, by: number): Extracted {
  if (!by) return x;
  return {
    ...x,
    pages: x.pages?.map((p) => p + by),
    photos: x.photos?.map((p) => ({ ...p, page: p.page + by })),
    colors: x.colors?.map((c) => (c.page ? { ...c, page: c.page + by } : c)),
  };
}

/**
 * One entry per fabric across batches: an entry without a name continues the fabric before it (a
 * batch can start in the middle of one), and entries with the same name are joined.
 */
function combine(list: Extracted[]) {
  const out: Extracted[] = [];
  const has = (v: unknown) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length);
  for (const x of list) {
    const key = nameKey(x);
    const target = key ? out.find((o) => nameKey(o) === key) : out[out.length - 1];
    if (!target) { out.push({ ...x }); continue; }
    for (const [k, v] of Object.entries(x) as [keyof Extracted, unknown][]) {
      if (!has(v)) continue;
      const cur = target[k] as unknown;
      if (!has(cur)) (target as Record<string, unknown>)[k] = v;
      else if (k === "colors") target.colors = [...target.colors!, ...x.colors!.filter((c) => !target.colors!.some((t) => t.code && t.code === c.code))];
      else if (k === "photos") target.photos = [...target.photos!, ...x.photos!];
      else if (k === "pages" || k === "garments" || k === "fabricTypeGuesses") (target as Record<string, unknown>)[k] = [...new Set([...(cur as unknown[]), ...(v as unknown[])])];
    }
  }
  return out;
}

/** An import with its drafts. */
export async function getImport(user: CurrentUser, importId: number) {
  const row = await importFor(user, importId);
  const drafts = await db.select().from(catalogImportDrafts).where(eq(catalogImportDrafts.importId, importId)).orderBy(asc(catalogImportDrafts.sort));
  const { parts: _parts, extracted: _extracted, meta: _meta, ...rest } = row;
  const prices = row.kind === "price_list" ? await priceListView(row) : { priceList: null, matches: [] };
  return { ...rest, ...prices, drafts: drafts.map((d) => ({ id: d.id, status: d.status, fabricId: d.fabricId, draft: d.data as unknown as ImportDraft })) };
}

/** A supplier's catalog imports, newest first (up to 100: a supplier may send 60 catalogs at once), with how many drafts wait for review. */
export async function listImports(supplierId: number) {
  // The import's id written out in full: inside the sub-select a bare "id" would be the draft's own.
  const count = (status: "draft" | "saved") => sql<number>`(select count(*)::int from catalog_import_drafts d where d.import_id = "catalog_imports"."id" and d.status = ${status}
    ${status === "draft" ? sql`and (d.data->>'updatesFabricId') is null` : sql``})`;
  // Drafts of fabrics the supplier already has: listed apart, not counted as waiting for review.
  const existingCount = sql<number>`(select count(*)::int from catalog_import_drafts d where d.import_id = "catalog_imports"."id" and d.status = 'draft' and (d.data->>'updatesFabricId') is not null)`;
  return db
    .select({
      id: catalogImports.id, fileName: catalogImports.fileName, status: catalogImports.status, pageCount: catalogImports.pageCount, error: catalogImports.error, createdAt: catalogImports.createdAt,
      pendingDrafts: count("draft"), savedDrafts: count("saved"), existingDrafts: existingCount, kind: catalogImports.kind, pagesRead: catalogImports.pagesRead, fileBytes: catalogImports.fileBytes,
      priceListApplied: sql<boolean>`(${catalogImports.meta}->>'appliedAt') is not null`,
      // Uploaded through the queue (they carry a fingerprint): only these are picked up again by it.
      queued: sql<boolean>`${catalogImports.fileHash} is not null`,
    })
    .from(catalogImports)
    .where(eq(catalogImports.supplierId, supplierId))
    .orderBy(desc(catalogImports.id))
    .limit(100);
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

/**
 * What a person must fill in before an imported fabric is saved: none of it is ever guessed. Stock and
 * price may stay empty, as traders rarely share stock counts and prices may be "ask for price".
 */
export function salesProblems(input: FabricInput) {
  const problems: string[] = [];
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

/* ---------- Price lists ---------- */

/** What a price list's reading keeps in catalog_imports.meta. */
type PriceListMeta = { priceList?: ExtractedPriceList };

/** The supplier's fabrics and open catalog drafts a price list row can match, with their current price. */
async function matchTargets(supplierId: number): Promise<MatchTarget[]> {
  const fabricRows = await db
    .select({
      id: fabrics.id, nameAr: fabrics.nameAr, nameEn: fabrics.nameEn, supplierRef: fabrics.supplierRef, gsm: fabrics.gsm, widthCm: fabrics.widthCm, fabricTypeKey: fabrics.fabricTypeKey,
      price: sql<number | null>`(select t.price::float from fabric_offers o join offer_price_tiers t on t.offer_id = o.id where o.fabric_id = "fabrics"."id" and o.kind = 'ready' order by t.min_qty limit 1)`,
    })
    .from(fabrics)
    .where(eq(fabrics.supplierId, supplierId));
  const draftRows = await db
    .select({ id: catalogImportDrafts.id, data: catalogImportDrafts.data })
    .from(catalogImportDrafts)
    .innerJoin(catalogImports, eq(catalogImports.id, catalogImportDrafts.importId))
    .where(and(eq(catalogImports.supplierId, supplierId), eq(catalogImportDrafts.status, "draft")));
  return [
    ...fabricRows.map(({ fabricTypeKey, ...f }) => ({ kind: "fabric" as const, ...f, isTrim: TRIM_TYPES.includes(fabricTypeKey ?? "") })),
    ...draftRows.map((d) => {
      const input = (d.data as unknown as ImportDraft).input;
      return { kind: "draft" as const, id: d.id, nameAr: input.nameAr, nameEn: input.nameEn, supplierRef: input.supplierRef || null, gsm: input.gsm ?? null, widthCm: input.widthCm ?? null, price: input.offer.prices.find((p) => p.price !== null)?.price ?? null, isTrim: TRIM_TYPES.includes(input.fabricTypeKey ?? "") };
    }),
  ];
}

/** Each row's best match among the supplier's fabrics and open drafts (worked out afresh each time). Trims match trims only. */
export async function priceListMatches(supplierId: number, rows: PriceListRow[]) {
  const targets = await matchTargets(supplierId);
  return rows.map((r) => matchRow(r, targets.filter((t) => t.isTrim === r.isAccessory)));
}

/** Two lists read in parts become one: rows in order, columns and footnotes joined. */
function joinPriceLists(a: ExtractedPriceList | undefined, b: ExtractedPriceList): ExtractedPriceList {
  if (!a) return b;
  const byKey = new Map([...a.columns, ...b.columns].map((c) => [c.key, c]));
  return {
    effectiveDate: a.effectiveDate ?? b.effectiveDate,
    currency: a.currency || b.currency,
    unitGuess: a.unitGuess ?? b.unitGuess,
    columns: [...byKey.values()],
    defaultGradeKey: a.defaultGradeKey ?? b.defaultGradeKey,
    vatExcluded: a.vatExcluded ?? b.vatExcluded,
    vatPct: a.vatPct ?? b.vatPct,
    creditSurchargePct: a.creditSurchargePct ?? b.creditSurchargePct,
    colorSurcharges: [...a.colorSurcharges, ...b.colorSurcharges.filter((c) => !a.colorSurcharges.some((x) => x.label === c.label))],
    notes: [...new Set([...a.notes, ...b.notes])],
    rows: [...a.rows, ...b.rows],
  };
}

/** A price list import with what was read and each row's match. */
async function priceListView(row: typeof catalogImports.$inferSelect) {
  const list = (row.meta as PriceListMeta).priceList ?? null;
  return { priceList: list, matches: list ? await priceListMatches(row.supplierId, list.rows) : [] };
}

/**
 * Reads one or two pages of a supplier price list (`first` is the first one's page number) and adds
 * them to what was read; page 1 starts afresh. Saves no price: the team applies them after review.
 */
export async function readPriceListImport(user: CurrentUser, importId: number, pages: (CatalogPage & { page: number })[], batch: { first: number; total: number }) {
  const row = await importFor(user, importId);
  if (!row.pdfUrl) throw new ValidationError("Upload the price list first");
  await db.update(catalogImports).set({ kind: "price_list", status: "reading", error: null }).where(eq(catalogImports.id, importId));
  try {
    const found = await readPriceList(pages, await formLists());
    const before = batch.first === 1 ? undefined : (row.meta as PriceListMeta).priceList;
    const list = joinPriceLists(before, found);
    const done = batch.first + pages.length - 1 >= batch.total;
    await db.update(catalogImports).set({ meta: { priceList: list }, pagesRead: batch.first + pages.length - 1, status: done ? "ready" : "reading" }).where(eq(catalogImports.id, importId));
  } catch (err) {
    await db.update(catalogImports).set({ status: "failed", error: err instanceof Error ? err.message : String(err) }).where(eq(catalogImports.id, importId));
    throw err;
  }
  return getImport(user, importId);
}

export type PriceAction = {
  rowIndex: number;
  action: "update_fabric" | "update_draft" | "create_draft" | "skip";
  targetId?: number | null;
  activePrice: number | null;
};

/** The pricing details kept with a fabric: every grade of its row, the list's terms and where they came from. */
function pricingMetaOf(list: ExtractedPriceList, row: PriceListRow, activeGrade: string, importId: number): PricingMeta {
  return {
    activeGrade,
    grades: row.prices,
    gradeLabels: Object.fromEntries(list.columns.map((c) => [c.key, c.label])),
    colorSurcharges: list.colorSurcharges,
    vatExcluded: list.vatExcluded,
    vatPct: list.vatPct,
    creditSurchargePct: list.creditSurchargePct,
    effectiveDate: list.effectiveDate,
    notes: list.notes,
    sourceImportId: importId,
  };
}

/**
 * Applies a reviewed price list in one go: prices (and every other grade and the list's terms) onto
 * saved fabrics and open drafts, and rows without a fabric become drafts to review like any other.
 * Nothing is published that wasn't already: a new row is a draft, not a fabric.
 */
export async function applyPriceList(user: CurrentUser, importId: number, input: { activeGradeKey: string; actions: PriceAction[] }) {
  const row = await importFor(user, importId);
  const list = (row.meta as PriceListMeta).priceList;
  if (!list) throw new ValidationError("Read the price list first");
  const lists = await formLists();
  const result = { updatedFabrics: [] as number[], updatedDrafts: [] as number[], createdDrafts: [] as number[], skipped: 0, errors: [] as string[] };
  await db.transaction(async (tx) => {
    for (const a of input.actions) {
      const r = list.rows[a.rowIndex];
      if (!r || a.action === "skip") { result.skipped++; continue; }
      const meta = pricingMetaOf(list, r, input.activeGradeKey, importId);
      const price = a.activePrice !== null && a.activePrice > 0 ? a.activePrice : null;
      const label = r.nameAr || r.nameEn || `#${a.rowIndex + 1}`;
      if (a.action === "update_fabric") {
        const [f] = await tx.select({ id: fabrics.id, supplierId: fabrics.supplierId, gsm: fabrics.gsm, widthCm: fabrics.widthCm }).from(fabrics).where(eq(fabrics.id, a.targetId ?? 0));
        if (!f || f.supplierId !== row.supplierId) { result.errors.push(`${label}: that fabric isn't this supplier's`); continue; }
        const [offer] = await tx.select({ id: schema.fabricOffers.id }).from(schema.fabricOffers).where(and(eq(schema.fabricOffers.fabricId, f.id), eq(schema.fabricOffers.kind, "ready"))).limit(1);
        if (!offer) { result.errors.push(`${label}: the fabric has no offer`); continue; }
        const tiers = await tx.select({ minQty: schema.offerPriceTiers.minQty }).from(schema.offerPriceTiers).where(eq(schema.offerPriceTiers.offerId, offer.id)).orderBy(asc(schema.offerPriceTiers.minQty));
        // One price from the list replaces the tiers, at the fabric's own smallest quantity.
        await tx.delete(schema.offerPriceTiers).where(eq(schema.offerPriceTiers.offerId, offer.id));
        await tx.insert(schema.offerPriceTiers).values({ offerId: offer.id, minQty: tiers[0]?.minQty ?? 1, price });
        await tx.update(schema.fabricOffers).set({ pricingMeta: meta, updatedAt: new Date() }).where(eq(schema.fabricOffers.id, offer.id));
        await tx.update(fabrics).set({
          catalogUpdatedAt: new Date(),
          // The list fills a weight or width the fabric doesn't have yet; it never overwrites one.
          ...(f.gsm === null && r.gsm ? { gsm: Math.round(r.gsm) } : {}),
          ...(f.widthCm === null && r.widthCm ? { widthCm: Math.round(r.widthCm) } : {}),
        }).where(eq(fabrics.id, f.id));
        result.updatedFabrics.push(f.id);
      } else if (a.action === "update_draft") {
        const [d] = await tx.select().from(catalogImportDrafts).innerJoin(catalogImports, eq(catalogImports.id, catalogImportDrafts.importId)).where(eq(catalogImportDrafts.id, a.targetId ?? 0));
        if (!d || d.catalog_imports.supplierId !== row.supplierId || d.catalog_import_drafts.status !== "draft") { result.errors.push(`${label}: that draft isn't open for this supplier`); continue; }
        const data = d.catalog_import_drafts.data as unknown as ImportDraft;
        const next: ImportDraft = {
          ...data,
          input: { ...data.input, offer: { ...data.input.offer, prices: [{ minQty: data.input.offer.prices[0]?.minQty ?? 1, price }], pricingMeta: meta as Record<string, unknown> } },
          sources: { ...data.sources, ...(price !== null ? { price: "supplier" as const } : {}) },
          missing: price !== null ? data.missing.filter((m) => m !== "price") : data.missing,
        };
        await tx.update(catalogImportDrafts).set({ data: next as unknown as Record<string, unknown> }).where(eq(catalogImportDrafts.id, d.catalog_import_drafts.id));
        result.updatedDrafts.push(d.catalog_import_drafts.id);
      } else {
        const draft = inferFabric({
          nameAr: r.nameAr, nameEn: r.nameEn, supplierRef: r.supplierRef, compositionText: r.compositionText, fibers: r.fibers,
          gsm: r.gsm, weightOz: r.weightOz, widthCm: r.widthCm, metersPerKg: r.metersPerKg, fabricTypeGuesses: r.fabricTypeGuess ? [r.fabricTypeGuess] : [],
          season: null, pages: [r.page],
        }, lists);
        const unit = list.unitGuess ?? draft.input.offer.unit;
        // A trim row (rib, derby, collars and cuffs) is filed under its trim type, named by the list itself.
        const trimType = r.isAccessory ? trimTypeFromName(`${r.nameAr ?? ""} ${r.nameEn ?? ""}`) : null;
        const created: ImportDraft = {
          ...draft,
          input: {
            ...draft.input,
            ...(trimType ? { fabricTypeKey: trimType, fieldSources: { ...draft.input.fieldSources, fabricTypeKey: "supplier" as const } } : {}),
            offer: { ...draft.input.offer, unit, prices: [{ minQty: 1, price }], pricingMeta: meta as Record<string, unknown> },
          },
          sources: { ...draft.sources, ...(price !== null ? { price: "supplier" as const } : {}), ...(trimType ? { fabricTypeKey: "supplier" as const } : {}) },
          missing: price !== null ? draft.missing.filter((m) => m !== "price") : draft.missing,
          updatesFabricId: null,
        };
        const [{ id }] = await tx.insert(catalogImportDrafts).values({ importId, sort: 1000 + a.rowIndex, data: created as unknown as Record<string, unknown> }).returning({ id: catalogImportDrafts.id });
        result.createdDrafts.push(id);
      }
    }
    // Applied once: the list of uploads stops showing it as waiting for review.
    await tx.update(catalogImports).set({ meta: { ...(row.meta as Record<string, unknown>), appliedAt: new Date().toISOString() } }).where(eq(catalogImports.id, importId));
  });
  return result;
}
