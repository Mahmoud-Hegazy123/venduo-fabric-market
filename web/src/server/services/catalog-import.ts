import ExcelJS from "exceljs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { SECTIONS } from "@/db/reference-data";
import { fabricInput, type FabricInput } from "@/lib/catalog-input";
import { parseFibers } from "@/lib/composition";
import { usualShrinkage } from "@/lib/fabric-inference";
import type { CurrentUser } from "../current-user";
import { ValidationError } from "../errors";
import { getSupplier } from "./catalog";
import { assertCanManage, checkFabricInput, writeFabric } from "./supplier-catalog";

/*
 * Bulk catalog upload from an Excel sheet. One row per fabric, matched to existing fabrics by
 * the supplier's article code: known codes are updated, new codes are added.
 * Upload once to preview (nothing is saved), then again with `commit` to save the valid rows.
 */

const { fabrics, colors, garments, fabricTypes, structures, finishStates, patternTypes, patternMethods, performanceProperties, countries } = schema;

type Column = { key: string; header: string; required?: boolean; help: string; width?: number };

export const IMPORT_COLUMNS: Column[] = [
  { key: "article_code", header: "article_code", required: true, help: "Supplier's article code. Rows with an existing code update that fabric.", width: 14 },
  { key: "name_en", header: "name_en", required: true, help: "Fabric name in English", width: 26 },
  { key: "name_ar", header: "name_ar", required: true, help: "Fabric name in Arabic", width: 26 },
  { key: "fabric_type", header: "fabric_type", required: true, help: "Fabric type code or name (see Lists sheet), e.g. melton, poplin, denim", width: 14 },
  { key: "composition", header: "composition", required: true, help: "Fibres with percentages adding up to 100, e.g. 95% cotton, 5% elastane (Arabic works too)", width: 28 },
  { key: "composition_ar", header: "composition_ar", help: "Arabic wording to show; written from the composition when empty", width: 24 },
  { key: "gsm", header: "gsm", help: "Weight in grams per square metre", width: 7 },
  { key: "width_cm", header: "width_cm", help: "Roll width in cm", width: 9 },
  { key: "width_form", header: "width_form", help: "open / tubular (knits)", width: 10 },
  { key: "structure", header: "structure", help: "Only when it differs from the type's usual weave (see Lists sheet)", width: 12 },
  { key: "stretch", header: "stretch", help: "none / two_way / four_way. Empty = worked out from elastane", width: 10 },
  { key: "finish", header: "finish", help: "Finish code (see Lists sheet), e.g. dyed, rfd, printed", width: 10 },
  { key: "pattern", header: "pattern", help: "Pattern code (see Lists sheet), e.g. solid, stripes", width: 10 },
  { key: "pattern_method", header: "pattern_method", help: "How the pattern is made (see Lists sheet)", width: 13 },
  { key: "opacity", header: "opacity", help: "sheer / semi_opaque / opaque", width: 11 },
  { key: "drape", header: "drape", help: "high / medium / low", width: 8 },
  { key: "origin", header: "origin", help: "Country code or name, e.g. EG", width: 8 },
  { key: "care", header: "care", help: "Care instructions", width: 18 },
  { key: "shrinkage_pct", header: "shrinkage_pct", help: "Shrinkage after wash, %. Empty: 5% for 100% cotton, 2% with polyester", width: 12 },
  { key: "sanforized", header: "sanforized", help: "yes / no", width: 10 },
  { key: "colors", header: "colors", help: "Comma separated colour codes or names (see Lists sheet)", width: 24 },
  { key: "garments", header: "garments", help: "What it is good for: comma separated garment codes or names (see Lists sheet)", width: 20 },
  { key: "performance", header: "performance", help: "Comma separated performance codes (see Lists sheet)", width: 20 },
  { key: "unit", header: "unit", required: true, help: "How it is sold: m / kg / roll", width: 6 },
  { key: "roll_size", header: "roll_size", help: "What one roll holds", width: 9 },
  { key: "roll_unit", header: "roll_unit", help: "m / kg; needed when unit is roll", width: 9 },
  { key: "moq", header: "moq", help: "Minimum order in the unit above; 0 = none", width: 7 },
  { key: "lead_days_min", header: "lead_days_min", help: "Days to get it ready, from", width: 12 },
  { key: "lead_days_max", header: "lead_days_max", help: "Days to get it ready, up to", width: 12 },
  { key: "repeat_supply", header: "repeat_supply", required: true, help: "regular / limited / leftover", width: 13 },
  { key: "samples", header: "samples", help: "swatch, hanger, metre, yardage. Empty = swatch, metre, hanger. none = no samples", width: 20 },
  { key: "price_1_min", header: "price_1_min", required: true, help: "Tier 1 starts at this quantity", width: 11 },
  { key: "price_1", header: "price_1", help: "Tier 1 price per unit (EGP). Empty = ask for price", width: 9 },
  { key: "price_2_min", header: "price_2_min", help: "Tier 2 starts at this quantity", width: 11 },
  { key: "price_2", header: "price_2", help: "Tier 2 price", width: 9 },
  { key: "price_3_min", header: "price_3_min", help: "Tier 3 starts at this quantity", width: 11 },
  { key: "price_3", header: "price_3", help: "Tier 3 price", width: 9 },
  { key: "details", header: "details", help: "Type-specific details: key=value; many values with | e.g. yarn=combed; print=screen|dtf (see Lists sheet)", width: 34 },
  { key: "active", header: "active", help: "yes / no (no hides the fabric)", width: 8 },
];

