import ExcelJS from "exceljs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { fabricInput, type FabricInput } from "@/lib/catalog-input";
import type { CurrentUser } from "../current-user";
import { ValidationError } from "../errors";
import { getSupplier } from "./catalog";
import { assertCanManage, checkFabricInput, writeFabric } from "./supplier-catalog";

/*
 * Bulk catalog upload from an Excel sheet. One row per fabric, matched to existing fabrics by
 * the supplier's article code: known codes are updated, new codes are added.
 * Upload once to preview (nothing is saved), then again with `commit` to save the valid rows.
 */

const { fabrics, colors, garments, categories, categoryFilters, compositions } = schema;

type Column = { key: string; header: string; required?: boolean; help: string; width?: number };

export const IMPORT_COLUMNS: Column[] = [
  { key: "article_code", header: "article_code", required: true, help: "Supplier's article code. Rows with an existing code update that fabric.", width: 14 },
  { key: "name_en", header: "name_en", required: true, help: "Fabric name in English", width: 26 },
  { key: "name_ar", header: "name_ar", required: true, help: "Fabric name in Arabic", width: 26 },
  { key: "category", header: "category", required: true, help: "Category code (see Lists sheet)", width: 12 },
  { key: "unit", header: "unit", required: true, help: "m or kg", width: 6 },
  { key: "gsm", header: "gsm", help: "Weight in grams per square metre", width: 7 },
  { key: "width_cm", header: "width_cm", help: "Roll width in cm", width: 9 },
  { key: "composition_en", header: "composition_en", help: "e.g. 95% cotton, 5% elastane", width: 26 },
  { key: "composition_ar", header: "composition_ar", help: "e.g. 95% قطن, 5% ليكرا", width: 26 },
  { key: "composition_key", header: "composition_key", help: "Composition group code (see Lists sheet)", width: 14 },
  { key: "shrinkage_pct", header: "shrinkage_pct", help: "Shrinkage after wash, %", width: 12 },
  { key: "sanforized", header: "sanforized", help: "yes / no", width: 10 },
  { key: "moq", header: "moq", help: "Minimum order in the unit above; 0 = none", width: 7 },
  { key: "roll_size", header: "roll_size", help: "Approximate roll size in the unit above", width: 9 },
  { key: "sample_available", header: "sample_available", help: "yes / no", width: 14 },
  { key: "repeat_supply", header: "repeat_supply", required: true, help: "regular / limited / leftover", width: 13 },
  { key: "colors", header: "colors", help: "Comma separated colour codes or names (see Lists sheet)", width: 24 },
  { key: "garments", header: "garments", help: "Comma separated garment codes (see Lists sheet)", width: 20 },
  { key: "price_1_min", header: "price_1_min", required: true, help: "Tier 1 starts at this quantity", width: 11 },
  { key: "price_1", header: "price_1", help: "Tier 1 price per unit (EGP). Empty = ask for price", width: 9 },
  { key: "price_2_min", header: "price_2_min", help: "Tier 2 starts at this quantity", width: 11 },
  { key: "price_2", header: "price_2", help: "Tier 2 price", width: 9 },
  { key: "price_3_min", header: "price_3_min", help: "Tier 3 starts at this quantity", width: 11 },
  { key: "price_3", header: "price_3", help: "Tier 3 price", width: 9 },
  { key: "attributes", header: "attributes", help: "Category details: key=value; many values with | e.g. back=terry; print=screen|dtf; pill=yes", width: 34 },
  { key: "active", header: "active", help: "yes / no (no hides the fabric)", width: 8 },
];

