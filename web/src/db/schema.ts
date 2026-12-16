import type { WeightBand } from "./reference-data";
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
  unique,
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

/* Catalog v2: fabrics classified on every axis. See docs/database-old-vs-new.md. */
export const fiberClass = pgEnum("fiber_class", ["natural", "regenerated", "synthetic"]);
/** How the supplier sells: by the metre, by the kilo, or by the roll (roll size given on the offer). */
export const saleUnit = pgEnum("sale_unit", ["m", "kg", "roll"]);
export const availability = pgEnum("availability", ["in_stock", "made_to_order", "out_of_stock"]);
/** "queued": uploaded, waiting its turn to be read. */
export const importStatus = pgEnum("import_status", ["uploading", "queued", "reading", "ready", "failed"]);
export const draftStatus = pgEnum("draft_status", ["draft", "saved", "removed"]);
export const offerKind = pgEnum("offer_kind", ["ready", "made_to_order", "deadstock", "pre_order"]);
export const widthForm = pgEnum("width_form", ["open", "tubular"]);
export const stretchKind = pgEnum("stretch_kind", ["none", "two_way", "four_way"]);
export const opacityLevel = pgEnum("opacity_level", ["sheer", "semi_opaque", "opaque"]);
export const drapeLevel = pgEnum("drape_level", ["high", "medium", "low"]);
export const sampleKind = pgEnum("sample_kind", ["swatch", "hanger", "metre", "yardage"]);
export const synonymEntity = pgEnum("synonym_entity", ["fiber", "fabric_type", "color", "garment", "finish_state", "pattern_type"]);
export const actorRole = pgEnum("actor_role", ["brand", "venduo", "supplier"]);

/* ---------- Reference data ---------- */

export const colors = pgTable("colors", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
  /** Any CSS background value: a hex colour or a gradient for prints. */
  swatch: text("swatch").notNull(),
  familyKey: text("family_key"),
});

