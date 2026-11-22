# Database: entity–relationship diagram

Source of truth: `src/db/schema.ts`. Brands and users live on the main Venduo platform, so there are no
users or brands tables here: rows keep the platform's ids in `brand_external_id`, `created_by_external_id`
and `author_external_id`.

```mermaid
erDiagram
    categories ||--o{ category_filters : "has filters"
    categories ||--o{ fabrics : "classifies"
    suppliers ||--o{ fabrics : "sells"
    compositions |o--o{ fabrics : "groups"
    fabrics ||--o{ fabric_prices : "price tiers"
    fabrics ||--o{ fabric_colors : ""
    colors ||--o{ fabric_colors : ""
    fabrics ||--o{ fabric_media : "photos, video"
    collections |o--o{ saved_fabrics : "groups"
    fabrics ||--o{ saved_fabrics : "saved as"
    suppliers ||--o{ requests : "fulfils"
    requests ||--|{ request_items : "contains"
    fabrics ||--o{ request_items : "requested in"
    colors |o--o{ request_items : "in colour"
    requests ||--o{ request_events : "timeline"
    requests |o--o{ requests : "source (quote → buy, reorder)"

    categories {
        text id PK "slug, e.g. denim"
        text name_en
        text name_ar
        text aliases_ar
        text image
        text swatch
        jsonb weight_bands
        smallint sort
    }
    category_filters {
        serial id PK
        text category_id FK
        text key "matches fabrics.attributes key"
        filter_type type "one | many | bool | yesno"
        text label_en
        text label_ar
        jsonb options
        text note_en
        text note_ar
        smallint sort
    }
    colors {
        serial id PK
        text key UK
        text name_en
        text name_ar
        text swatch
    }
    compositions {
        text key PK
        text name_en
        text name_ar
    }
    feels {
        text key PK
        text name_en
        text name_ar
        smallint sort
    }
    garments {
        text key PK
        text name_en
        text name_ar
        smallint sort
    }
    suppliers {
        serial id PK
        text slug UK
        text name_en
        text name_ar
        supplier_type type "mill | trader"
        text area_en
        text area_ar
        text specialty_en
        text specialty_ar
        smallint founded_year
        smallint reply_hours
        text logo
        boolean verified
        managed_by managed_by "venduo | supplier"
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }
    fabrics {
        serial id PK
        int supplier_id FK
        text category_id FK
        text supplier_ref "article code, unique per supplier"
        text name_en
        text name_ar
        fabric_unit unit "m | kg"
        smallint gsm
        smallint width_cm
        text composition_en
        text composition_ar
        text composition_key FK
        numeric shrinkage_pct
        boolean sanforized
        numeric moq
        numeric roll_size
        boolean sample_available
        repeat_supply repeat_supply "regular | limited | leftover"
        text_array garments "garment keys"
        text_array feels "feel keys"
        jsonb attributes "category-specific values"
        text swatch
        boolean is_active
        timestamptz catalog_updated_at
        timestamptz created_at
        timestamptz updated_at
    }
    fabric_prices {
        serial id PK
        int fabric_id FK
        numeric min_qty
        numeric price "null = ask for price"
    }
    fabric_colors {
        int fabric_id PK, FK
        int color_id PK, FK
    }
    fabric_media {
        serial id PK
        int fabric_id FK
        text url
        text kind
        smallint sort
    }
    collections {
        serial id PK
        text brand_external_id "platform brand id"
        text name
        timestamptz created_at
    }
    saved_fabrics {
        serial id PK
        text brand_external_id "platform brand id"
        int fabric_id FK
        int collection_id FK "nullable"
        timestamptz created_at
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
        int source_request_id FK "nullable"
        timestamptz created_at
        timestamptz updated_at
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
        jsonb details "price / tracking changes"
        boolean visible_to_brand "false = Venduo team only"
        actor_role author_role "brand | venduo | supplier"
        text author_external_id
        timestamptz created_at
    }
```

`feels` and `garments` are referenced by key from `fabrics.feels` and `fabrics.garments` (text arrays),
so they have no foreign-key lines. `requests.source_request_id` has no database constraint; it links a
purchase to the price request it follows, or a reorder to the purchase it repeats.
