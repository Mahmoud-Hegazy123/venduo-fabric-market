# Database: entity–relationship diagrams

Source of truth: `src/db/schema.ts`. Brands and users live on the main Venduo platform, so there are no
users or brands tables here: rows keep the platform's ids in `brand_external_id`, `created_by_external_id`
and `author_external_id`.

The catalog is being moved to **catalog v2**: every fabric classified on every axis as structured data,
with how it is sold kept apart from what it is. The v2 tables are filled from the v1 columns on every
deploy and whenever a fabric is saved, until the catalog form writes them directly. The brand screens,
search and the public API already read v2. See `docs/database-old-vs-new.md` (Arabic) for the reasoning.

## 1. Fabric specification and reference lists

Platform reference lists (managed by Venduo, picked by suppliers) and what a fabric is.

```mermaid
erDiagram
    suppliers ||--o{ fabrics : sells
    constructions ||--o{ structures : groups
    constructions ||--o{ fabric_types : groups
    structures |o--o{ fabric_types : "usual structure"
    structures |o--o{ fabrics : "own structure"
    fabric_types |o--o{ fabrics : "is a"
    finish_states |o--o{ fabrics : finish
    pattern_types |o--o{ fabrics : pattern
    pattern_methods |o--o{ fabrics : "made by"
    countries |o--o{ fabrics : origin
    countries |o--o{ suppliers : "based in"
    fabrics ||--|{ fabric_fibers : "made of"
    fibers ||--o{ fabric_fibers : ""
    fabrics ||--|{ fabric_variants : colours
    colors ||--o{ fabric_variants : ""
    color_families |o--o{ colors : groups
    fabrics ||--o{ fabric_end_uses : "good for"
    garments ||--o{ fabric_end_uses : ""
    fabrics ||--o{ fabric_performance : ""
    performance_properties ||--o{ fabric_performance : ""
    fabrics ||--o{ fabric_certifications : ""
    certifications ||--o{ fabric_certifications : ""
    fabrics ||--o{ fabric_media : photos
    fabric_variants |o--o{ fabric_media : "per colour"

    fabrics {
        serial id PK
        int supplier_id FK
        text supplier_ref "article code, unique per supplier"
        text name_en
        text name_ar
        text segment "apparel"
        text fabric_type_key FK "required in v2"
        text structure_key FK "only when it differs from the type"
        smallint gsm
        smallint glm "optional"
        smallint width_cm
        width_form width_form "open | tubular"
        stretch_kind stretch "none | two_way | four_way, null = from elastane"
        numeric stretch_pct
        text finish_state_key FK
        text pattern_type_key FK
        text pattern_method_key FK
        opacity_level opacity "sheer | semi_opaque | opaque"
        drape_level drape "high | medium | low"
        text origin_country FK
        text care_instructions
        numeric shrinkage_pct
        boolean sanforized
        text composition_en "supplier wording"
        text composition_ar
        jsonb attributes "rare category-specific details"
        text swatch "illustration until real photos"
        boolean is_active
        timestamptz catalog_updated_at
    }
    fabric_fibers {
        serial id PK
        int fabric_id FK
        text fiber_key FK
        numeric pct "rows add up to 100"
        boolean recycled
    }
    fabric_variants {
        serial id PK
        int fabric_id FK
        int color_id FK
        text supplier_color_code
        text pantone
        boolean is_active
    }
    fabric_end_uses {
        int fabric_id PK, FK
        text garment_key PK, FK
    }
    fabric_performance {
        int fabric_id PK, FK
        text property_key PK, FK
    }
    fabric_certifications {
        serial id PK
        int fabric_id FK
        text certification_key FK
        text file_url
        date expires_at
    }
    fabric_media {
        serial id PK
        int fabric_id FK
        int variant_id FK "optional"
        text url
        text kind
    }
    fibers {
        text key PK "cotton, polyester, elastane..."
        text name_en
        text name_ar
        fiber_class class "natural | regenerated | synthetic"
    }
    constructions {
        text key PK "woven | knit | nonwoven | coated"
        sale_unit default_unit "m | kg"
    }
    structures {
        text key PK "plain, twill, satin, single_knit, fleece_knit..."
        text construction_key FK
    }
    fabric_types {
        text key PK "single_jersey, melton, poplin, denim..."
        text construction_key FK
        text structure_key FK "usual structure, null when it varies"
    }
    colors {
        serial id PK
        text key UK
        text family_key FK
        text swatch
    }
    suppliers {
        serial id PK
        text slug UK
        text name_en
        text name_ar
        supplier_type type "mill | trader"
        text country_code FK
        boolean verified
        managed_by managed_by "venduo | supplier"
        boolean is_active
    }
```