export async function buildTemplate() {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Fabrics", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = IMPORT_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 12 }));
  sheet.getRow(1).font = { bold: true };
  IMPORT_COLUMNS.forEach((c, i) => {
    const cell = sheet.getRow(1).getCell(i + 1);
    cell.note = `${c.required ? "Required. " : ""}${c.help}`;
    if (c.required) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF2FE" } };
  });
  // The example lives on its own sheet so it is never imported by mistake.
  const example = wb.addWorksheet("Example");
  example.columns = sheet.columns.map((c) => ({ header: c.header as string, key: c.key, width: c.width }));
  example.getRow(1).font = { bold: true };
  example.addRow({
    article_code: "SK-500", name_en: "Brushed Fleece 330", name_ar: "ميلتون موبر 330", category: "fleece", unit: "kg",
    gsm: 330, width_cm: 185, composition_en: "80% cotton, 20% polyester", composition_ar: "80% قطن, 20% بوليستر", composition_key: "cvc",
    shrinkage_pct: 4, sanforized: "no", moq: 25, roll_size: 25, sample_available: "yes", repeat_supply: "regular",
    colors: "black, grey, navy", garments: "hoodies", price_1_min: 25, price_1: 235, price_2_min: 125, price_2: 220,
    price_3_min: 250, price_3: 205, attributes: "back=brushed; print=screen|dtf; pill=yes", active: "yes",
  });

  const lists = wb.addWorksheet("Lists");
  const [cats, cols, gars, comps, filters] = await Promise.all([
    db.select().from(categories),
    db.select().from(colors),
    db.select().from(garments),
    db.select().from(compositions),
    db.select().from(categoryFilters),
  ]);
  lists.columns = [{ width: 16 }, { width: 28 }, { width: 6 }, { width: 16 }, { width: 22 }, { width: 6 }, { width: 14 }, { width: 22 }, { width: 6 }, { width: 14 }, { width: 30 }, { width: 6 }, { width: 18 }, { width: 70 }];
  const blocks: [string, string[][]][] = [
    ["Category", cats.map((c) => [c.id, `${c.nameEn} / ${c.nameAr}`])],
    ["Colour", cols.map((c) => [c.key, `${c.nameEn} / ${c.nameAr}`])],
    ["Garment", gars.map((g) => [g.key, `${g.nameEn} / ${g.nameAr}`])],
    ["Composition", comps.map((c) => [c.key, `${c.nameEn} / ${c.nameAr}`])],
    [
      "Attribute",
      filters.map((f) => [
        `${f.categoryId}.${f.key}`,
        f.type === "bool" || f.type === "yesno" ? `${f.labelEn}: yes / no` : `${f.labelEn} (${f.type === "many" ? "one or more" : "one"}): ${f.options.map((o) => o.value).join(", ")}`,
      ]),
    ],
  ];
  blocks.forEach(([title, rows], b) => {
    const col = b * 3 + 1;
    lists.getRow(1).getCell(col).value = `${title} code`;
    lists.getRow(1).getCell(col + 1).value = "Meaning";
    lists.getRow(1).font = { bold: true };
    rows.forEach((r, i) => {
      lists.getRow(i + 2).getCell(col).value = r[0];
      lists.getRow(i + 2).getCell(col + 1).value = r[1];
    });
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export type ImportRowResult = {
  row: number;
  supplierRef: string;
  name: string;
  action: "create" | "update" | "error";
  problems: string[];
};

export type ImportResult = { rows: ImportRowResult[]; created: number; updated: number; failed: number; committed: boolean };

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((t) => t.text).join("").trim();
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("text" in v) return String(v.text).trim();
    if (v instanceof Date) return v.toISOString();
  }
  return String(v).trim();
}

const yes = (s: string, fallback: boolean) => (s ? ["yes", "y", "true", "1", "نعم", "ايوه", "أيوه"].includes(s.toLowerCase()) : fallback);

function num(s: string, label: string, problems: string[]) {
  if (!s) return null;
  const n = Number(s.replace(/,/g, ""));
  if (!Number.isFinite(n)) {
    problems.push(`${label} is not a number`);
    return null;
  }
  return n;
}

type Lookups = {
  colorKey: Map<string, string>;
  garmentKey: Map<string, string>;
  filterTypes: Map<string, "one" | "many" | "bool" | "yesno">;
};

async function loadLookups(): Promise<Lookups> {
  const [cols, gars, filters] = await Promise.all([db.select().from(colors), db.select().from(garments), db.select().from(categoryFilters)]);
  const colorKey = new Map<string, string>();
  for (const c of cols) for (const n of [c.key, c.nameEn, c.nameAr]) colorKey.set(n.toLowerCase(), c.key);
  const garmentKey = new Map<string, string>();
  for (const g of gars) for (const n of [g.key, g.nameEn, g.nameAr]) garmentKey.set(n.toLowerCase(), g.key);
  return { colorKey, garmentKey, filterTypes: new Map(filters.map((f) => [`${f.categoryId}.${f.key}`, f.type])) };
}

/** Converts one sheet row to fabric input; problems are collected instead of thrown. */
function rowToInput(get: (key: string) => string, lk: Lookups, problems: string[]): FabricInput | null {
  const category = get("category").toLowerCase();
  const list = (s: string) => s.split(/[,،]/).map((x) => x.trim()).filter(Boolean);

  const colorKeys = list(get("colors")).map((c) => {
    const key = lk.colorKey.get(c.toLowerCase());
    if (!key) problems.push(`Unknown colour "${c}"`);
    return key ?? c;
  });
  const garmentKeys = list(get("garments")).map((g) => lk.garmentKey.get(g.toLowerCase()) ?? g);

  const attributes: Record<string, string | boolean | string[]> = {};
  for (const pair of get("attributes").split(";").map((p) => p.trim()).filter(Boolean)) {
    const [rawKey, rawValue = ""] = pair.split("=").map((s) => s.trim());
    const type = lk.filterTypes.get(`${category}.${rawKey}`);
    if (!type) {
      problems.push(`"${rawKey}" is not a detail of category "${category}"`);
      continue;
    }
    attributes[rawKey] = type === "bool" || type === "yesno" ? yes(rawValue, false) : type === "many" ? rawValue.split("|").map((v) => v.trim()) : rawValue;
  }

  const prices: { minQty: number; price: number | null }[] = [];
  for (const i of [1, 2, 3]) {
    const min = num(get(`price_${i}_min`), `price_${i}_min`, problems);
    const price = num(get(`price_${i}`), `price_${i}`, problems);
    if (min === null) {
      if (price !== null) problems.push(`price_${i} needs price_${i}_min`);
      continue;
    }
    prices.push({ minQty: min, price });
  }

  const candidate = {
    categoryId: category,
    supplierRef: get("article_code"),
    nameEn: get("name_en"),
    nameAr: get("name_ar"),
    unit: get("unit").toLowerCase(),
    gsm: num(get("gsm"), "gsm", problems),
    widthCm: num(get("width_cm"), "width_cm", problems),
    compositionEn: get("composition_en"),
    compositionAr: get("composition_ar"),
    compositionKey: get("composition_key").toLowerCase() || null,
    shrinkagePct: num(get("shrinkage_pct"), "shrinkage_pct", problems),
    sanforized: yes(get("sanforized"), false),
    moq: num(get("moq"), "moq", problems) ?? 0,
    rollSize: num(get("roll_size"), "roll_size", problems),
    sampleAvailable: yes(get("sample_available"), true),
    repeatSupply: get("repeat_supply").toLowerCase(),
    garments: garmentKeys,
    feels: [],
    attributes,
    colorKeys,
    prices,
    isActive: yes(get("active"), true),
  };
  const parsed = fabricInput.safeParse(candidate);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) problems.push(`${issue.path.join(".") || "row"}: ${issue.message}`);
    return null;
  }
  return parsed.data;
}

