import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/*
 * Brands and users live on the main Venduo platform. Tables here only keep their
 * platform ids (`*_external_id`), so no users or brands tables exist in this database.
 */

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// Postgres returns numeric as a string; read it as a JS number.
const num = (name: string, precision = 10, scale = 2) =>
  numeric(name, { precision, scale, mode: "number" });

/* ---------- Enums ---------- */

export const supplierType = pgEnum("supplier_type", ["mill", "trader"]);
/** Who runs the supplier account: the Venduo team at first, the supplier's own staff later. */
export const managedBy = pgEnum("managed_by", ["venduo", "supplier"]);
export const fabricUnit = pgEnum("fabric_unit", ["m", "kg"]);
/** Repeat supply, not a stock count: suppliers don't share remaining quantities. */
export const repeatSupply = pgEnum("repeat_supply", ["regular", "limited", "leftover"]);
/** one/many: pick values; bool: a yes checkbox; yesno: any / no / yes. */
export const filterType = pgEnum("filter_type", ["one", "many", "bool", "yesno"]);
export const requestType = pgEnum("request_type", ["sample", "quote", "buy", "reorder"]);
/** Internal status the Venduo team works with. The brand sees a simpler status derived from it. */
export const requestStatus = pgEnum("request_status", [
  "new",
  "contacting_supplier",
  "answered",
  "ordered",
  "shipped",
  "delivered",
  "cancelled",
]);
export const eventKind = pgEnum("event_kind", ["created", "status", "message", "update"]);
export const actorRole = pgEnum("actor_role", ["brand", "venduo", "supplier"]);

/* ---------- Reference data ---------- */

export const categories = pgTable("categories", {
  id: text("id").primaryKey(), // slug, e.g. "denim"
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
  /** Market names shown under the title, e.g. "قطن، بوبلين، تويل". */
  aliasesAr: text("aliases_ar").notNull().default(""),
  image: text("image"),
  /** CSS class of the illustrative swatch, used until real photos exist. */
  swatch: text("swatch"),
  /** Weight bands shown as quick filters: [{key, labelEn, labelAr, min, max, unit}] */
  weightBands: jsonb("weight_bands").$type<WeightBand[]>().notNull().default([]),
  sort: smallint("sort").notNull().default(0),
});

/** Filters specific to one category, e.g. weave for cotton. Fabric values live in `fabrics.attributes`. */
export const categoryFilters = pgTable(
  "category_filters",
  {
    id: serial("id").primaryKey(),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    type: filterType("type").notNull(),
    labelEn: text("label_en").notNull(),
    labelAr: text("label_ar").notNull(),
    /** For "one"/"many": the values. For "bool": a single option labelling the yes checkbox. */
    options: jsonb("options").$type<FilterOption[]>().notNull().default([]),
    /** Short note next to the filter title. */
    noteEn: text("note_en"),
    noteAr: text("note_ar"),
    sort: smallint("sort").notNull().default(0),
  },
  (t) => [uniqueIndex("category_filters_cat_key").on(t.categoryId, t.key)],
);

export const colors = pgTable("colors", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
  /** Any CSS background value: a hex colour or a gradient for prints. */
  swatch: text("swatch").notNull(),
});

