import { normalizeFabricName } from "./price-list-match";
import type { FabricInput } from "./catalog-input";
import { parseFibers } from "./composition";

/*
 * Supplier catalogs give little: a name, a composition, a weight, a width, colour codes. This fills
 * in what can be worked out from that, and says for each field where its value came from:
 *   supplier   — read from the catalog
 *   calculated — follows from it for certain (weight per metre, stretch from elastane…)
 *   inferred   — a likely value someone should glance at (opaque, open width, good for hoodies…)
 * and lists what is still missing, to ask the supplier.
 */

export type Source = "supplier" | "calculated" | "inferred" | "confirmed";

/** What was read from a supplier catalog. Every field is optional. */
export type Extracted = {
  nameEn?: string | null;
  nameAr?: string | null;
  supplierRef?: string | null;
  season?: string | null;
  compositionText?: string | null;
  fibers?: { fiber: string; pct: number }[] | null;
  gsm?: number | null;
  /** Weight in ounces (denim catalogs and price lists). */
  weightOz?: number | null;
  widthCm?: number | null;
  /** Shrinkage after washing, %, when the catalog gives it. */
  shrinkagePct?: number | null;
  /** Metres one kilo gives ("المد"). */
  metersPerKg?: number | null;
  /** Each colour chip; page and box (as for photos) say where it is, to cut it out. */
  colors?: { code?: string | null; name?: string | null; group?: string | null; hex?: string | null; limited?: boolean | null; page?: number | null; box?: number[] | null }[] | null;
  /** The pages (1-based) that describe this fabric; covers and company pages are left out. */
  pages?: number[] | null;
  /** Fabric type keys, most likely first. */
  fabricTypeGuesses?: string[] | null;
  /** Garment keys seen in the catalog photos. */
  garments?: string[] | null;
  /** Photos on the pages: page number (1-based), box as [top, left, bottom, right] in thousandths of the page. */
  photos?: { page: number; box: number[]; kind: "swatch" | "model" | "detail" }[] | null;
};

type Ref = { key: string; nameEn: string; nameAr: string };
export type InferenceLists = {
  fabricTypes: (Ref & { construction: string; terms?: string[] })[];
  colors: (Ref & { swatch: string; family?: string | null })[];
  garments: Ref[];
  fibers: Ref[];
};

export type Warning = { key: "compositionTotal" | "meterageMismatch" | "noArticleCode" | "colorUnmatched" | "colorMixedLimited" | "colorMerged" | "typeGuessed"; values?: Record<string, string> };

/**
 * The fabric type a name states ("إنترلوك 200", "سنجل ليكرا", "Pique polo"): the longest type word or
 * synonym found in it, as whole words. Fibre names ("كتان", "viscose") don't count, since a name often
 * lists the composition; two types tied for the longest word is no answer. Null when the name says none.
 */
export function typeFromName(names: (string | null | undefined)[], lists: Pick<InferenceLists, "fabricTypes" | "fibers">): string | null {
  const words = (s: string) => normalizeFabricName(s).split(" ").filter(Boolean);
  const fibreNames = new Set(lists.fibers.flatMap((f) => [f.nameEn, f.nameAr]).map((n) => words(n).join(" ")));
  const text = ` ${names.filter(Boolean).map((n) => words(n!).join(" ")).join(" | ")} `;
  let best: { key: string; len: number } | null = null;
  let tie = false;
  for (const t of lists.fabricTypes) {
    for (const term of new Set([t.nameEn, t.nameAr, ...(t.terms ?? [])])) {
      const w = words(term);
      const phrase = w.join(" ");
      if (!phrase || fibreNames.has(phrase) || !text.includes(` ${phrase} `)) continue;
      const len = phrase.length;
      if (!best || len > best.len) { best = { key: t.key, len }; tie = false; }
      else if (len === best.len && best.key !== t.key) tie = true;
    }
  }
  return best && !tie ? best.key : null;
}