/** Garments a fabric suits, e.g. hoodies. */
export const garments = pgTable("garments", {
  key: text("key").primaryKey(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
  sort: smallint("sort").notNull().default(0),
});

/* ---------- Catalog v2 reference lists (managed by the platform, picked by suppliers) ---------- */

const named = {
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
  sort: smallint("sort").notNull().default(0),
};

export const fibers = pgTable("fibers", {
  key: text("key").primaryKey(), // e.g. "cotton"
  ...named,
  class: fiberClass("class").notNull(),
});

export const constructions = pgTable("constructions", {
  key: text("key").primaryKey(), // woven, knit, nonwoven, coated
  ...named,
  /** Unit a new fabric of this construction is sold in unless the supplier says otherwise. */
  defaultUnit: saleUnit("default_unit").notNull(),
});

/** Weave or knit structure, one level below the construction: twill, plain, circular single knit… */
export const structures = pgTable("structures", {
  key: text("key").primaryKey(), // e.g. "twill"
  ...named,
  constructionKey: text("construction_key")
    .notNull()
    .references(() => constructions.key),
});

export const fabricTypes = pgTable("fabric_types", {
  key: text("key").primaryKey(), // e.g. "single_jersey"
  ...named,
  constructionKey: text("construction_key")
    .notNull()
    .references(() => constructions.key),
  /** Usual structure of this type (denim → twill). Null when it varies by supplier. */
  structureKey: text("structure_key").references(() => structures.key),
});

/** Home page sections. Which fabrics a section shows is a rule: the fabric types in section_types. */
export const sections = pgTable("sections", {
  key: text("key").primaryKey(), // e.g. "fleece"
  ...named,
  /** Market names shown under the title, e.g. "ميلتون، موبر، حلقات". */
  aliasesAr: text("aliases_ar").notNull().default(""),
  image: text("image"),
  /** CSS class of the illustrative swatch, used until real photos exist. */
  swatch: text("swatch"),
  /** Weight bands shown as quick filters. */
  weightBands: jsonb("weight_bands").$type<WeightBand[]>().notNull().default([]),
});

export const sectionTypes = pgTable(
  "section_types",
  {
    sectionKey: text("section_key")
      .notNull()
      .references(() => sections.key, { onDelete: "cascade" }),
    fabricTypeKey: text("fabric_type_key")
      .notNull()
      .references(() => fabricTypes.key),
  },
  (t) => [primaryKey({ columns: [t.sectionKey, t.fabricTypeKey] })],
);

export const finishStates = pgTable("finish_states", { key: text("key").primaryKey(), ...named });
export const patternTypes = pgTable("pattern_types", { key: text("key").primaryKey(), ...named });
export const patternMethods = pgTable("pattern_methods", { key: text("key").primaryKey(), ...named });
export const colorFamilies = pgTable("color_families", { key: text("key").primaryKey(), ...named, swatch: text("swatch") });
export const performanceProperties = pgTable("performance_properties", { key: text("key").primaryKey(), ...named });
export const certifications = pgTable("certifications", { key: text("key").primaryKey(), ...named });
export const countries = pgTable("countries", { code: text("code").primaryKey(), ...named }); // ISO 3166-1 alpha-2

/** Other words for reference values, for search: "ميلتون", "fleece" → fabric type "melton". */
export const synonyms = pgTable(
  "synonyms",
  {
    id: serial("id").primaryKey(),
    entity: synonymEntity("entity").notNull(),
    entityKey: text("entity_key").notNull(),
    term: text("term").notNull(),
  },
  (t) => [uniqueIndex("synonyms_entity_term").on(t.entity, t.entityKey, t.term)],
);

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
  countryCode: text("country_code"),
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
    /** The supplier's own article code; used to match rows on catalog import. */
    supplierRef: text("supplier_ref").notNull(),
    nameEn: text("name_en").notNull(),
    nameAr: text("name_ar").notNull(),
    gsm: smallint("gsm"),
    widthCm: smallint("width_cm"),
    /** The composition as the supplier wrote it, for display; the shares are in fabric_fibers. */
    compositionEn: text("composition_en").notNull().default(""),
    compositionAr: text("composition_ar").notNull().default(""),
    shrinkagePct: num("shrinkage_pct", 4, 1),
    sanforized: boolean("sanforized").notNull().default(false),
    /** Rare type-specific details (yarn, wash, sheen…), keyed like the section filters in reference-data. */
    attributes: jsonb("attributes").$type<Record<string, unknown>>().notNull().default({}),
    /** CSS class of the illustrative swatch, used until real photos exist. */
    swatch: text("swatch"),

    /* Catalog v2 specification. Optional fields stay null until known. */
    segment: text("segment").notNull().default("apparel"),
    fabricTypeKey: text("fabric_type_key").references(() => fabricTypes.key),
    /** Only when this fabric's structure differs from its type's usual one; else read from the type. */
    structureKey: text("structure_key").references(() => structures.key),
    /** Grams per linear metre, used for costing woven fabrics. */
    glm: smallint("glm"),
    widthForm: widthForm("width_form"),
    /** Null = not stated by the supplier; read as derived from elastane. */
    stretch: stretchKind("stretch"),
    stretchPct: num("stretch_pct", 5, 1),
    finishStateKey: text("finish_state_key").references(() => finishStates.key),
    patternTypeKey: text("pattern_type_key").references(() => patternTypes.key),
    patternMethodKey: text("pattern_method_key").references(() => patternMethods.key),
    opacity: opacityLevel("opacity"),
    drape: drapeLevel("drape"),
    originCountry: text("origin_country").references(() => countries.code),
    careInstructions: text("care_instructions"),
    /** Season or collection as the supplier names it, e.g. "Winter 2027". */
    season: text("season"),
    /** Where each field's value came from: supplier, calculated, inferred or confirmed (see lib/fabric-inference). */
    fieldSources: jsonb("field_sources").$type<Record<string, "supplier" | "calculated" | "inferred" | "confirmed">>().notNull().default({}),

    isActive: boolean("is_active").notNull().default(true),
    /** When the supplier last confirmed price and availability. */
    catalogUpdatedAt: timestamp("catalog_updated_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("fabrics_supplier_ref").on(t.supplierId, t.supplierRef),
    index("fabrics_type").on(t.fabricTypeKey),
  ],
);

