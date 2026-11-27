import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, lte, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import type { FabricFilters } from "@/lib/filters";
import { NotFoundError } from "../errors";
import { parseQuery, type ParsedQuery, type Vocabulary } from "./search-query";

const { fabrics, suppliers, colors, categories, categoryFilters, garments, fabricOffers, offerPriceTiers, fabricVariants } = schema;

/* ---------- Reference data ---------- */

export function listCategories() {
  return db.select().from(categories).orderBy(asc(categories.sort));
}

export async function getCategory(id: string) {
  const [category] = await db.select().from(categories).where(eq(categories.id, id));
  if (!category) throw new NotFoundError("Category");
  const filters = await db
    .select()
    .from(categoryFilters)
    .where(eq(categoryFilters.categoryId, id))
    .orderBy(asc(categoryFilters.sort));
  return { ...category, filters };
}

/** All categories with their specific filters, for catalog forms. */
export async function listCategoriesWithFilters() {
  const [cats, filters] = await Promise.all([listCategories(), db.select().from(categoryFilters).orderBy(asc(categoryFilters.sort))]);
  return cats.map((c) => ({ ...c, filters: filters.filter((f) => f.categoryId === c.id) }));
}

export function listColors() {
  return db.select().from(colors).orderBy(asc(colors.id));
}

export function listCompositions() {
  return db.select().from(schema.compositions).orderBy(asc(schema.compositions.nameEn));
}

export function listGarments() {
  return db.select().from(garments).orderBy(asc(garments.sort));
}

export function listSuppliers(opts: { includeInactive?: boolean } = {}) {
  return db
    .select()
    .from(suppliers)
    .where(opts.includeInactive ? undefined : eq(suppliers.isActive, true))
    .orderBy(asc(suppliers.type), asc(suppliers.nameEn));
}

export async function getSupplier(idOrSlug: number | string) {
  const where = typeof idOrSlug === "number" ? eq(suppliers.id, idOrSlug) : eq(suppliers.slug, idOrSlug);
  const [supplier] = await db.select().from(suppliers).where(where);
  if (!supplier) throw new NotFoundError("Supplier");
  return supplier;
}

/* ---------- Fabric cards ---------- */

export type PriceTier = { minQty: number; price: number | null };

export type FabricCard = {
  id: number;
  nameEn: string;
  nameAr: string;
  categoryId: string;
  image: string | null;
  unit: "m" | "kg" | "roll";
  gsm: number | null;
  widthCm: number | null;
  compositionEn: string;
  compositionAr: string;
  moq: number;
  repeatSupply: "regular" | "limited" | "leftover";
  sampleAvailable: boolean;
  catalogUpdatedAt: Date;
  supplier: { id: number; slug: string; nameEn: string; nameAr: string; type: "mill" | "trader"; logo: string | null };
  colors: { id: number; key: string; nameEn: string; nameAr: string; swatch: string }[];
  prices: PriceTier[];
  /** Price of the first tier; null when the supplier asks to be contacted. */
  fromPrice: number | null;
  /** Price at the requested quantity, when one was given. */
  priceAtQty?: number | null;
};

/** Price per unit at a quantity: the highest tier whose minimum the quantity reaches. */
export function priceAt(prices: PriceTier[], qty: number) {
  const sorted = [...prices].sort((a, b) => a.minQty - b.minQty);
  let tier = sorted[0];
  for (const t of sorted) if (qty >= t.minQty) tier = t;
  return tier?.price ?? null;
}

/*
 * Correlated subqueries spell out table names: inside a select list Drizzle leaves columns
 * unqualified, and an inner "id" would shadow fabrics.id. Prices come from each fabric's
 * active "ready" offer, the way retail brands buy today.
 */

const READY_OFFER = sql`select o.id from fabric_offers o where o.fabric_id = "fabrics"."id" and o.kind = 'ready' and o.is_active order by o.id limit 1`;