/** Detail keys (stored in `attributes`) each fabric type accepts, from its section's filters. */
const FACET_KEYS = new Set(["type", "structure", "finishState", "stretchy", "stretchKind", "widthForm", "opacity", "drape", "patternType", "perf"]);
function detailFilters(typeKey: string) {
  const section = SECTIONS.find((x) => x.types.includes(typeKey));
  return (section?.filters ?? []).filter((f) => !FACET_KEYS.has(f.key));
}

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
    article_code: "SK-500", name_en: "Brushed Fleece 330", name_ar: "ميلتون موبر 330", fabric_type: "melton",
    composition: "80% cotton, 20% polyester", gsm: 330, width_cm: 185, width_form: "open", finish: "dyed", pattern: "solid",
    shrinkage_pct: 4, sanforized: "no", colors: "black, grey, navy", garments: "hoodies", performance: "anti_pilling",
    unit: "kg", roll_size: 25, roll_unit: "kg", moq: 25, repeat_supply: "regular", samples: "swatch, metre, hanger",
    price_1_min: 25, price_1: 235, price_2_min: 125, price_2: 220, price_3_min: 250, price_3: 205,
    details: "yarn=carded; print=screen|dtf", active: "yes",
  });

  const lists = wb.addWorksheet("Lists");
  const [types, strs, fins, pats, meths, perf, ctry, cols, gars] = await Promise.all([
    db.select().from(fabricTypes).orderBy(fabricTypes.sort),
    db.select().from(structures).orderBy(structures.sort),
    db.select().from(finishStates).orderBy(finishStates.sort),
    db.select().from(patternTypes).orderBy(patternTypes.sort),
    db.select().from(patternMethods).orderBy(patternMethods.sort),
    db.select().from(performanceProperties).orderBy(performanceProperties.sort),
    db.select().from(countries).orderBy(countries.sort),
    db.select().from(colors),
    db.select().from(garments),
  ]);
  const named = (rows: { nameEn: string; nameAr: string }[], key: (r: never) => string) => rows.map((r) => [key(r as never), `${r.nameEn} / ${r.nameAr}`]);
  const blocks: [string, string[][]][] = [
    ["Fabric type", named(types, (r: { key: string }) => r.key)],
    ["Structure", named(strs, (r: { key: string }) => r.key)],
    ["Finish", named(fins, (r: { key: string }) => r.key)],
    ["Pattern", named(pats, (r: { key: string }) => r.key)],
    ["Pattern method", named(meths, (r: { key: string }) => r.key)],
    ["Performance", named(perf, (r: { key: string }) => r.key)],
    ["Country", named(ctry, (r: { code: string }) => r.code)],
    ["Colour", named(cols, (r: { key: string }) => r.key)],
    ["Garment", named(gars, (r: { key: string }) => r.key)],
    [
      "Detail",
      SECTIONS.flatMap((x) =>
        x.filters.filter((f) => !FACET_KEYS.has(f.key)).map((f) => [
          `${f.key} (${x.types.join(", ")})`,
          f.type === "bool" || f.type === "yesno" ? `${f.labelEn}: yes / no` : `${f.labelEn} (${f.type === "many" ? "one or more" : "one"}): ${f.options.map((o) => o.value).join(", ")}`,
        ]),
      ),
    ],
  ];
  lists.columns = blocks.flatMap(() => [{ width: 18 }, { width: 34 }, { width: 4 }]);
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

/** Code or name (English or Arabic, any case) → code, for each list. */
type Lookups = Record<"type" | "structure" | "finish" | "pattern" | "method" | "perf" | "country" | "color" | "garment", Map<string, string>>;

