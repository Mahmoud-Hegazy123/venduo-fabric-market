import { z } from "zod";

/* Input shapes for adding and editing suppliers and fabrics, shared by the API, forms and Excel import. */

const optionalNumber = z.number().finite().nonnegative().nullable().optional();

export const supplierInput = z.object({
  slug: z.string().trim().regex(/^[a-z0-9-]+$/, "Use lowercase letters, numbers and dashes").min(2),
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

export const fabricInput = z.object({
  categoryId: z.string().min(1),
  supplierRef: z.string().trim().min(1),
  nameEn: z.string().trim().min(1),
  nameAr: z.string().trim().min(1),
  unit: z.enum(["m", "kg"]),
  gsm: z.number().int().positive().max(2000).nullable().optional(),
  widthCm: z.number().int().positive().max(500).nullable().optional(),
  compositionEn: z.string().trim().default(""),
  compositionAr: z.string().trim().default(""),
  compositionKey: z.string().nullable().optional(),
  shrinkagePct: z.number().min(0).max(50).nullable().optional(),
  sanforized: z.boolean().default(false),
  moq: z.number().finite().nonnegative().default(0),
  rollSize: optionalNumber,
  sampleAvailable: z.boolean().default(true),
  repeatSupply: z.enum(["regular", "limited", "leftover"]),
  garments: z.array(z.string()).default([]),
  feels: z.array(z.string()).default([]),
  attributes: z.record(z.string(), z.union([z.string(), z.boolean(), z.array(z.string())])).default({}),
  colorKeys: z.array(z.string()).default([]),
  /** Illustrative swatch style until real photos exist. */
  swatch: z.string().nullable().optional(),
  prices: z
    .array(priceTierInput)
    .min(1, "Add at least one price tier")
    .refine((tiers) => new Set(tiers.map((t) => t.minQty)).size === tiers.length, "Each tier needs a different minimum quantity"),
  isActive: z.boolean().default(true),
});
export type FabricInput = z.infer<typeof fabricInput>;