/** Composition groups used for filtering, e.g. "CVC 80/20". */
export const compositions = pgTable("compositions", {
  key: text("key").primaryKey(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
});

/** Look-and-feel tags, e.g. "Soft". */
export const feels = pgTable("feels", {
  key: text("key").primaryKey(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
  sort: smallint("sort").notNull().default(0),
});

/** Garments a fabric suits, e.g. hoodies. */
export const garments = pgTable("garments", {
  key: text("key").primaryKey(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
  sort: smallint("sort").notNull().default(0),
});

/* ---------- Suppliers and catalog ---------- */

export const suppliers = pgTable("suppliers", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
  type: supplierType("type").notNull(),
  areaEn: text("area_en").notNull().default(""),
  areaAr: text("area_ar").notNull().default(""),
  specialtyEn: text("specialty_en").notNull().default(""),
  specialtyAr: text("specialty_ar").notNull().default(""),
  foundedYear: smallint("founded_year"),
  replyHours: smallint("reply_hours"),
  logo: text("logo"),
  /** Checked by the Venduo team. */
  verified: boolean("verified").notNull().default(true),
  managedBy: managedBy("managed_by").notNull().default("venduo"),
  isActive: boolean("is_active").notNull().default(true),
  ...timestamps,
});

export const fabrics = pgTable(
  "fabrics",
  {
    id: serial("id").primaryKey(),
    supplierId: integer("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id),
    /** The supplier's own article code; used to match rows on catalog import. */
    supplierRef: text("supplier_ref").notNull(),
    nameEn: text("name_en").notNull(),
    nameAr: text("name_ar").notNull(),
    unit: fabricUnit("unit").notNull().default("m"),
    gsm: smallint("gsm"),
    widthCm: smallint("width_cm"),
    compositionEn: text("composition_en").notNull().default(""),
    compositionAr: text("composition_ar").notNull().default(""),
    compositionKey: text("composition_key").references(() => compositions.key),
    shrinkagePct: num("shrinkage_pct", 4, 1),
    sanforized: boolean("sanforized").notNull().default(false),
    /** Minimum order in `unit`; 0 means no minimum. */
    moq: num("moq").notNull().default(0),
    /** Approximate roll size in `unit`. */
    rollSize: num("roll_size"),
    sampleAvailable: boolean("sample_available").notNull().default(true),
    repeatSupply: repeatSupply("repeat_supply").notNull().default("regular"),
    garments: text("garments").array().notNull().default(sql`'{}'::text[]`),
    feels: text("feels").array().notNull().default(sql`'{}'::text[]`),
    /** Category-specific values keyed by `category_filters.key`. */
    attributes: jsonb("attributes").$type<Record<string, unknown>>().notNull().default({}),
    /** CSS class of the illustrative swatch, used until real photos exist. */
    swatch: text("swatch"),
    isActive: boolean("is_active").notNull().default(true),
    /** When the supplier last confirmed price and availability. */
    catalogUpdatedAt: timestamp("catalog_updated_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("fabrics_supplier_ref").on(t.supplierId, t.supplierRef),
    index("fabrics_category").on(t.categoryId),
  ],
);

/** Price tiers: the price applies from `min_qty` up to the next tier. A null price means "ask for price". */
export const fabricPrices = pgTable(
  "fabric_prices",
  {
    id: serial("id").primaryKey(),
    fabricId: integer("fabric_id")
      .notNull()
      .references(() => fabrics.id, { onDelete: "cascade" }),
    minQty: num("min_qty").notNull(),
    price: num("price"),
  },
  (t) => [uniqueIndex("fabric_prices_tier").on(t.fabricId, t.minQty)],
);

export const fabricColors = pgTable(
  "fabric_colors",
  {
    fabricId: integer("fabric_id")
      .notNull()
      .references(() => fabrics.id, { onDelete: "cascade" }),
    colorId: integer("color_id")
      .notNull()
      .references(() => colors.id),
  },
  (t) => [primaryKey({ columns: [t.fabricId, t.colorId] })],
);

export const fabricMedia = pgTable("fabric_media", {
  id: serial("id").primaryKey(),
  fabricId: integer("fabric_id")
    .notNull()
    .references(() => fabrics.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  kind: text("kind").notNull().default("image"),
  sort: smallint("sort").notNull().default(0),
});

/* ---------- Brand library ---------- */

export const collections = pgTable(
  "collections",
  {
    id: serial("id").primaryKey(),
    brandExternalId: text("brand_external_id").notNull(),
    name: text("name").notNull(),
    createdAt: timestamps.createdAt,
  },
  (t) => [uniqueIndex("collections_brand_name").on(t.brandExternalId, t.name)],
);

export const savedFabrics = pgTable(
  "saved_fabrics",
  {
    id: serial("id").primaryKey(),
    brandExternalId: text("brand_external_id").notNull(),
    fabricId: integer("fabric_id")
      .notNull()
      .references(() => fabrics.id, { onDelete: "cascade" }),
    collectionId: integer("collection_id").references(() => collections.id, { onDelete: "set null" }),
    createdAt: timestamps.createdAt,
  },
  (t) => [uniqueIndex("saved_fabrics_brand_fabric").on(t.brandExternalId, t.fabricId)],
);

/* ---------- Requests ---------- */

/** A brand's request for one supplier. Venduo handles it with the supplier; the supplier ships to the brand. */
export const requests = pgTable(
  "requests",
  {
    id: serial("id").primaryKey(),
    brandExternalId: text("brand_external_id").notNull(),
    createdByExternalId: text("created_by_external_id").notNull(),
    supplierId: integer("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    type: requestType("type").notNull(),
    status: requestStatus("status").notNull().default("new"),
    quantity: num("quantity"),
    neededBy: date("needed_by"),
    sampleSize: text("sample_size"),
    deliveryAddress: text("delivery_address").notNull().default(""),
    note: text("note").notNull().default(""),
    /** Price per unit given back to the brand. */
    quotedPrice: num("quoted_price"),
    quoteValidUntil: date("quote_valid_until"),
    trackingNumber: text("tracking_number"),
    /** The price request this purchase follows, or the purchase being repeated. */
    sourceRequestId: integer("source_request_id"),
    ...timestamps,
  },
  (t) => [index("requests_brand").on(t.brandExternalId), index("requests_status").on(t.status)],
);

export const requestItems = pgTable("request_items", {
  id: serial("id").primaryKey(),
  requestId: integer("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  fabricId: integer("fabric_id")
    .notNull()
    .references(() => fabrics.id),
  colorId: integer("color_id").references(() => colors.id),
});

/** Timeline of a request. Rows with `visible_to_brand = false` are for the Venduo team only. */
export const requestEvents = pgTable(
  "request_events",
  {
    id: serial("id").primaryKey(),
    requestId: integer("request_id")
      .notNull()
      .references(() => requests.id, { onDelete: "cascade" }),
    kind: eventKind("kind").notNull(),
    status: requestStatus("status"),
    body: text("body").notNull().default(""),
    /** For "update" events: the values that changed, rendered in the reader's language. */
    details: jsonb("details").$type<RequestEventDetails>(),
    visibleToBrand: boolean("visible_to_brand").notNull().default(false),
    authorRole: actorRole("author_role").notNull(),
    authorExternalId: text("author_external_id").notNull(),
    createdAt: timestamps.createdAt,
  },
  (t) => [index("request_events_request").on(t.requestId)],
);

/* ---------- External API access ---------- */

export const apiKeyMode = pgEnum("api_key_mode", ["test", "live"]);

/**
 * Keys for other systems calling the public API (e.g. the development center). Only a hash of the
 * key is stored; the full key is shown once when it is created.
 */
export const apiKeys = pgTable("api_keys", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  mode: apiKeyMode("mode").notNull(),
  /** First characters of the key, to recognise it in lists. */
  prefix: text("prefix").notNull(),
  hash: text("hash").notNull().unique(),
  createdByExternalId: text("created_by_external_id").notNull(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamps.createdAt,
});

/* ---------- JSON shapes ---------- */

export type WeightBand = {
  key: string;
  labelEn: string;
  labelAr: string;
  min: number | null;
  max: number | null;
  unit: "gsm" | "oz";
};

export type FilterOption = { value: string; labelEn: string; labelAr: string; hintEn?: string; hintAr?: string };

export type RequestEventDetails = { quotedPrice?: number | null; quoteValidUntil?: string | null; trackingNumber?: string | null };
