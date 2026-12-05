import { z } from "zod";
import { AVL, CatalogIndex, isStretch, norm, parseQuery, testC, unitPrice } from "@/lib/brand/engine";
import type { Catalog, CatalogFabric } from "@/lib/catalog-types";
import { parseComposition } from "@/lib/composition";
import { ValidationError } from "../errors";

/*
 * Fabric suggestions for other systems (the development center sends the fabric a product needs,
 * from its tech pack, and gets back the closest fabrics). Every criterion is optional; fabrics are
 * scored on the ones given, and each result says what matched and what differs.
 */

export const matchInput = z.object({
  /** Fabric type key or keys (see /reference), e.g. "melton" or ["melton", "french_terry"]. A hard filter. */
  fabricType: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]).optional(),
  garment: z.string().optional(),
  /** e.g. "98% cotton, 2% elastane" or "قطن 100%". */
  composition: z.string().optional(),
  gsm: z.number().positive().optional(),
  gsmMin: z.number().positive().optional(),
  gsmMax: z.number().positive().optional(),
  widthCm: z.number().positive().optional(),
  stretch: z.boolean().optional(),
  /** Colour keys or names, English or Arabic. */
  colors: z.array(z.string()).optional(),
  /** Highest acceptable price per unit (EGP), at `quantity` when given. */
  maxPrice: z.number().positive().optional(),
  /** Quantity needed, in the fabric's unit (m or kg). Used for price and minimum order. */
  quantity: z.number().positive().optional(),
  /** Only fabrics the supplier regularly restocks. */
  regularSupplyOnly: z.boolean().optional(),
  /** Free text: fabric name, article code or description. */
  text: z.string().optional(),
  limit: z.number().int().min(1).max(50).default(10),
});
export type MatchInput = z.infer<typeof matchInput>;

export const compareInput = z.object({
  ids: z.array(z.number().int().positive()).min(2).max(4),
  quantity: z.number().positive().optional(),
});

/* ---------- composition ---------- */

// Composition parsing lives in lib/composition so the catalog and this API read it the same way.
export { parseComposition };

/** 1 for the same blend, 0 for nothing in common. */
function compositionSimilarity(a: Record<string, number>, b: Record<string, number>) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  let diff = 0;
  keys.forEach((k) => { diff += Math.abs((a[k] ?? 0) - (b[k] ?? 0)); });
  return Math.max(0, 1 - diff / 200);
}

/* ---------- output shape ---------- */

/** Fibre percentages as a map, e.g. {cotton: 98, elastane: 2}. */
const fiberMap = (f: CatalogFabric) => {
  const out: Record<string, number> = {};
  for (const s of f.fibers) out[s.fiber] = (out[s.fiber] ?? 0) + s.pct;
  return out;
};

type Ref = { key: string; nameEn: string; nameAr: string };
const named = (list: Ref[], key: string | null) => {
  const r = key ? list.find((x) => x.key === key) : undefined;
  return r ? { key: r.key, name: { en: r.nameEn, ar: r.nameAr } } : null;
};