/**
 * Trims a supplier sells with a body fabric, in that fabric's colour: rib for cuffs and waistbands,
 * derby, collars and cuffs. Written from the rules in lib/trims whenever the supplier's fabrics change
 * (source "rule"); "manual" rows are kept as they are.
 */
export const fabricTrims = pgTable(
  "fabric_trims",
  {
    fabricId: integer("fabric_id")
      .notNull()
      .references(() => fabrics.id, { onDelete: "cascade" }),
    trimId: integer("trim_id")
      .notNull()
      .references(() => fabrics.id, { onDelete: "cascade" }),
    source: text("source").notNull().default("rule"),
  },
  (t) => [primaryKey({ columns: [t.fabricId, t.trimId] }), index("fabric_trims_trim").on(t.trimId)],
);

export const fabricMedia = pgTable("fabric_media", {
  id: serial("id").primaryKey(),
  fabricId: integer("fabric_id")
    .notNull()
    .references(() => fabrics.id, { onDelete: "cascade" }),
  /** Set when the photo shows one colour. */
  variantId: integer("variant_id").references(() => fabricVariants.id, { onDelete: "set null" }),
  url: text("url").notNull(),
  kind: text("kind").notNull().default("image"),
  sort: smallint("sort").notNull().default(0),
  /** upload = added by hand, catalog = cut from a supplier catalog, generated = a recoloured preview (not a real photo). */
  source: text("source").notNull().default("upload"),
  /** Where it came from: import and page, the supplier colour code, the target colour of a preview… */
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
});

/* ---------- Catalog v2: what the fabric is made of, and its colours ---------- */

/** Composition as percentages. Rows for one fabric add up to 100. */
export const fabricFibers = pgTable(
  "fabric_fibers",
  {
    id: serial("id").primaryKey(),
    fabricId: integer("fabric_id")
      .notNull()
      .references(() => fabrics.id, { onDelete: "cascade" }),
    fiberKey: text("fiber_key")
      .notNull()
      .references(() => fibers.key),
    pct: num("pct", 5, 2).notNull(),
    recycled: boolean("recycled").notNull().default(false),
  },
  (t) => [uniqueIndex("fabric_fibers_unique").on(t.fabricId, t.fiberKey, t.recycled)],
);

/**
 * One row per colour the fabric comes in, as the supplier sells it: its own code, name and chip colour,
 * matched to one of our colours (for search and filters). Several supplier colours can match the same
 * colour of ours (three shades of burgundy). Requests point at a variant.
 */
export const fabricVariants = pgTable(
  "fabric_variants",
  {
    id: serial("id").primaryKey(),
    fabricId: integer("fabric_id")
      .notNull()
      .references(() => fabrics.id, { onDelete: "cascade" }),
    colorId: integer("color_id")
      .notNull()
      .references(() => colors.id),
    supplierColorCode: text("supplier_color_code"),
    /** The supplier's name for the colour, when it has one ("Off White"). */
    supplierColorName: text("supplier_color_name"),
    /** The colour of the supplier's chip, #rrggbb, read from the catalog; our colour's swatch when unknown. */
    hex: text("hex"),
    pantone: text("pantone"),
    /** Set when this colour's supply differs from the offer's, e.g. a limited-edition colour. */
    repeatSupply: repeatSupply("repeat_supply"),
    isActive: boolean("is_active").notNull().default(true),
  },
  (t) => [unique("fabric_variants_color_code").on(t.fabricId, t.colorId, t.supplierColorCode).nullsNotDistinct()],
);