Every reference list (`fibers`, `constructions`, `structures`, `fabric_types`, `finish_states`, `pattern_types`,
`pattern_methods`, `color_families`, `performance_properties`, `certifications`, `countries`) has
`key`, `name_en`, `name_ar` and `sort`. `synonyms (entity, entity_key, term)` holds other words for those
values, for search ("ميلتون", "fleece" → `melton`).

Derived, not stored: main fibre, pure or blend, natural / synthetic / blend, elastane share, recycled
share (all from `fabric_fibers`), construction (from `fabric_types`), structure (the fabric's own
`structure_key`, else its type's), oz (from gsm).

## 2. Selling, library and requests

How a fabric is sold is kept apart from what it is: one fabric can have several offers. Today every
fabric has one `ready` offer with a one-roll minimum; wholesale can add a `made_to_order` offer with its
own minimum, lead time and prices.

```mermaid
erDiagram
    fabrics ||--|{ fabric_offers : "sold as"
    fabric_offers ||--|{ offer_price_tiers : "price by quantity"
    fabrics ||--o{ sample_options : samples
    fabrics ||--o{ saved_fabrics : "saved as"
    collections |o--o{ saved_fabrics : groups
    suppliers ||--o{ requests : fulfils
    requests ||--|{ request_items : contains
    fabrics ||--o{ request_items : "requested in"
    colors |o--o{ request_items : "in colour"
    requests ||--o{ request_events : timeline
    requests |o--o{ requests : "source (price request to purchase, reorder)"

    fabric_offers {
        serial id PK
        int fabric_id FK
        offer_kind kind "ready | made_to_order | deadstock | pre_order"
        sale_unit unit "m | kg | roll, set by the supplier"
        numeric roll_size "what one roll holds"
        fabric_unit roll_size_unit "m | kg"
        numeric moq "0 = no minimum"
        smallint lead_days_min
        smallint lead_days_max
        repeat_supply repeat_supply "regular | limited | leftover"
        boolean custom_color
        numeric custom_color_moq
        text currency "EGP"
        boolean is_active
    }
    offer_price_tiers {
        serial id PK
        int offer_id FK
        numeric min_qty
        numeric price "null = ask for price"
    }
    sample_options {
        serial id PK
        int fabric_id FK
        sample_kind kind "swatch | hanger | metre | yardage"
        numeric price "null = free or not priced"
    }
    collections {
        serial id PK
        text brand_external_id "platform brand id"
        text name
    }
    saved_fabrics {
        serial id PK
        text brand_external_id "platform brand id"
        int fabric_id FK
        int collection_id FK "nullable"
    }
    requests {
        serial id PK
        text brand_external_id "platform brand id"
        text created_by_external_id "platform user id"
        int supplier_id FK
        request_type type "sample | quote | buy | reorder"
        request_status status "internal status"
        numeric quantity
        date needed_by
        text sample_size
        text delivery_address
        text note
        numeric quoted_price
        date quote_valid_until
        text tracking_number
        int source_request_id "nullable"
    }
    request_items {
        serial id PK
        int request_id FK
        int fabric_id FK
        int color_id FK "nullable"
    }
    request_events {
        serial id PK
        int request_id FK
        event_kind kind "created | status | message | update"
        request_status status
        text body
        jsonb details "price and tracking changes"
        boolean visible_to_brand "false = Venduo team only"
        actor_role author_role "brand | venduo | supplier"
    }
```

The brand sees a simpler status derived from `requests.status` (`src/lib/request-status.ts`).
Request items will point at an offer and a colour variant in a later step.

## 3. Screens and access

```mermaid
erDiagram
    categories ||--o{ category_filters : "filters shown"
    categories ||--o{ fabrics : "v1 category"
    compositions |o--o{ fabrics : "v1 composition group"

    categories {
        text id PK "cotton, denim, fleece..."
        text name_en
        text name_ar
        text aliases_ar
        text image
        jsonb weight_bands
    }
    category_filters {
        serial id PK
        text category_id FK
        text key "a key in fabrics.attributes"
        filter_type type "one | many | bool | yesno"
        jsonb options
    }
    api_keys {
        serial id PK
        text name
        api_key_mode mode "test | live"
        text prefix
        text hash UK "SHA-256 of the key"
        timestamptz last_used_at
        timestamptz revoked_at
    }
```

`categories` and `category_filters` drive the brand screens' entry points and filters today. A later
step turns the entry points into rules over the v2 fields, so a fabric can appear under several of them.

## v1 columns still in place

Kept until the catalog form writes v2 directly, then removed: `fabrics.category_id`, `unit`, `moq`,
`roll_size`, `repeat_supply`, `sample_available`, `garments`, `composition_key`; the tables
`fabric_prices` and `fabric_colors`.
