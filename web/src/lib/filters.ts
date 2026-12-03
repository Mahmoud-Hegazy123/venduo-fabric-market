import { z } from "zod";

/*
 * Fabric filters, shared by the search API, the results page and the filter sidebar.
 * In URLs they are plain query params, so a results page can be bookmarked or shared.
 */

export const SORTS = ["relevance", "price_asc", "price_desc"] as const;
export const SUPPLY = ["regular", "limited", "leftover"] as const;
export const FIBERS = ["cotton", "polyester", "elastane", "viscose", "linen", "wool"] as const;

export type FabricFilters = {
  q?: string;
  /** Home page section, e.g. "fleece". */
  section?: string;
  fabricTypes?: string[];
  suppliers?: string[];
  supplierType?: "mill" | "trader";
  garment?: string;
  colors?: string[];
  supply?: (typeof SUPPLY)[number][];
  fibers?: (typeof FIBERS)[number][];
  /** From search text only: "قطن 50%" → {fiber: "cotton", min: 50}; "قطن" → {fiber: "cotton", main: true}. */
  fiberShares?: { fiber: string; min?: number; main?: boolean }[];
  priceMin?: number;
  priceMax?: number;
  moqMax?: number;
  gsmMin?: number;
  gsmMax?: number;
  widthMin?: number;
  widthMax?: number;
  shrinkageMax?: number;
  sampleOnly?: boolean;
  stretch?: boolean;
  sanforized?: boolean;
  /** From search text: finish states, performance properties, recycled fibre. */
  finishStates?: string[];
  performance?: string[];
  recycled?: boolean;
  /** Type-specific details (`attributes`): key → picked values, or `true` for yes/no ones. */
  attrs?: Record<string, string[] | true>;
  /** Quantity the brand needs, used to show the price at that quantity. */
  quantity?: number;
  sort?: (typeof SORTS)[number];
};

// Query param names for each scalar filter.
const NUM = {
  priceMin: "pmin",
  priceMax: "pmax",
  moqMax: "moq",
  gsmMin: "gmin",
  gsmMax: "gmax",
  widthMin: "wmin",
  widthMax: "wmax",
  shrinkageMax: "shr",
  quantity: "qty",
} as const;
const BOOL = { sampleOnly: "sample", stretch: "stretch", sanforized: "sanf" } as const;
const LIST = { fabricTypes: "type", suppliers: "supplier", colors: "color", supply: "supply", fibers: "fiber" } as const;
const ATTR_PREFIX = "a.";

type ParamSource = URLSearchParams | Record<string, string | string[] | undefined>;

function toSearchParams(src: ParamSource) {
  if (src instanceof URLSearchParams) return src;
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(src)) {
    if (v === undefined) continue;
    for (const item of Array.isArray(v) ? v : [v]) sp.append(k, item);
  }
  return sp;
}

const positive = z.coerce.number().finite().nonnegative();

export function parseFilters(src: ParamSource): FabricFilters {
  const sp = toSearchParams(src);
  const f: FabricFilters = {};
  const str = (k: string) => sp.get(k)?.trim() || undefined;

  f.q = str("q");
  f.section = str("section");
  f.garment = str("garment");
  const stype = str("stype");
  if (stype === "mill" || stype === "trader") f.supplierType = stype;
  const sort = str("sort");
  if (sort && (SORTS as readonly string[]).includes(sort)) f.sort = sort as FabricFilters["sort"];

  for (const [key, param] of Object.entries(NUM)) {
    const raw = str(param);
    const parsed = raw === undefined ? undefined : positive.safeParse(raw);
    if (parsed?.success) f[key as keyof typeof NUM] = parsed.data;
  }
  for (const [key, param] of Object.entries(BOOL)) {
    if (sp.get(param) === "1") f[key as keyof typeof BOOL] = true;
  }
  for (const [key, param] of Object.entries(LIST)) {
    const values = sp.getAll(param).filter(Boolean);
    if (values.length) (f as Record<string, unknown>)[key] = values;
  }
  f.supply = f.supply?.filter((v) => (SUPPLY as readonly string[]).includes(v));
  f.fibers = f.fibers?.filter((v) => (FIBERS as readonly string[]).includes(v));

  const attrs: Record<string, string[] | true> = {};
  for (const [k, v] of sp.entries()) {
    if (!k.startsWith(ATTR_PREFIX) || !v) continue;
    const key = k.slice(ATTR_PREFIX.length);
    if (v === "1" && sp.getAll(k).length === 1) attrs[key] = true;
    else attrs[key] = [...((attrs[key] as string[]) ?? []), v];
  }
  if (Object.keys(attrs).length) f.attrs = attrs;
  return f;
}

export function filtersToParams(f: FabricFilters) {
  const sp = new URLSearchParams();
  if (f.q) sp.set("q", f.q);
  if (f.section) sp.set("section", f.section);
  if (f.garment) sp.set("garment", f.garment);
  if (f.supplierType) sp.set("stype", f.supplierType);
  if (f.sort && f.sort !== "relevance") sp.set("sort", f.sort);
  for (const [key, param] of Object.entries(NUM)) {
    const v = f[key as keyof typeof NUM];
    if (v !== undefined) sp.set(param, String(v));
  }
  for (const [key, param] of Object.entries(BOOL)) if (f[key as keyof typeof BOOL]) sp.set(param, "1");
  for (const [key, param] of Object.entries(LIST)) {
    for (const v of (f[key as keyof typeof LIST] as string[] | undefined) ?? []) sp.append(param, v);
  }
  for (const [key, v] of Object.entries(f.attrs ?? {})) {
    if (v === true) sp.set(ATTR_PREFIX + key, "1");
    else for (const item of v) sp.append(ATTR_PREFIX + key, item);
  }
  return sp;
}

/** Number of filters picked, not counting the scope (search text, section) or sort. */
export function countActiveFilters(f: FabricFilters) {
  const { q: _q, section: _c, sort: _s, quantity: _qty, attrs, ...rest } = f;
  const scalar = Object.values(rest).filter((v) => v !== undefined && !(Array.isArray(v) && !v.length)).length;
  return scalar + Object.keys(attrs ?? {}).length;
}