export function fabricOut(idx: CatalogIndex, f: CatalogFabric, origin: string, quantity?: number) {
  const sup = idx.supplier(f.sup);
  const stretchType = f.attrs.stretch ?? null;
  const c = idx.c;
  const section = f.section ? idx.section(f.section) : null;
  const abs = (url: string) => (url.startsWith("http") ? url : `${origin}${url}`);
  return {
    id: f.id,
    code: f.ref,
    name: { en: f.nameEn, ar: f.nameAr },
    fabricType: named(c.fabricTypes, f.fabricType),
    construction: named(c.constructions, f.construction),
    structure: named(c.structures, f.structure),
    composition: {
      text: { en: f.compEn, ar: f.compAr },
      fibers: fiberMap(f),
      shares: f.fibers.map((s) => ({ fiber: s.fiber, pct: s.pct, recycled: s.recycled })),
      mainFiber: f.composition.mainFiber,
      pure: f.composition.pure,
      fiberClass: f.composition.fiberClass,
      elastanePct: f.composition.elastanePct,
      recycledPct: f.composition.recycledPct,
    },
    weightGsm: f.gsm,
    weightOz: f.fabricType === "denim" ? +(f.gsm / 33.906).toFixed(1) : null,
    widthCm: f.w,
    widthForm: f.widthForm,
    stretch: isStretch(f),
    stretchKind: f.stretch,
    stretchStated: f.stretchStated,
    stretchType: typeof stretchType === "string" ? stretchType : null,
    finish: named(c.finishStates, f.finish),
    pattern: named(c.patternTypes, f.patternType),
    opacity: f.opacity,
    drape: f.drape,
    performance: f.performance.map((k) => named(c.performanceProperties, k)).filter((x) => x !== null),
    origin: named(c.countries, f.origin),
    // One entry per colour as the supplier sells it (its code and chip colour), matched to one of ours.
    colors: (f.variants.length ? f.variants : f.col.map((k, i) => ({ id: -i - 1, key: k, code: f.colCodes[k] ?? null, name: null, hex: null, limited: false }))).map((v) => {
      const c = idx.color(v.key);
      const of = f.media.filter((m) => (v.id > 0 ? m.variantId === v.id : m.colorKey === v.key));
      const chip = of.find((m) => m.kind === "chip");
      return {
        key: v.key,
        name: { en: c?.nameEn ?? v.key, ar: c?.nameAr ?? v.key },
        swatch: v.hex ?? c?.swatch ?? null,
        supplierCode: v.code,
        supplierName: v.name,
        limited: v.limited,
        chip: chip ? abs(chip.url) : null,
        photos: of.filter((m) => m.kind !== "chip").map((m) => ({ url: abs(m.url), generated: m.generated })),
      };
    }),
    price: {
      currency: "EGP",
      unit: f.unit,
      from: f.p[0]?.price ?? null,
      atQuantity: quantity ? unitPrice(f, quantity) : null,
      tiers: f.p.map((t) => ({ minQuantity: t.minQty, price: t.price })),
      rollSize: f.roll,
      rollUnit: f.rollUnit,
    },
    availability: {
      repeatSupply: f.av,
      label: { en: AVL[f.av], ar: { regular: "بيتنزل باستمرار", limited: "مش مؤكد هيتنزل تاني", leftover: "دفعة واحدة" }[f.av] },
      status: f.availability,
      stock: f.stock === null ? null : { quantity: f.stock, unit: f.unit },
      note: "Stock as last entered by the supplier. Venduo confirms the quantity with the supplier before an order.",
    },
    minimumOrder: { quantity: f.moq, unit: f.unit },
    leadTimeDays: { min: f.leadDays[0], max: f.leadDays[1] },
    sampleAvailable: f.sample,
    /** Every image. generated = a recoloured preview made from another colour's photo, not a photo of that colour. */
    media: f.media.map((m) => ({ url: abs(m.url), kind: m.kind, colorKey: m.colorKey, generated: m.generated, supplierCode: m.supplierCode })),
    photo: (() => {
      const real = f.photos[0] ?? Object.values(f.colorPhotos)[0]?.[0];
      return real ? { url: abs(real), illustrative: false, generated: f.previews.includes(real) } : { url: section?.image ? `${origin}${section.image}` : null, illustrative: true };
    })(),
    supplier: { name: { en: sup.nameEn, ar: sup.nameAr }, type: sup.type, area: { en: sup.areaEn, ar: sup.areaAr } },
    url: `${origin}/brand/fabrics/${f.id}`,
  };
}

/* ---------- matching ---------- */

type Criterion = { field: string; weight: number; score: (f: CatalogFabric) => number; wanted: unknown; actual: (f: CatalogFabric) => unknown };

