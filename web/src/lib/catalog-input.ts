import { z } from "zod";
import { TRIM_TYPES } from "./trims";

/* Input shapes for adding and editing suppliers and fabrics, shared by the API, forms and Excel import. */

const optionalNumber = z.number().finite().nonnegative().nullable().optional();

/** A link-safe form of a name: lowercase English letters, numbers and single dashes. */
export function slugify(s: string) {
  return s.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "");
}

export const supplierInput = z.object({
  // Typed freely ("Alwan Textiles") and kept as an address part ("alwan-textiles").
  slug: z.string().transform(slugify).pipe(z.string().min(2, "Use at least two English letters or numbers")),
  nameEn: z.string().trim().min(1),
  nameAr: z.string().trim().min(1),
  type: z.enum(["mill", "trader"]),
  areaEn: z.string().trim().default(""),
  areaAr: z.string().trim().default(""),
  specialtyEn: z.string().trim().default(""),
  specialtyAr: z.string().trim().default(""),
  foundedYear: z.number().int().min(1800).max(2100).nullable().optional(),
  replyHours: z.number().int().min(0).max(240).nullable().optional(),
  logo: z.string().trim().nullable().optional(),
  managedBy: z.enum(["venduo", "supplier"]).default("venduo"),
  isActive: z.boolean().default(true),
});
export type SupplierInput = z.infer<typeof supplierInput>;

export const priceTierInput = z.object({
  minQty: z.number().finite().nonnegative(),
  /** null = "ask for price" at this quantity. */
  price: z.number().finite().positive().nullable(),
});

const nullableKey = z.string().trim().min(1).nullable().optional();

export const fiberShareInput = z.object({
  fiber: z.string().min(1),
  pct: z.number().finite().positive().max(100),
  recycled: z.boolean().default(false),
});

/** How the fabric is sold today: its one "ready" offer. */
export const offerInput = z
  .object({
    /** Set by the supplier: per metre, per kilo or per roll. */
    unit: z.enum(["m", "kg", "roll"]),
    /** What one roll holds, and in which unit. */
    rollSize: optionalNumber,
    rollSizeUnit: z.enum(["m", "kg"]).nullable().optional(),
    /** In `unit`; 0 means no minimum. */
    moq: z.number().finite().nonnegative().default(0),
    leadDaysMin: z.number().int().min(0).max(365).nullable().optional(),
    leadDaysMax: z.number().int().min(0).max(365).nullable().optional(),
    repeatSupply: z.enum(["regular", "limited", "leftover"]),
    customColor: z.boolean().default(false),
    customColorMoq: optionalNumber,
    /** On hand now, in `unit`. Null = not given. */
    stockQty: optionalNumber,
    availability: z.enum(["in_stock", "made_to_order", "out_of_stock"]).nullable().optional(),
    /** From a supplier price list: every grade, surcharges, terms (see PricingMeta in db/schema). */
    pricingMeta: z.record(z.string(), z.unknown()).optional(),
    prices: z
      .array(priceTierInput)
      .min(1, "Add at least one price tier")
      .refine((tiers) => new Set(tiers.map((t) => t.minQty)).size === tiers.length, "Each tier needs a different minimum quantity"),
  })
  .refine((o) => o.unit !== "roll" || (o.rollSize && o.rollSizeUnit), "Selling by the roll needs the roll size and its unit");

export const fabricInput = z.object({
  supplierRef: z.string().trim().min(1),
  nameEn: z.string().trim().min(1),
  nameAr: z.string().trim().min(1),
  fabricTypeKey: z.string().trim().min(1, "Choose the fabric type"),
  /** Only when it differs from the type's usual structure. */
  structureKey: nullableKey,
  gsm: z.number().int().positive().max(2000).nullable().optional(),
  glm: z.number().int().positive().max(5000).nullable().optional(),
  widthCm: z.number().int().positive().max(500).nullable().optional(),
  widthForm: z.enum(["open", "tubular"]).nullable().optional(),
  /** Required, except on a trim (rib, derby, collars and cuffs), whose supplier often confirms it later. */
  fibers: z
    .array(fiberShareInput)
    .default([])
    .refine((list) => !list.length || Math.abs(list.reduce((t, x) => t + x.pct, 0) - 100) <= 0.5, "Composition percentages must add up to 100"),
  /** The supplier's own wording, for display. Written from the shares when left empty. */
  compositionEn: z.string().trim().default(""),
  compositionAr: z.string().trim().default(""),
  /** Null = not stated; read from elastane. */
  stretch: z.enum(["none", "two_way", "four_way"]).nullable().optional(),
  stretchPct: z.number().min(0).max(500).nullable().optional(),
  finishStateKey: nullableKey,
  patternTypeKey: nullableKey,
  patternMethodKey: nullableKey,
  opacity: z.enum(["sheer", "semi_opaque", "opaque"]).nullable().optional(),
  drape: z.enum(["high", "medium", "low"]).nullable().optional(),
  originCountry: nullableKey,
  careInstructions: z.string().trim().nullable().optional(),
  shrinkagePct: z.number().min(0).max(50).nullable().optional(),
  sanforized: z.boolean().default(false),
  colorKeys: z.array(z.string()).default([]),
  /** The supplier's own code for each colour, by colour key, e.g. {black: "7093"}. */
  colorCodes: z.record(z.string(), z.string()).default({}),
  /** Colours the supplier offers as a limited edition, while the fabric itself is restocked. */
  limitedColors: z.array(z.string()).default([]),
  /**
   * The supplier's own colours, one per code (from a catalog): each matched to one of our colours. When
   * given, they are the fabric's colours; colorKeys without a supplier colour are added as plain colours.
   */
  variants: z.array(z.object({
    colorKey: z.string().min(1),
    code: z.string().trim().nullable(),
    name: z.string().trim().nullable().optional(),
    hex: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional(),
    limited: z.boolean().default(false),
  })).default([]),
  /** Season or collection, e.g. "Winter 2027". */
  season: z.string().trim().nullable().optional(),
  /** Where each field came from (supplier, calculated, inferred, confirmed). */
  fieldSources: z.record(z.string(), z.enum(["supplier", "calculated", "inferred", "confirmed"])).default({}),
  /** Garment keys the fabric suits. */
  endUses: z.array(z.string()).default([]),
  performance: z.array(z.string()).default([]),
  /** Rare type-specific details (yarn, wash, sheen…), keyed like the section filters. */
  attributes: z.record(z.string(), z.union([z.string(), z.boolean(), z.array(z.string())])).default({}),
  /** Illustrative swatch style until real photos exist. */
  swatch: z.string().nullable().optional(),
  offer: offerInput,
  /** Sample kinds brands can ask for; none = no samples. */
  samples: z.array(z.enum(["swatch", "hanger", "metre", "yardage"])).default([]),
  isActive: z.boolean().default(true),
}).superRefine((v, ctx) => {
  if (!v.fibers.length && !TRIM_TYPES.includes(v.fabricTypeKey)) ctx.addIssue({ code: "custom", path: ["fibers"], message: "Add the composition" });
});
export type FabricInput = z.infer<typeof fabricInput>;