export type Draft = {
  input: FabricInput;
  sources: Record<string, Source>;
  /** Fields still to get from the supplier. */
  missing: string[];
  /** Numbers that don't agree, colours merged… as message keys with values, shown in the user's language. */
  warnings: Warning[];
  typeCandidates: string[];
  /** Garments seen in the catalog photos, and the ones added from the type and weight. */
  uses: { seen: string[]; suggested: string[] };
  /** Where the catalog's photos of this fabric are, to cut them out of the pages. */
  photos: NonNullable<Extracted["photos"]>;
  /** One per supplier colour, before colours are merged into ours: the code, our colour, and where its chip is. */
  swatches: Swatch[];
  /** The pages that describe this fabric. */
  pages: number[];
};

export type Swatch = { code: string | null; name: string | null; hex: string | null; limited: boolean; colorKey: string | null; page: number | null; box: number[] | null };

/**
 * Garments each fabric type suits, by weight: [types, lightest gsm, heaviest gsm, garments].
 * The first rule matching the type and weight applies; a rule without weights matches any weight.
 */
const USES: [string[], number | null, number | null, string[]][] = [
  [["single_jersey", "pique"], null, 220, ["t-shirts", "dresses"]],
  [["single_jersey", "pique"], 221, null, ["t-shirts", "hoodies"]],
  [["interlock"], null, 230, ["t-shirts", "dresses", "sportswear"]],
  [["interlock"], 231, null, ["hoodies", "jackets", "trousers", "dresses"]],
  [["rib"], null, null, ["t-shirts", "hoodies", "dresses"]],
  [["melton", "french_terry", "cashmere_knit"], null, 280, ["hoodies", "trousers", "t-shirts"]],
  [["melton", "french_terry", "cashmere_knit"], 281, null, ["hoodies", "trousers", "jackets"]],
  [["scuba"], null, null, ["jackets", "dresses", "trousers", "sportswear"]],
  [["mesh", "performance_knit"], null, null, ["sportswear", "t-shirts"]],
  [["poplin", "oxford"], null, null, ["shirts", "dresses"]],
  [["twill", "drill", "gabardine"], null, 180, ["shirts", "trousers"]],
  [["twill", "drill", "gabardine"], 181, null, ["trousers", "jackets"]],
  [["canvas"], null, null, ["jackets", "trousers"]],
  [["denim"], null, 240, ["shirts", "dresses", "jackets"]],
  [["denim"], 241, null, ["trousers", "jackets"]],
  [["suiting"], null, null, ["trousers", "jackets"]],
  [["linen_weave"], null, null, ["shirts", "dresses", "trousers"]],
  [["viscose_challis"], null, null, ["dresses", "shirts"]],
  [["crepe"], null, null, ["dresses", "abayas", "shirts"]],
  [["chiffon"], null, null, ["dresses", "abayas"]],
  [["satin"], null, null, ["dresses", "shirts"]],
  [["nida"], null, null, ["abayas", "dresses"]],
];
export function usesFor(type: string, gsm: number | null) {
  const rule = USES.find(([types, lo, hi]) => types.includes(type) && (lo === null || (gsm ?? 0) >= lo) && (hi === null || gsm === null || gsm <= hi));
  return rule?.[3] ?? [];
}
const FLOWY = ["chiffon", "viscose_challis", "satin", "crepe", "nida"];
const STIFF = ["canvas", "denim", "drill", "scuba"];