export async function importCatalog(user: CurrentUser, supplierId: number, file: ArrayBuffer, commit: boolean): Promise<ImportResult> {
  const supplier = await getSupplier(supplierId);
  assertCanManage(user, supplier);

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(file);
  } catch {
    throw new ValidationError("Could not read the file. Upload an .xlsx file made from the template.");
  }
  const sheet = wb.getWorksheet("Fabrics") ?? wb.worksheets[0];
  if (!sheet) throw new ValidationError("The file has no sheets");

  const headerIndex = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, col) => headerIndex.set(cellText(cell.value).toLowerCase(), col));
  const missing = IMPORT_COLUMNS.filter((c) => c.required && !headerIndex.has(c.header));
  if (missing.length) throw new ValidationError(`Missing columns: ${missing.map((c) => c.header).join(", ")}`);

  const lookups = await loadLookups();
  const existing = await db
    .select({ id: fabrics.id, supplierRef: fabrics.supplierRef })
    .from(fabrics)
    .where(eq(fabrics.supplierId, supplierId));
  const idByRef = new Map(existing.map((f) => [f.supplierRef, f.id]));

  const parsed: { result: ImportRowResult; input: FabricInput | null }[] = [];
  const seenRefs = new Set<string>();
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const get = (key: string) => {
      const col = headerIndex.get(key);
      return col ? cellText(row.getCell(col).value) : "";
    };
    if (IMPORT_COLUMNS.every((c) => !get(c.header))) continue; // blank row

    const problems: string[] = [];
    const input = rowToInput(get, lookups, problems);
    const ref = get("article_code");
    if (ref && seenRefs.has(ref)) problems.push(`Article code "${ref}" appears more than once in the file`);
    seenRefs.add(ref);
    if (input) problems.push(...(await checkFabricInput(input)));
    parsed.push({
      input: problems.length ? null : input,
      result: {
        row: r,
        supplierRef: ref,
        name: get("name_en") || get("name_ar"),
        action: problems.length ? "error" : idByRef.has(ref) ? "update" : "create",
        problems: [...new Set(problems)],
      },
    });
  }
  if (!parsed.length) throw new ValidationError("The sheet has no fabric rows");

  if (commit) {
    await db.transaction(async (tx) => {
      for (const { input } of parsed) {
        if (input) await writeFabric(tx, supplierId, idByRef.get(input.supplierRef) ?? null, input);
      }
    });
  }

  const rows = parsed.map((p) => p.result);
  return {
    rows,
    created: rows.filter((r) => r.action === "create").length,
    updated: rows.filter((r) => r.action === "update").length,
    failed: rows.filter((r) => r.action === "error").length,
    committed: commit,
  };
}