/** First-tier price, used to show, filter and sort by price. */
export const fromPriceSql = sql<number | null>`(
  select t.price from offer_price_tiers t where t.offer_id = (${READY_OFFER}) order by t.min_qty asc limit 1
)`.mapWith((v) => (v === null ? null : Number(v)));

const cardColumns = {
  id: fabrics.id,
  nameEn: fabrics.nameEn,
  nameAr: fabrics.nameAr,
  categoryId: fabrics.categoryId,
  image: categories.image,
  unit: fabricOffers.unit,
  gsm: fabrics.gsm,
  widthCm: fabrics.widthCm,
  compositionEn: fabrics.compositionEn,
  compositionAr: fabrics.compositionAr,
  moq: fabricOffers.moq,
  repeatSupply: fabricOffers.repeatSupply,
  sampleAvailable: sql<boolean>`exists (select 1 from sample_options so where so.fabric_id = "fabrics"."id")`,
  offerId: fabricOffers.id,
  catalogUpdatedAt: fabrics.catalogUpdatedAt,
  supplier: {
    id: suppliers.id,
    slug: suppliers.slug,
    nameEn: suppliers.nameEn,
    nameAr: suppliers.nameAr,
    type: suppliers.type,
    logo: suppliers.logo,
  },
};

/** Loads cards for fabrics matching `where`, with colours and price tiers attached. */
async function loadCards(where: SQL | undefined, orderBy: SQL[] = [desc(fabrics.catalogUpdatedAt)], limit?: number) {
  let query = db
    .select(cardColumns)
    .from(fabrics)
    .innerJoin(suppliers, eq(suppliers.id, fabrics.supplierId))
    .innerJoin(categories, eq(categories.id, fabrics.categoryId))
    .innerJoin(fabricOffers, sql`${fabricOffers.id} = (${READY_OFFER})`)
    .where(and(eq(fabrics.isActive, true), eq(suppliers.isActive, true), where))
    .orderBy(...orderBy, asc(fabrics.id))
    .$dynamic();
  if (limit) query = query.limit(limit);
  const rows = await query;
  return (await attachDetails(rows)) as FabricCard[];
}

/** Colours (active variants) and the offer's price tiers for each row. */
async function attachDetails<T extends { id: number; offerId: number | null }>(rows: T[]) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const offerIds = rows.map((r) => r.offerId).filter((x): x is number => x !== null);
  const [colorRows, priceRows] = await Promise.all([
    db
      .select({ fabricId: fabricVariants.fabricId, id: colors.id, key: colors.key, nameEn: colors.nameEn, nameAr: colors.nameAr, swatch: colors.swatch })
      .from(fabricVariants)
      .innerJoin(colors, eq(colors.id, fabricVariants.colorId))
      .where(and(inArray(fabricVariants.fabricId, ids), eq(fabricVariants.isActive, true)))
      .orderBy(asc(colors.id)),
    offerIds.length
      ? db
          .select({ offerId: offerPriceTiers.offerId, minQty: offerPriceTiers.minQty, price: offerPriceTiers.price })
          .from(offerPriceTiers)
          .where(inArray(offerPriceTiers.offerId, offerIds))
          .orderBy(asc(offerPriceTiers.minQty))
      : Promise.resolve([]),
  ]);
  return rows.map((r) => {
    const prices = priceRows.filter((p) => p.offerId === r.offerId).map(({ minQty, price }) => ({ minQty, price }));
    return {
      ...r,
      colors: colorRows.filter((c) => c.fabricId === r.id).map(({ fabricId: _f, ...c }) => c),
      prices,
      fromPrice: prices[0]?.price ?? null,
    };
  });
}

/* ---------- Search ---------- */