/** Colour family named in a supplier's colour name or group heading ("Light and Dark Blue colors" → blue). */
const FAMILY_WORDS: [string, RegExp][] = [
  ["white", /off.?white|^white|ابيض|أبيض/i], ["black", /black|اسود|أسود/i], ["grey", /gr[ae]y|رمادي|رصاصي/i],
  ["blue", /blue|navy|indigo|azr|ازرق|أزرق|كحلي|نيلي|سماوي/i], ["green", /green|olive|sage|اخضر|أخضر|زيتي/i],
  ["red", /red|burgundy|wine|maroon|احمر|أحمر|نبيتي/i], ["pink", /pink|rose|وردي|بينك|بمبي/i], ["purple", /purple|lilac|موف|بنفسجي/i],
  ["brown", /brown|camel|taupe|بني|جملي/i], ["beige", /beige|cream|ecru|بيج|كريمي|اوف/i], ["yellow", /yellow|mustard|اصفر|أصفر/i],
  ["orange", /orange|برتقالي/i],
];
/** Families next to each other: a "brown" group often holds creams, a "grey and black" group both. */
const NEAR: Record<string, string[]> = {
  brown: ["brown", "beige"], beige: ["beige", "brown", "white"], white: ["white", "beige"], black: ["black", "grey", "blue"],
  grey: ["grey", "black", "white"], blue: ["blue", "black"], green: ["green"], red: ["red", "purple"], pink: ["pink", "red"],
  purple: ["purple", "red"], yellow: ["yellow", "orange"], orange: ["orange", "yellow"],
};

const hexRgb = (hex: string) => {
  const m = hex.replace("#", "").match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
};
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const familyIn = (text: string | null | undefined) => (text ? FAMILY_WORDS.find(([, re]) => re.test(text))?.[0] : undefined);

/** Our colour for a supplier colour: the nearest swatch, among the families its name or group allow. */
export function matchColor(c: NonNullable<Extracted["colors"]>[number], colors: InferenceLists["colors"]): string | null {
  const family = familyIn(c.name) ?? familyIn(c.group);
  const solid = colors.filter((x) => hexRgb(x.swatch));
  const allowed = family ? solid.filter((x) => NEAR[family]?.includes(x.family ?? "")) : solid;
  const pool = allowed.length ? allowed : solid;
  const rgb = c.hex ? hexRgb(c.hex) : null;
  if (!rgb) return family ? (pool.find((x) => x.family === family)?.key ?? null) : null;
  // The group's own family wins when shades are close: a near-black in a blue group is navy.
  return pool.map((x) => ({ key: x.key, d: dist(rgb, hexRgb(x.swatch)!) + (family && x.family !== family ? 30 : 0) })).sort((a, b) => a.d - b.d)[0]?.key ?? null;
}

/**
 * Usual shrinkage when the supplier doesn't give it: 5% for 100% cotton, 2% when there is polyester.
 * Other compositions are left to ask the supplier.
 */
export function usualShrinkage(fibers: { fiber: string; pct: number }[]): number | null {
  if (fibers.some((f) => f.fiber === "polyester" && f.pct > 0)) return 2;
  if (fibers.length && fibers.every((f) => f.fiber === "cotton")) return 5;
  return null;
}