export const fabricEndUses = pgTable(
  "fabric_end_uses",
  {
    fabricId: integer("fabric_id")
      .notNull()
      .references(() => fabrics.id, { onDelete: "cascade" }),
    garmentKey: text("garment_key")
      .notNull()
      .references(() => garments.key),
  },
  (t) => [primaryKey({ columns: [t.fabricId, t.garmentKey] })],
);

export const fabricPerformance = pgTable(
  "fabric_performance",
  {
    fabricId: integer("fabric_id")
      .notNull()
      .references(() => fabrics.id, { onDelete: "cascade" }),
    propertyKey: text("property_key")
      .notNull()
      .references(() => performanceProperties.key),
  },
  (t) => [primaryKey({ columns: [t.fabricId, t.propertyKey] })],
);

/** A certificate is a file with an expiry date, not just a label. */
export const fabricCertifications = pgTable("fabric_certifications", {
  id: serial("id").primaryKey(),
  fabricId: integer("fabric_id")
    .notNull()
    .references(() => fabrics.id, { onDelete: "cascade" }),
  certificationKey: text("certification_key")
    .notNull()
    .references(() => certifications.key),
  fileUrl: text("file_url"),
  expiresAt: date("expires_at"),
});

/* ---------- Catalog v2: how the fabric is sold ---------- */

/**
 * A way the fabric is sold. Today each fabric has one "ready" offer with a one-roll minimum;
 * wholesale can add, say, a made-to-order offer with its own minimum, lead time and prices.
 */
/**
 * Everything a supplier's price list says beyond the displayed price: every price column (grade),
 * which one is displayed, colour surcharges, tax and payment terms, the date it applies from, notes.
 */
export type PricingMeta = {
  /** The grade shown as the price, e.g. "regular" ("عادي"). */
  activeGrade?: string | null;
  /** Every price on the list, by grade key: { first: 188, regular: 181, second: 175, pfd: 151 }. */
  grades?: Record<string, number>;
  /** The supplier's own column headings: { first: "اول", regular: "عادي" }. */
  gradeLabels?: Record<string, string>;
  /** Extra charges by colour or dyeing: "Overdye black +12". */
  colorSurcharges?: { label: string; deltaEgp: number; colorHint?: string | null }[];
  vatExcluded?: boolean | null;
  vatPct?: number | null;
  /** Added for deferred payment, %. */
  creditSurchargePct?: number | null;
  /** The date the list applies from (YYYY-MM-DD when readable). */
  effectiveDate?: string | null;
  notes?: string[];
  /** The price list it came from (catalog_imports.id). */
  sourceImportId?: number | null;
};

export const fabricOffers = pgTable(
  "fabric_offers",
  {
    id: serial("id").primaryKey(),
    fabricId: integer("fabric_id")
      .notNull()
      .references(() => fabrics.id, { onDelete: "cascade" }),
    kind: offerKind("kind").notNull().default("ready"),
    unit: saleUnit("unit").notNull(),
    /** How much one roll holds, in `roll_size_unit`. Required when `unit` is "roll". */
    rollSize: num("roll_size"),
    rollSizeUnit: fabricUnit("roll_size_unit"),
    /** Minimum order in `unit`; 0 = no minimum. */
    moq: num("moq").notNull().default(0),
    leadDaysMin: smallint("lead_days_min"),
    leadDaysMax: smallint("lead_days_max"),
    repeatSupply: repeatSupply("repeat_supply").notNull().default("regular"),
    customColor: boolean("custom_color").notNull().default(false),
    customColorMoq: num("custom_color_moq"),
    /** How much is on hand now, in `unit`. Null = not given. */
    stockQty: num("stock_qty"),
    availability: availability("availability"),
    /** The price list's other grades, surcharges and terms (see PricingMeta). */
    pricingMeta: jsonb("pricing_meta").$type<PricingMeta>().notNull().default({}),
    currency: text("currency").notNull().default("EGP"),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("fabric_offers_fabric").on(t.fabricId)],
);