async function loadLookups(): Promise<Lookups> {
  const [types, syn, strs, fins, pats, meths, perf, ctry, cols, gars] = await Promise.all([
    db.select().from(fabricTypes), db.select().from(schema.synonyms), db.select().from(structures), db.select().from(finishStates),
    db.select().from(patternTypes), db.select().from(patternMethods), db.select().from(performanceProperties),
    db.select().from(countries), db.select().from(colors), db.select().from(garments),
  ]);
  const map = (rows: { key?: string; code?: string; nameEn: string; nameAr: string }[], extra: [string, string][] = []) => {
    const m = new Map<string, string>();
    for (const r of rows) { const code = (r.key ?? r.code)!; for (const n of [code, r.nameEn, r.nameAr]) m.set(n.toLowerCase(), code); }
    for (const [term, code] of extra) if (!m.has(term.toLowerCase())) m.set(term.toLowerCase(), code);
    return m;
  };
  return {
    type: map(types, syn.filter((x) => x.entity === "fabric_type").map((x) => [x.term, x.entityKey])),
    structure: map(strs), finish: map(fins), pattern: map(pats), method: map(meths), perf: map(perf),
    country: map(ctry), color: map(cols), garment: map(gars),
  };
}

/** Converts one sheet row to fabric input; problems are collected instead of thrown. */
function rowToInput(get: (key: string) => string, lk: Lookups, problems: string[]): FabricInput | null {
  const list = (s: string) => s.split(/[,،]/).map((x) => x.trim()).filter(Boolean);
  const code = (map: Map<string, string>, value: string, label: string) => {
    if (!value) return null;
    const found = map.get(value.toLowerCase());
    if (!found) problems.push(`Unknown ${label} "${value}"`);
    return found ?? value;
  };
  const codes = (map: Map<string, string>, value: string, label: string) => list(value).map((v) => code(map, v, label)!);
  const lower = (key: string) => get(key).toLowerCase() || null;

  const fabricTypeKey = code(lk.type, get("fabric_type"), "fabric type") ?? "";
  const fibers = parseFibers(get("composition"));
  if (get("composition") && !fibers.length) problems.push("composition: no fibres recognised");

  const attributes: Record<string, string | boolean | string[]> = {};
  const allowed = detailFilters(fabricTypeKey);
  for (const pair of get("details").split(";").map((p) => p.trim()).filter(Boolean)) {
    const [rawKey, rawValue = ""] = pair.split("=").map((s) => s.trim());
    const filter = allowed.find((f) => f.key === rawKey);
    if (!filter) {
      problems.push(`"${rawKey}" is not a detail of fabric type "${fabricTypeKey}"`);
      continue;
    }
    attributes[rawKey] = filter.type === "bool" || filter.type === "yesno" ? yes(rawValue, false) : filter.type === "many" ? rawValue.split("|").map((v) => v.trim()) : rawValue;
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
  const samplesText = get("samples").toLowerCase();
  const samples = !samplesText ? ["swatch", "metre", "hanger"] : samplesText === "none" ? [] : list(samplesText);

  const candidate = {
    supplierRef: get("article_code"),
    nameEn: get("name_en"),
    nameAr: get("name_ar"),
    fabricTypeKey,
    structureKey: code(lk.structure, get("structure"), "structure"),
    gsm: num(get("gsm"), "gsm", problems),
    widthCm: num(get("width_cm"), "width_cm", problems),
    widthForm: lower("width_form"),
    fibers,
    compositionEn: get("composition"),
    compositionAr: get("composition_ar"),
    stretch: lower("stretch"),
    finishStateKey: code(lk.finish, get("finish"), "finish"),
    patternTypeKey: code(lk.pattern, get("pattern"), "pattern"),
    patternMethodKey: code(lk.method, get("pattern_method"), "pattern method"),
    opacity: lower("opacity"),
    drape: lower("drape"),
    originCountry: code(lk.country, get("origin"), "country"),
    careInstructions: get("care") || null,
    // Not given: the usual shrinkage for the composition (5% pure cotton, 2% with polyester).
    shrinkagePct: num(get("shrinkage_pct"), "shrinkage_pct", problems) ?? usualShrinkage(fibers),
    fieldSources: get("shrinkage_pct") || usualShrinkage(fibers) === null ? {} : { shrinkagePct: "inferred" },
    sanforized: yes(get("sanforized"), false),
    colorKeys: codes(lk.color, get("colors"), "colour"),
    endUses: codes(lk.garment, get("garments"), "garment"),
    performance: codes(lk.perf, get("performance"), "performance property"),
    attributes,
    offer: {
      unit: get("unit").toLowerCase(),
      rollSize: num(get("roll_size"), "roll_size", problems),
      rollSizeUnit: lower("roll_unit"),
      moq: num(get("moq"), "moq", problems) ?? 0,
      leadDaysMin: num(get("lead_days_min"), "lead_days_min", problems),
      leadDaysMax: num(get("lead_days_max"), "lead_days_max", problems),
      repeatSupply: get("repeat_supply").toLowerCase(),
      prices,
    },
    samples,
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
