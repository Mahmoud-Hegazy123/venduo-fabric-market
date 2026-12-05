import { parseFibers } from "@/lib/composition";
import type { FabricInput } from "@/lib/catalog-input";
import type catalog from "./catalog.json";

/*
 * The demo catalog (catalog.json, carried over from the prototype) describes fabrics the way the
 * prototype did: a category plus category-specific details. This turns one of them into a fabric
 * input for the current catalog. Used by the seed and by the fixed test catalog behind test API keys.
 */

export type PrototypeFabric = (typeof catalog.fabrics)[number];
type Attrs = Record<string, unknown>;

/** Fabric type from the v1 category and its details, e.g. viscose + poplin weave → poplin. */
function fabricTypeFor(f: { categoryId: string }, a: Attrs): string | null {
  const pick = (v: unknown, map: Record<string, string>, fallback: string | null) => (typeof v === "string" && map[v]) || fallback;
  switch (f.categoryId) {
    case "cotton": return pick(a.weave, { poplin: "poplin", oxford: "oxford", twill: "twill", drill: "drill", canvas: "canvas" }, "poplin");
    case "linen": return "linen_weave";
    case "denim": return "denim";
    case "jersey": return pick(a.knit, { single: "single_jersey", interlock: "interlock", pique: "pique" }, "single_jersey");
    case "fleece": return pick(a.back, { brushed: "melton", terry: "french_terry" }, "melton");
    case "rib": return "rib";
    case "viscose": return pick(a.weave, { challis: "viscose_challis", crepe: "crepe", poplin: "poplin", twill: "twill" }, "viscose_challis");
    case "crepe": return pick(a.ftype, { crepe: "crepe", chiffon: "chiffon", georgette: "chiffon", satin: "satin", nida: "nida" }, "crepe");
    case "sport": return pick(a.sknit, { mesh: "mesh", scuba: "scuba", interlock: "interlock", birdeye: "performance_knit" }, "performance_knit");
    case "suiting": return pick(a.sweave, { gabardine: "gabardine" }, "suiting");
    default: return null;
  }
}

function specFor(f: { nameEn: string; attributes: unknown }, colorKeys: string[]) {
  const a = f.attributes as Attrs;
  const printed = a.pattern === "print" || a.printm === "digital" || a.printm === "rotary" || colorKeys.includes("print");
  const finish = a.pfd === true ? "rfd" : printed ? "printed" : /optic white/i.test(f.nameEn) ? "optic_white" : "dyed";
  const stretch =
    a.stretch === "rigid" ? "none"
    : a.stretch === "comfort" || a.stretch === "super" ? "two_way"
    : a.sstretch === "four" ? "four_way"
    : a.sstretch === "two" || a.elas === true ? "two_way"
    : null; // not stated: read as derived from elastane
  return {
    // Suitings state their weave; other v1 details don't change the type's usual structure.
    structureKey: ({ herringbone: "herringbone", plain: "plain" } as const)[a.sweave as "plain"] ?? null,
    widthForm: a.form === "open" || a.form === "tubular" ? (a.form as "open" | "tubular") : null,
    stretch: stretch as "none" | "two_way" | "four_way" | null,
    finishStateKey: finish,
    patternTypeKey: printed ? "other_print" : "solid",
    patternMethodKey: printed ? (a.printm === "digital" ? "digital_print" : a.printm === "rotary" ? "rotary_print" : "printed") : null,
    opacity: ({ sheer: "sheer", semi: "semi_opaque", opaque: "opaque" } as const)[a.opacity as "sheer"] ?? null,
    drape: ({ high: "high", med: "medium" } as const)[a.drape as "high"] ?? null,
  };
}

function performanceFor(a: Attrs) {
  const out = new Set<string>();
  const func: Record<string, string> = { wick: "moisture_wicking", quick: "quick_dry", uv: "uv_protection", odor: "anti_odor" };
  for (const v of (a.func as string[]) ?? []) if (func[v]) out.add(func[v]);
  if (a.repel === true) out.add("water_repellent");
  if (a.wrinkle === true) out.add("wrinkle_resistant");
  if (a.pill === true) out.add("anti_pilling");
  return [...out];
}

/** A prototype fabric as a fabric input. */
export function prototypeFabricInput(f: PrototypeFabric): FabricInput {
  const a = f.attributes as Attrs;
  const fibers = parseFibers(f.compositionEn);
  if (a.recyc === true) fibers.filter((s) => s.fiber === "polyester").forEach((s) => { s.recycled = true; });
  const spec = specFor(f, f.colors);
  // Details now held in their own fields are left out of the attributes.
  const { weave: _w, knit: _k, ftype: _f, sknit: _s, back: _b, sweave: _sw, form: _fo, opacity: _o, drape: _d, func: _fu, repel: _r, wrinkle: _wr, pill: _p, pfd: _pf, recyc: _re, pattern: _pa, printm: _pm, ...rest } = a;
  return {
    supplierRef: f.supplierRef,
    nameEn: f.nameEn,
    nameAr: f.nameAr,
    fabricTypeKey: fabricTypeFor({ categoryId: f.category }, a) ?? "poplin",
    gsm: f.gsm,
    widthCm: f.widthCm,
    fibers,
    compositionEn: f.compositionEn,
    compositionAr: f.compositionAr,
    ...spec,
    shrinkagePct: f.shrinkagePct,
    sanforized: f.sanforized,
    colorKeys: f.colors,
    colorCodes: {},
    limitedColors: [], variants: [],
    fieldSources: {},
    endUses: f.garments,
    performance: performanceFor(a),
    attributes: rest as FabricInput["attributes"],
    swatch: f.swatch,
    offer: {
      unit: f.unit as "m" | "kg",
      rollSize: f.rollSize,
      rollSizeUnit: f.unit as "m" | "kg",
      moq: f.moq,
      repeatSupply: f.repeatSupply as "regular" | "limited" | "leftover",
      customColor: false,
      prices: f.prices,
    },
    samples: f.sampleAvailable ? ["swatch", "metre", "hanger"] : [],
    isActive: true,
  };
}