/** Price by quantity for one offer. A null price means "ask for price". */
export const offerPriceTiers = pgTable(
  "offer_price_tiers",
  {
    id: serial("id").primaryKey(),
    offerId: integer("offer_id")
      .notNull()
      .references(() => fabricOffers.id, { onDelete: "cascade" }),
    minQty: num("min_qty").notNull(),
    price: num("price"),
  },
  (t) => [uniqueIndex("offer_price_tiers_tier").on(t.offerId, t.minQty)],
);

export const sampleOptions = pgTable("sample_options", {
  id: serial("id").primaryKey(),
  fabricId: integer("fabric_id")
    .notNull()
    .references(() => fabrics.id, { onDelete: "cascade" }),
  kind: sampleKind("kind").notNull(),
  /** Null = free or not priced yet. */
  price: num("price"),
  sort: smallint("sort").notNull().default(0),
});

/* ---------- Supplier catalog imports ---------- */

/** One uploaded PDF catalog. The original file is kept; its fabrics wait as drafts until reviewed. */
export const catalogImports = pgTable("catalog_imports", {
  id: serial("id").primaryKey(),
  supplierId: integer("supplier_id")
    .notNull()
    .references(() => suppliers.id),
  fileName: text("file_name").notNull(),
  fileBytes: integer("file_bytes").notNull(),
  /** SHA-256 of the file, so the same catalog uploaded again (even renamed) is noticed. */
  fileHash: text("file_hash"),
  /** The original PDF, once all its parts are uploaded. */
  pdfUrl: text("pdf_url"),
  /** Uploaded parts while the PDF is still arriving. */
  parts: jsonb("parts").$type<string[]>().notNull().default([]),
  pageCount: smallint("page_count"),
  /** "catalog" (fabrics with photos and colours) or "price_list" (a table of prices for a supplier's fabrics). */
  kind: text("kind").notNull().default("catalog"),
  /** For a price list: what was read (columns, rows, footnotes). */
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
  /** What the reader found so far, batch by batch (pages are read a few at a time), with page numbers in the whole PDF. */
  extracted: jsonb("extracted").$type<unknown[]>().notNull().default([]),
  /** How many pages have been read, so a reading stopped half way (daily limit, a failure) can carry on. */
  pagesRead: smallint("pages_read").notNull().default(0),
  status: importStatus("status").notNull().default("uploading"),
  error: text("error"),
  ...timestamps,
}, (t) => [index("catalog_imports_hash").on(t.fileHash)]);

/** A fabric read from a catalog, waiting for review. Becomes a fabric only when confirmed. */
export const catalogImportDrafts = pgTable(
  "catalog_import_drafts",
  {
    id: serial("id").primaryKey(),
    importId: integer("import_id")
      .notNull()
      .references(() => catalogImports.id, { onDelete: "cascade" }),
    sort: smallint("sort").notNull().default(0),
    /** The draft as lib/fabric-inference builds it, plus its pages and colour swatches. */
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    status: draftStatus("status").notNull().default("draft"),
    fabricId: integer("fabric_id").references(() => fabrics.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("catalog_import_drafts_import").on(t.importId)],
);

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
  /** The exact supplier colour asked for, when the brand picked one. On a trim line, the body fabric's colour. */
  variantId: integer("variant_id").references(() => fabricVariants.id, { onDelete: "set null" }),
  /** This line's own quantity, when it differs from the request's (a trim beside its body fabric). */
  quantity: num("quantity"),
  /** Set on a trim line: the body fabric in the same request whose colour it matches. */
  trimOf: integer("trim_of").references(() => fabrics.id),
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

export type { WeightBand } from "./reference-data";

export type RequestEventDetails = { quotedPrice?: number | null; quoteValidUntil?: string | null; trackingNumber?: string | null };