function conditionsFor(f: FabricFilters, terms: string[] = []): SQL[] {
  const c: SQL[] = [];
  if (f.category) c.push(eq(fabrics.categoryId, f.category));
  if (f.suppliers?.length) c.push(inArray(suppliers.slug, f.suppliers));
  if (f.supplierType) c.push(eq(suppliers.type, f.supplierType));
  if (f.garment) c.push(sql`${f.garment} = any(${fabrics.garments})`);
  if (f.feels?.length) c.push(sql`${fabrics.feels} && ${sqlTextArray(f.feels)}`);
  if (f.supply?.length) c.push(inArray(fabricOffers.repeatSupply, f.supply));
  if (f.colors?.length) {
    c.push(sql`exists (select 1 from fabric_variants v join colors c on c.id = v.color_id
      where v.fabric_id = "fabrics"."id" and v.is_active and c.key = any(${sqlTextArray(f.colors)}))`);
  }
  for (const share of f.fiberShares ?? []) {
    const shareOf = sql`(select coalesce(sum(ff.pct), 0) from fabric_fibers ff where ff.fabric_id = "fabrics"."id" and ff.fiber_key = ${share.fiber})`;
    if (share.main) {
      c.push(sql`${share.fiber} = (select ff.fiber_key from fabric_fibers ff where ff.fabric_id = "fabrics"."id"
        group by ff.fiber_key order by sum(ff.pct) desc limit 1)`);
    } else c.push(sql`${shareOf} >= ${share.min ?? 0}`);
  }
  for (const fiber of f.fibers ?? []) {
    c.push(sql`exists (select 1 from fabric_fibers ff where ff.fabric_id = "fabrics"."id" and ff.fiber_key = ${fiber})`);
  }
  if (f.priceMin !== undefined) c.push(gte(fromPriceSql, f.priceMin));
  if (f.priceMax !== undefined) {
    // Any tier at or under the limit counts, since larger orders get the lower price.
    c.push(sql`exists (select 1 from offer_price_tiers t where t.offer_id = (${READY_OFFER})
      and t.price is not null and t.price <= ${f.priceMax})`);
  }
  if (f.moqMax !== undefined) c.push(lte(fabricOffers.moq, f.moqMax));
  if (f.gsmMin !== undefined) c.push(gte(fabrics.gsm, f.gsmMin));
  if (f.gsmMax !== undefined) c.push(lte(fabrics.gsm, f.gsmMax));
  if (f.widthMin !== undefined) c.push(gte(fabrics.widthCm, f.widthMin));
  if (f.widthMax !== undefined) c.push(lte(fabrics.widthCm, f.widthMax));
  if (f.shrinkageMax !== undefined) c.push(and(isNotNull(fabrics.shrinkagePct), lte(fabrics.shrinkagePct, f.shrinkageMax))!);
  if (f.sampleOnly) c.push(sql`exists (select 1 from sample_options so where so.fabric_id = "fabrics"."id")`);
  if (f.sanforized) c.push(eq(fabrics.sanforized, true));
  if (f.stretch) {
    // As stated by the supplier, or worked out from elastane when not stated.
    c.push(sql`(${fabrics.stretch} in ('two_way', 'four_way') or (${fabrics.stretch} is null and exists (
      select 1 from fabric_fibers ff where ff.fabric_id = "fabrics"."id" and ff.fiber_key = 'elastane')))`);
  }
  for (const [key, value] of Object.entries(f.attrs ?? {})) {
    if (value === true) c.push(sql`(${fabrics.attributes}->>${key})::boolean is true`);
    else if (value.length) {
      // Matches a single value, or any of the values when the attribute holds a list (e.g. print methods).
      c.push(sql`(${fabrics.attributes}->>${key} in ${value} or ${fabrics.attributes}->${key} ?| ${sqlTextArray(value)})`);
    }
  }
  for (const term of terms) {
    const like = `%${term}%`;
    c.push(
      or(
        ilike(fabrics.nameEn, like),
        ilike(fabrics.nameAr, like),
        ilike(fabrics.compositionEn, like),
        ilike(fabrics.compositionAr, like),
        ilike(fabrics.supplierRef, like),
      )!,
    );
  }
  return c;
}