/** A draft fabric from what a catalog says, with every field's source. */
export function inferFabric(x: Extracted, lists: InferenceLists): Draft {
  const sources: Record<string, Source> = {};
  const warnings: Warning[] = [];
  const missing: string[] = [];
  const set = <T,>(field: string, value: T | null | undefined, source: Source): T | null => {
    if (value === null || value === undefined || value === "") return null;
    sources[field] = source;
    return value;
  };

  // Composition.
  const fibers = (x.fibers?.length ? x.fibers.map((f) => ({ fiber: f.fiber, pct: f.pct, recycled: false })) : parseFibers(x.compositionText ?? ""))
    .filter((f) => lists.fibers.some((l) => l.key === f.fiber));
  if (fibers.length) sources.fibers = "supplier";
  else missing.push("composition");
  const total = fibers.reduce((t, f) => t + f.pct, 0);
  if (fibers.length && Math.abs(total - 100) > 0.5) warnings.push({ key: "compositionTotal", values: { n: String(+total.toFixed(1)) } });

  // Weight, width and "المد": any two give the third; all three are checked against each other.
  let gsm = set("gsm", x.gsm, "supplier");
  // Ounces (per square yard) to grams per square metre.
  if (!gsm && x.weightOz && x.weightOz > 0) gsm = set("gsm", Math.round(x.weightOz * 33.906), "calculated");
  const widthCm = set("widthCm", x.widthCm, "supplier");
  // Meterage written in cm per kilo ("الطول : ١٧٥ سم") instead of metres: no fabric gives 20 m a kilo.
  const mpk = x.metersPerKg ? (x.metersPerKg > 20 ? x.metersPerKg / 100 : x.metersPerKg) : null;
  if (!gsm && mpk && widthCm) gsm = set("gsm", Math.round(1000 / (mpk * (widthCm / 100))), "calculated");
  if (gsm && widthCm && mpk) {
    const expected = 1000 / (gsm * (widthCm / 100));
    if (Math.abs(expected - mpk) / mpk > 0.08) warnings.push({ key: "meterageMismatch", values: { given: String(mpk), expected: expected.toFixed(2) } });
  }
  if (!gsm) missing.push("weight");
  if (!widthCm) missing.push("width");
  const glm = gsm && widthCm ? set("glm", Math.round(gsm * (widthCm / 100)), "calculated") : null;

  // Fabric type: what the name states ("إنترلوك"), else the reader's best guess from the photos, flagged
  // for review (single jersey and interlock look alike in a photo).
  const named = typeFromName([x.nameAr, x.nameEn], lists);
  const guesses = (x.fabricTypeGuesses ?? []).filter((k) => lists.fabricTypes.some((t) => t.key === k));
  const typeCandidates = named ? [named, ...guesses.filter((k) => k !== named)] : guesses;
  const fabricTypeKey = (named ? set("fabricTypeKey", named, "supplier") : set("fabricTypeKey", guesses[0], "inferred")) ?? "";
  if (!fabricTypeKey) missing.push("fabricType");
  else if (!named) warnings.push({ key: "typeGuessed" });
  const construction = lists.fabricTypes.find((t) => t.key === fabricTypeKey)?.construction ?? (mpk ? "knit" : null);
  const knit = construction === "knit";

  // Looks: from the type and the weight.
  const widthForm = knit && widthCm && widthCm >= 150 ? set("widthForm", "open" as const, "inferred") : null;
  const opacity = gsm ? set("opacity", (gsm >= 200 ? "opaque" : gsm < 90 ? "sheer" : "semi_opaque") as "opaque" | "sheer" | "semi_opaque", "inferred") : null;
  const drape = set("drape", (FLOWY.includes(fabricTypeKey) || (gsm && gsm < 130)
    ? "high" : STIFF.includes(fabricTypeKey) || (gsm && gsm >= 280) ? "low" : gsm ? "medium" : null) as "high" | "medium" | "low" | null, "inferred");

  // Colours: our colour for each, keeping the supplier's codes; limited-edition ones marked.
  const colorKeys: string[] = [];
  const colorCodes: Record<string, string> = {};
  const limitedOf = new Map<string, boolean[]>();
  const swatches: Swatch[] = [];
  for (const c of x.colors ?? []) {
    const key = matchColor(c, lists.colors);
    swatches.push({
      code: c.code ?? null, name: c.name ?? null, hex: c.hex && /^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex.toLowerCase() : null, limited: !!c.limited, colorKey: key,
      page: c.page && c.page >= 1 ? c.page : null, box: c.box?.length === 4 ? c.box : null,
    });
    if (!key) { warnings.push({ key: "colorUnmatched", values: { code: String(c.code ?? c.name ?? c.hex) } }); continue; }
    if (!colorKeys.includes(key)) colorKeys.push(key);
    if (c.code) colorCodes[key] = colorCodes[key] ? `${colorCodes[key]}, ${c.code}` : c.code;
    limitedOf.set(key, [...(limitedOf.get(key) ?? []), !!c.limited]);
  }
  // A colour is limited only when every supplier colour behind it is.
  const limitedColors = [...limitedOf].filter(([, l]) => l.every(Boolean)).map(([k]) => k);
  for (const [key, l] of limitedOf) {
    if (l.some(Boolean) && !l.every(Boolean)) warnings.push({ key: "colorMixedLimited", values: { codes: colorCodes[key] } });
    if (l.length > 1) warnings.push({ key: "colorMerged", values: { codes: colorCodes[key] } });
  }
  if (colorKeys.length) sources.colorKeys = "supplier";
  else missing.push("colours");
  const printed = colorKeys.includes("print");
  const finishStateKey = colorKeys.length ? set("finishStateKey", printed ? "printed" : "dyed", "inferred") : null;
  const patternTypeKey = colorKeys.length ? set("patternTypeKey", printed ? "other_print" : "solid", "inferred") : null;

  // What it's good for: what the catalog photos show, plus what its type and weight suit, which a
  // catalog rarely shows in full.
  const known = (g: string) => lists.garments.some((l) => l.key === g);
  const seen = (x.garments ?? []).filter(known);
  const suggested = usesFor(fabricTypeKey, gsm).filter((g) => known(g) && !seen.includes(g));
  const endUses = [...seen, ...suggested];
  if (endUses.length) sources.endUses = suggested.length ? "inferred" : "supplier";

  // Names, code and season.
  const nameEn = x.nameEn || x.nameAr || "";
  const nameAr = x.nameAr || x.nameEn || "";
  if (nameEn) sources.nameEn = sources.nameAr = "supplier";
  let supplierRef = x.supplierRef?.trim() || "";
  if (supplierRef) sources.supplierRef = "supplier";
  else if (nameEn) {
    supplierRef = nameEn.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "") || nameEn;
    sources.supplierRef = "inferred";
    warnings.push({ key: "noArticleCode" });
  }
  const season = set("season", x.season, "supplier");

  // Selling terms are rarely in a catalog: sensible defaults, listed as missing.
  const unit = knit || mpk ? "kg" : "m";
  sources.unit = "inferred";
  missing.push("price", "minimumOrder", "availability", "rollSize");
  const shrinkagePct = set("shrinkagePct", x.shrinkagePct, "supplier") ?? set("shrinkagePct", usualShrinkage(fibers), "inferred");
  if (shrinkagePct === null) missing.push("shrinkage");

  return {
    input: {
      supplierRef, nameEn, nameAr, fabricTypeKey, structureKey: null, gsm, glm, widthCm, widthForm, fibers,
      compositionEn: "", compositionAr: "", stretch: null, stretchPct: null, finishStateKey, patternTypeKey, patternMethodKey: null,
      opacity, drape, originCountry: null, careInstructions: null, shrinkagePct, sanforized: false,
      colorKeys, colorCodes, limitedColors, season,
      // Each supplier colour stays its own colour of the fabric, matched to one of ours.
      variants: swatches.filter((w) => w.colorKey).map((w) => ({ colorKey: w.colorKey!, code: w.code, name: w.name, hex: w.hex, limited: w.limited })), fieldSources: sources, endUses, performance: [], attributes: {}, swatch: null,
      offer: { unit, rollSize: null, rollSizeUnit: null, moq: 0, leadDaysMin: null, leadDaysMax: null, repeatSupply: "regular", customColor: false, customColorMoq: null, stockQty: null, availability: null, prices: [{ minQty: 1, price: null }] },
      samples: ["swatch", "metre", "hanger"],
      isActive: true,
    },
    sources,
    missing,
    warnings,
    typeCandidates,
    uses: { seen, suggested },
    photos: (x.photos ?? []).filter((p) => p.box?.length === 4 && p.page >= 1),
    swatches,
    pages: [...new Set([...(x.pages ?? []), ...(x.photos ?? []).map((p) => p.page)])].filter((n) => n >= 1).sort((a, b) => a - b),
  };
}
