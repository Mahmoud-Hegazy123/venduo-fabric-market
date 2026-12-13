import type { FilterOption, WeightBand } from "@/db/reference-data";
import type { CompositionSummary, FiberShare } from "./composition";

/* The catalog as the brand screens use it: loaded once, then searched and filtered in the browser. */

export type PriceTier = { minQty: number; price: number | null };

export type CatalogFabric = {
  id: number;
  ref: string;
  nameEn: string;
  nameAr: string;
  /** Home page section, from the fabric type. */
  section: string | null;
  sup: string; // supplier slug
  supplierId: number;
  av: "regular" | "limited" | "leftover";
  /** Sale unit of the fabric's ready offer. For "roll", `roll` and `rollUnit` say what a roll holds. */
  unit: "m" | "kg" | "roll";
  gsm: number;
  w: number;
  compEn: string;
  compAr: string;
  p: PriceTier[];
  moq: number;
  roll: number;
  rollUnit: "m" | "kg";
  shr: number;
  sanf: boolean;
  col: string[]; // colour keys
  /** The supplier's own code(s) for each colour, by colour key. */
  colCodes: Record<string, string>;
  /** The colours as the supplier sells them, one per code, each matched to one of ours (`key`). */
  variants: { id: number; key: string; code: string | null; name: string | null; hex: string | null; limited: boolean }[];
  /** Photos of one supplier colour, by variant id: shown when a brand picks it. */
  variantPhotos: Record<number, string[]>;
  sample: boolean;
  prod: string[]; // garment keys
  sw: string;
  /** Real photos for all colours (URLs), the swatch first; empty while only the section illustration exists. */
  photos: string[];
  /** Photos of one colour, by colour key: shown when a brand picks that colour. */
  colorPhotos: Record<string, string[]>;
  /** Which of those photos are generated colour previews (recoloured), to be labelled as approximations. */
  previews: string[];
  /** Photos of the fabric worn or made up, for all colours: shown with every colour. */
  modelPhotos: string[];
  /** Every stored image, for the API: photos, colour chips and generated previews. */
  media: { url: string; kind: string; variantId: number | null; colorKey: string | null; generated: boolean; supplierCode: string | null }[];
  /** On hand now, in `unit`; null = not given. */
  stock: number | null;
  availability: "in_stock" | "made_to_order" | "out_of_stock" | null;
  upd: number; // days since the catalog was updated
  /** Rare type-specific details (yarn, wash, sheen…). */
  attrs: Record<string, unknown>;
  /** What section filters look at (see lib/catalog-facets.ts). */
  facets: Record<string, unknown>;

  /* Catalog v2 classification. */
  fabricType: string | null;
  construction: string | null;
  /** Weave or knit structure: the fabric's own when stated, else its type's usual one. */
  structure: string | null;
  fibers: FiberShare[];
  composition: CompositionSummary;
  /** As stated by the supplier, or worked out from elastane when not stated. */
  stretch: "none" | "two_way" | "four_way";
  stretchStated: boolean;
  finish: string | null;
  patternType: string | null;
  patternMethod: string | null;
  widthForm: "open" | "tubular" | null;
  opacity: "sheer" | "semi_opaque" | "opaque" | null;
  drape: "high" | "medium" | "low" | null;
  origin: string | null;
  performance: string[];
  offerId: number | null;
  leadDays: [number | null, number | null];
  /** The catalog chip of each supplier colour, by variant id: the colour itself when it has no photo. */
  chips: Record<number, string>;
  /** Trims sold with this fabric in its colour (rib, derby, collars and cuffs): their fabric ids. */
  trims: number[];
};

/** A platform reference value with its Arabic and English names. */
export type RefValue = { key: string; nameEn: string; nameAr: string };

export type CatalogFilter = {
  key: string;
  type: "one" | "many" | "bool" | "yesno";
  labelEn: string;
  labelAr: string;
  options: FilterOption[];
  noteEn: string | null;
  noteAr: string | null;
};

/** A home page section: the fabric types it shows, its weight bands and its filters. */
export type CatalogSection = {
  id: string;
  nameEn: string;
  nameAr: string;
  aliasesAr: string;
  image: string | null;
  swatch: string | null;
  types: string[];
  weightBands: WeightBand[];
  filters: CatalogFilter[];
};

export type CatalogSupplier = {
  id: number;
  slug: string;
  nameEn: string;
  nameAr: string;
  type: "mill" | "trader";
  areaEn: string;
  areaAr: string;
  reply: number | null;
  verified: boolean;
  logo: string | null;
};

export type Named = { key: string; nameEn: string; nameAr: string };

export type Catalog = {
  fabrics: CatalogFabric[];
  /** Trims (rib, derby, collars and cuffs) sold with the fabrics above: shown beside them, not browsed. */
  trimFabrics: CatalogFabric[];
  sections: CatalogSection[];
  suppliers: CatalogSupplier[];
  colors: (Named & { id: number; swatch: string; familyKey: string | null })[];
  colorFamilies: (Named & { swatch: string })[];
  garments: Named[];
  synonyms: { words: string[]; type: string; value: string }[];
  /** Fabric ids ordered by completed purchases. */
  popular: number[];

  /* Catalog v2 reference lists. */
  fibers: (RefValue & { class: "natural" | "regenerated" | "synthetic" })[];
  constructions: RefValue[];
  structures: (RefValue & { construction: string })[];
  fabricTypes: (RefValue & { construction: string; structure: string | null })[];
  finishStates: RefValue[];
  patternTypes: RefValue[];
  performanceProperties: RefValue[];
  countries: RefValue[];
  typeSynonyms: { key: string; terms: string[] }[];
};