export function matchFabrics(catalog: Catalog, input: MatchInput, origin: string) {
  const idx = new CatalogIndex(catalog);
  const ignored: string[] = [];
  const q = input.quantity;

  let pool = catalog.fabrics;
  if (input.fabricType) {
    const types = Array.isArray(input.fabricType) ? input.fabricType : [input.fabricType];
    const unknown = types.filter((t) => !catalog.fabricTypes.some((x) => x.key === t));
    if (unknown.length) throw new ValidationError(`Unknown fabric type "${unknown.join(", ")}". See GET /api/v1/reference for the list.`);
    pool = pool.filter((f) => f.fabricType !== null && types.includes(f.fabricType));
  }
  if (input.regularSupplyOnly) pool = pool.filter((f) => f.av === "regular");

  const criteria: Criterion[] = [];
  if (input.garment) {
    criteria.push({ field: "garment", weight: 1, wanted: input.garment, score: (f) => (f.prod.includes(input.garment!) ? 1 : 0), actual: (f) => f.prod });
  }
  if (input.composition) {
    const want = parseComposition(input.composition);
    if (Object.keys(want).length) {
      criteria.push({ field: "composition", weight: 3, wanted: want, score: (f) => compositionSimilarity(want, fiberMap(f)), actual: (f) => fiberMap(f) });
    } else ignored.push(`composition "${input.composition}" (no known fibre)`);
  }
  if (input.gsm || input.gsmMin || input.gsmMax) {
    const lo = input.gsmMin ?? (input.gsm ? input.gsm : 0);
    const hi = input.gsmMax ?? (input.gsm ? input.gsm : Infinity);
    const ref = input.gsm ?? ((input.gsmMin ?? 0) + (input.gsmMax ?? input.gsmMin ?? 0)) / 2;
    criteria.push({
      field: "weightGsm", weight: 3, wanted: input.gsm ?? { min: input.gsmMin, max: input.gsmMax },
      // Full marks inside the range; drops to 0 at 25% away.
      score: (f) => (f.gsm >= lo && f.gsm <= hi ? 1 : Math.max(0, 1 - Math.min(Math.abs(f.gsm - lo), Math.abs(f.gsm - hi)) / (0.25 * (ref || 1)))),
      actual: (f) => f.gsm,
    });
  }
  if (input.widthCm) {
    criteria.push({ field: "widthCm", weight: 1, wanted: input.widthCm, score: (f) => Math.max(0, 1 - Math.abs(f.w - input.widthCm!) / 20), actual: (f) => f.w });
  }
  if (input.stretch !== undefined) {
    criteria.push({ field: "stretch", weight: 2, wanted: input.stretch, score: (f) => (isStretch(f) === input.stretch ? 1 : 0), actual: (f) => isStretch(f) });
  }
  if (input.colors?.length) {
    const keys = input.colors.map((c) => {
      const n = norm(c);
      const hit = catalog.colors.find((x) => [x.key, x.nameEn, x.nameAr].some((v) => norm(v) === n));
      if (!hit) ignored.push(`colour "${c}"`);
      return hit?.key;
    }).filter((k): k is string => !!k);
    if (keys.length) {
      criteria.push({ field: "colors", weight: 2, wanted: keys, score: (f) => keys.filter((k) => f.col.includes(k)).length / keys.length, actual: (f) => f.col });
    }
  }
  if (input.maxPrice) {
    criteria.push({
      field: "price", weight: 2, wanted: input.maxPrice,
      score: (f) => { const p = unitPrice(f, q ?? 0); return p == null ? 0.3 : p <= input.maxPrice! ? 1 : Math.max(0, 1 - (p - input.maxPrice!) / input.maxPrice!); },
      actual: (f) => unitPrice(f, q ?? 0),
    });
  }
  if (q) {
    criteria.push({ field: "minimumOrder", weight: 1, wanted: q, score: (f) => (f.moq <= q ? 1 : 0), actual: (f) => f.moq });
  }
  if (input.text?.trim()) {
    const conds = parseQuery(idx, input.text).C.filter((c) => c.type === "text" || c.type === "type" || c.type === "section" || c.type === "col" || c.type === "prod");
    if (conds.length) {
      criteria.push({ field: "text", weight: 1, wanted: input.text, score: (f) => conds.filter((c) => testC(idx, f, c, true, q ?? 0)).length / conds.length, actual: () => null });
    }
  }

  const total = criteria.reduce((a, c) => a + c.weight, 0);
  const scored = pool.map((f) => {
    const parts = criteria.map((c) => ({ c, s: c.score(f) }));
    const score = total ? parts.reduce((a, p) => a + p.c.weight * p.s, 0) / total : 1;
    return {
      f,
      score: Math.round(score * 100) / 100,
      matched: parts.filter((p) => p.s >= 0.85).map((p) => p.c.field),
      differences: parts.filter((p) => p.s < 0.85 && p.c.field !== "text").map((p) => ({ field: p.c.field, wanted: p.c.wanted, fabric: p.c.actual(f) })),
    };
  });
  // Ties go to fabrics that are regularly restocked, then the most recently updated.
  const order = { regular: 0, limited: 1, leftover: 2 };
  scored.sort((a, b) => b.score - a.score || order[a.f.av] - order[b.f.av] || a.f.upd - b.f.upd);

  return {
    matches: scored.slice(0, input.limit).map(({ f, ...m }) => ({ ...m, fabric: fabricOut(idx, f, origin, q) })),
    totalConsidered: pool.length,
    ignored,
  };
}