function sqlTextArray(values: string[]) {
  return sql`array[${sql.join(values.map((v) => sql`${v}`), sql`, `)}]::text[]`;
}

function orderFor(f: FabricFilters): SQL[] {
  switch (f.sort) {
    case "price_asc": return [sql`${fromPriceSql} asc nulls last`];
    case "price_desc": return [sql`${fromPriceSql} desc nulls last`];
    default: return [desc(fabrics.catalogUpdatedAt)];
  }
}

/** Words for the query parser that come from the database, so new suppliers and colours are recognised. */
async function vocabulary(): Promise<Vocabulary> {
  const [cats, sups, cols, gars] = await Promise.all([listCategories(), listSuppliers(), listColors(), listGarments()]);
  return [
    ...cats.map((c) => ({ words: [c.nameEn, c.nameAr], type: "cat", value: c.id })),
    ...sups.map((s) => ({ words: [s.nameEn, s.nameAr], type: "sup", value: s.slug })),
    ...cols.map((c) => ({ words: [c.nameEn, c.nameAr], type: "col", value: c.key })),
    ...gars.map((g) => ({ words: [g.nameEn, g.nameAr], type: "prod", value: g.key })),
  ];
}

export type SearchResult = {
  items: FabricCard[];
  total: number;
  /** What the search text was understood as, when there was one. */
  parsed: ParsedQuery | null;
  /** Filters filled in from the search text that were dropped to find any result. */
  relaxed: string[];
};

export async function searchFabrics(filters: FabricFilters): Promise<SearchResult> {
  const parsed = filters.q ? parseQuery(filters.q, await vocabulary()) : null;
  // Explicit filters win over what was read from the text.
  const merged: FabricFilters = parsed
    ? { ...parsed.filters, ...stripUndefined(filters), attrs: { ...parsed.filters.attrs, ...filters.attrs } }
    : filters;
  if (parsed?.filters.quantity && filters.quantity === undefined) merged.quantity = parsed.filters.quantity;

  let items = await loadCards(and(...conditionsFor(merged, parsed?.terms)), orderFor(merged));
  const relaxed: string[] = [];

  // Nothing found: loosen what came from the text, one step at a time, and say what was dropped.
  if (!items.length && parsed) {
    const steps: [string, (f: FabricFilters) => void][] = [
      ["text", () => {}],
      ["weight", (f) => { delete f.gsmMin; delete f.gsmMax; }],
      ["colour", (f) => { delete f.colors; }],
      ["feel", (f) => { delete f.feels; }],
      ["width", (f) => { delete f.widthMin; delete f.widthMax; }],
      ["price", (f) => { delete f.priceMax; }],
      ["composition", (f) => { delete f.fiberShares; }],
    ];
    const loose = { ...merged };
    for (const [name, drop] of steps) {
      const fromText = name === "text" ? parsed.terms.length > 0 : hasFromText(parsed.filters, name);
      if (!fromText) continue;
      drop(loose);
      relaxed.push(name);
      items = await loadCards(and(...conditionsFor(loose, [])), orderFor(loose));
      if (items.length) break;
    }
  }

  if (merged.quantity) {
    for (const item of items) item.priceAtQty = priceAt(item.prices, merged.quantity);
  }
  return { items, total: items.length, parsed, relaxed: items.length ? relaxed : [] };
}