/* ---------- comparison ---------- */

export function compareFabrics(catalog: Catalog, ids: number[], origin: string, quantity?: number) {
  const idx = new CatalogIndex(catalog);
  const missing = ids.filter((id) => !idx.fabric(id));
  if (missing.length) throw new ValidationError(`Unknown fabric id: ${missing.join(", ")}`);
  const list = ids.map((id) => idx.fabric(id)!);
  const out = list.map((f) => fabricOut(idx, f, origin, quantity));
  const sameUnit = new Set(list.map((f) => f.unit)).size === 1;

  /** Index of the single lowest value, or null on a tie or when values can't be ranked. */
  const lowest = (values: (number | null)[]) => {
    const ok = values.filter((v): v is number => v != null);
    if (ok.length < 2) return null;
    const min = Math.min(...ok);
    return values.filter((v) => v === min).length === 1 ? values.indexOf(min) : null;
  };
  const price = (f: CatalogFabric) => unitPrice(f, quantity ?? 0);
  const rows = [
    { field: "price", label: { en: quantity ? `Price at ${quantity}` : "Price from", ar: quantity ? `السعر لـ ${quantity}` : "السعر من" }, values: list.map(price), best: sameUnit ? lowest(list.map(price)) : null, bestMeans: "lowest" },
    { field: "availability", label: { en: "Can I buy it again?", ar: "أقدر أشتريه تاني؟" }, values: list.map((f) => f.av), best: lowest(list.map((f) => ({ regular: 0, limited: 1, leftover: 2 })[f.av])), bestMeans: "most reliable" },
    { field: "minimumOrder", label: { en: "Minimum order", ar: "أقل كمية للشراء" }, values: list.map((f) => f.moq), best: sameUnit ? lowest(list.map((f) => f.moq)) : null, bestMeans: "lowest" },
    { field: "fabricType", label: { en: "Fabric type", ar: "نوع القماش" }, values: list.map((f) => f.fabricType), best: null },
    { field: "composition", label: { en: "Composition", ar: "الخامة" }, values: list.map((f) => f.compEn), best: null },
    { field: "weightGsm", label: { en: "Weight (GSM)", ar: "الوزن (جم/م²)" }, values: list.map((f) => f.gsm), best: null },
    { field: "widthCm", label: { en: "Width (cm)", ar: "العرض (سم)" }, values: list.map((f) => f.w), best: null },
    { field: "stretch", label: { en: "Stretch", ar: "استرتش" }, values: list.map(isStretch), best: null },
    { field: "shrinkagePct", label: { en: "Shrinkage %", ar: "الانكماش %" }, values: list.map((f) => f.shr), best: lowest(list.map((f) => f.shr)), bestMeans: "lowest" },
    { field: "colors", label: { en: "Colours", ar: "الألوان" }, values: list.map((f) => f.col), best: null },
    { field: "supplier", label: { en: "Supplier", ar: "المورد" }, values: list.map((f) => idx.supplier(f.sup).nameEn), best: null },
  ].map((r) => ({ ...r, differs: new Set(r.values.map((v) => JSON.stringify(v))).size > 1 }));

  return { fabrics: out, rows, pricesComparable: sameUnit };
}