function hasFromText(f: FabricFilters, name: string) {
  switch (name) {
    case "weight": return f.gsmMin !== undefined || f.gsmMax !== undefined;
    case "colour": return !!f.colors?.length;
    case "feel": return !!f.feels?.length;
    case "width": return f.widthMin !== undefined;
    case "price": return f.priceMax !== undefined;
    case "composition": return !!f.fiberShares?.length;
    default: return false;
  }
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Recently updated fabrics for the home page. */
export function latestFabrics(limit = 8) {
  return loadCards(undefined, [desc(fabrics.catalogUpdatedAt)], limit);
}

/* ---------- Fabric page ---------- */

export async function getFabric(id: number, opts: { includeInactive?: boolean } = {}) {
  const [row] = await db
    .select({ fabric: fabrics, supplier: suppliers, category: categories })
    .from(fabrics)
    .innerJoin(suppliers, eq(suppliers.id, fabrics.supplierId))
    .innerJoin(categories, eq(categories.id, fabrics.categoryId))
    .where(and(eq(fabrics.id, id), opts.includeInactive ? undefined : eq(fabrics.isActive, true)));
  if (!row) throw new NotFoundError("Fabric");
  const [offer] = await db
    .select()
    .from(fabricOffers)
    .where(and(eq(fabricOffers.fabricId, id), eq(fabricOffers.kind, "ready"), eq(fabricOffers.isActive, true)))
    .orderBy(asc(fabricOffers.id))
    .limit(1);
  const [details] = await attachDetails([{ id, offerId: offer?.id ?? null }]);
  const [filters, fiberRows, samples] = await Promise.all([
    db.select().from(categoryFilters).where(eq(categoryFilters.categoryId, row.fabric.categoryId)).orderBy(asc(categoryFilters.sort)),
    db.select().from(schema.fabricFibers).where(eq(schema.fabricFibers.fabricId, id)),
    db.select({ id: schema.sampleOptions.id }).from(schema.sampleOptions).where(eq(schema.sampleOptions.fabricId, id)),
  ]);
  return {
    ...row.fabric,
    // Selling terms come from the ready offer.
    unit: offer?.unit ?? row.fabric.unit,
    moq: offer?.moq ?? row.fabric.moq,
    rollSize: offer?.rollSize ?? row.fabric.rollSize,
    repeatSupply: offer?.repeatSupply ?? row.fabric.repeatSupply,
    sampleAvailable: samples.length > 0,
    offerId: offer?.id ?? null,
    fibers: fiberRows.map((x) => ({ fiber: x.fiberKey, pct: x.pct, recycled: x.recycled })).sort((a, b) => b.pct - a.pct),
    supplier: row.supplier,
    category: { ...row.category, filters },
    colors: details.colors,
    prices: details.prices,
  };
}

export type FabricDetail = Awaited<ReturnType<typeof getFabric>>;

/** Same category, close in weight, from any supplier. */
export async function similarFabrics(fabric: FabricDetail, limit = 8) {
  const gsm = fabric.gsm ?? 0;
  return loadCards(
    and(eq(fabrics.categoryId, fabric.categoryId), sql`${fabrics.id} <> ${fabric.id}`),
    [sql`abs(coalesce(${fabrics.gsm}, 0) - ${gsm}) asc`],
    limit,
  );
}

/** Rib from the same supplier sharing a colour, so cuffs and neckbands can match the body fabric. */
export async function matchingRib(fabric: FabricDetail) {
  if (!["jersey", "fleece", "sport"].includes(fabric.categoryId)) return [];
  const colorIds = fabric.colors.map((c) => c.id);
  if (!colorIds.length) return [];
  return loadCards(
    and(
      eq(fabrics.categoryId, "rib"),
      eq(fabrics.supplierId, fabric.supplierId),
      sql`exists (select 1 from fabric_variants v where v.fabric_id = "fabrics"."id" and v.is_active
        and v.color_id = any(array[${sql.join(colorIds.map((id) => sql`${id}`), sql`, `)}]::int[]))`,
    ),
  );
}

/** Cards for specific fabrics, in the order given (used by compare and the library). */
export async function fabricCards(ids: number[]) {
  if (!ids.length) return [];
  const cards = await loadCards(inArray(fabrics.id, ids));
  return ids.map((id) => cards.find((c) => c.id === id)).filter((c): c is FabricCard => !!c);
}
