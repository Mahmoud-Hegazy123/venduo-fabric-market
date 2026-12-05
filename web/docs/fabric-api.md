# Venduo Fabric API

Suggest and compare fabrics for a product. Send the fabric a product needs (from its tech pack) and get back
the closest fabrics in Venduo's supplier catalogs, each with what matched and what differs.

- Base URL: `https://venduo-fabric-market.vercel.app/api/v1`
- Docs page: https://venduo-fabric-market.vercel.app/developers
- OpenAPI file (Postman / Swagger): https://venduo-fabric-market.vercel.app/api/v1/openapi.json

> **Change (December 2026):** `category` is gone. Filter with `fabricType` (a key or a list of keys from
> `/reference`), and read `fabricType`, `construction` and `structure` on each fabric instead.
>
> **Added (December 2026):** each fabric has `media`, and each colour in `colors` has its `supplierCode`,
> `chip` and `photos`. `availability` adds `status` and `stock`. `colors` now lists every supplier
> colour (one per code), so a `key` can appear more than once. Nothing was removed.
>
> **Added (December 2026):** `GET /fabrics` to browse with filters, sorting, pages and counts, and a
> `leadTimeDays` row in `/fabrics/compare`. Existing endpoints and fields are unchanged.

## Authentication

Send your key with every request:

```
Authorization: Bearer <your key>
```

| Key | Starts with | Reads |
|---|---|---|
| Test | `vfk_test_` | A fixed demo catalog that never changes. Use it while building. |
| Live | `vfk_live_` | The real catalog. |

Keys are issued by the Venduo team. Keep them on your server, never in a browser or mobile app.

## 1. Suggest fabrics

`POST /fabrics/match`

All fields are optional; send what the tech pack gives you. `fabricType` limits results to those fabric types.
Every other field is scored, and results come best first with a `score` from 0 to 1.

| Field | Type | Meaning |
|---|---|---|
| `fabricType` | string or array | Fabric type key or keys from `/reference`, e.g. `"denim"` or `["melton", "french_terry"]` |
| `garment` | string | Garment key, e.g. `hoodies`, `t-shirts` |
| `composition` | string | e.g. `"98% cotton, 2% elastane"`. Arabic works too: `"قطن 95% ليكرا 5%"` |
| `gsm` | number | Target weight |
| `gsmMin`, `gsmMax` | number | Weight range, instead of `gsm` |
| `widthCm` | number | Roll width |
| `stretch` | boolean | Needs stretch or not |
| `colors` | string[] | Colour keys or names, English or Arabic |
| `maxPrice` | number | Highest price per unit, EGP |
| `quantity` | number | Quantity needed, in the fabric's unit. Used for the price tier and minimum order |
| `regularSupplyOnly` | boolean | Only fabrics the supplier regularly restocks |
| `text` | string | Fabric name, article code or description |
| `limit` | integer | Number of results. Default 10, max 50 |

Request:

```bash
curl -X POST https://venduo-fabric-market.vercel.app/api/v1/fabrics/match \
  -H "Authorization: Bearer vfk_test_..." \
  -H "Content-Type: application/json" \
  -d '{
    "fabricType": ["melton", "french_terry"],
    "garment": "hoodies",
    "composition": "80% cotton, 20% polyester",
    "gsm": 320,
    "stretch": false,
    "colors": ["black", "grey"],
    "maxPrice": 250,
    "quantity": 300,
    "limit": 5
  }'
```

Response:

```json
{
  "mode": "test",
  "matches": [
    {
      "score": 1,
      "matched": ["garment", "composition", "weightGsm", "stretch", "colors", "price", "minimumOrder"],
      "differences": [],
      "fabric": { "...": "see Fabric object below" }
    },
    {
      "score": 0.95,
      "matched": ["garment", "composition", "stretch", "colors", "price", "minimumOrder"],
      "differences": [{ "field": "weightGsm", "wanted": 320, "fabric": 300 }],
      "fabric": { "...": "..." }
    }
  ],
  "totalConsidered": 9,
  "ignored": []
}
```

- `matched`: the fields this fabric fits.
- `differences`: what you asked for next to what the fabric has.
- `ignored`: inputs that couldn't be used, e.g. an unknown colour. The request still succeeds.

## 2. Compare fabrics

`POST /fabrics/compare`

```bash
curl -X POST https://venduo-fabric-market.vercel.app/api/v1/fabrics/compare \
  -H "Authorization: Bearer vfk_test_..." \
  -H "Content-Type: application/json" \
  -d '{ "ids": [9, 29, 32], "quantity": 300 }'
```

| Field | Type | Meaning |
|---|---|---|
| `ids` | integer[] | 2 to 4 fabric ids from `/fabrics/match` |
| `quantity` | number | Optional. Prices are given at this quantity |

Response:

```json
{
  "mode": "test",
  "fabrics": [ { "...": "Fabric object" } ],
  "rows": [
    { "field": "price", "label": { "en": "Price at 300", "ar": "السعر لـ 300" },
      "values": [205, 195, 240], "best": 1, "bestMeans": "lowest", "differs": true },
    { "field": "availability", "label": { "en": "Can I buy it again?", "ar": "أقدر أشتريه تاني؟" },
      "values": ["regular", "regular", "regular"], "best": null, "bestMeans": "most reliable", "differs": false }
  ],
  "pricesComparable": true
}
```

Rows, in order: `price` (at `quantity` when sent), `availability` (repeat supply), `minimumOrder`,
`leadTimeDays` (`{ "min", "max" }` per fabric, best = fastest), `fabricType`, `composition`, `weightGsm`, `widthCm`, `stretch`,
`shrinkagePct`, `colors`, `supplier`. `values` follow the order of `ids`. `best` is the index of the best
fabric for that row, or `null` when there's a tie or the row isn't ranked. `pricesComparable` is `false`
when the fabrics are sold in different units (metre and kilo), and prices are then not ranked.

## 3. One fabric

`GET /fabrics/{id}?quantity=300`

Returns `{ "mode": "...", "fabric": { Fabric object } }`. `quantity` is optional.

## 4. Browse fabrics

`GET /fabrics`

Every fabric that fits the filters, sorted, a page at a time. All filters are optional, combinable and
strict (a fabric must pass every one given). List parameters accept repeated values
(`?colors=black&colors=navy`) or commas (`?colors=black,navy`).

```bash
curl "https://venduo-fabric-market.vercel.app/api/v1/fabrics?garment=hoodies&fabricType=melton,french_terry&colors=black&quantity=300&sort=price&limit=24&page=1" \
  -H "Authorization: Bearer vfk_test_..."
```

| Parameter | Type | Meaning |
|---|---|---|
| `garment` | string | Garment key from `/reference`. `sweatshirts` is read as `hoodies` and `jeans` as `trousers` (said in `notes`) |
| `fabricType` | string[] | One or more fabric type keys |
| `gsmMin`, `gsmMax` | number | Weight range in GSM |
| `stretch` | boolean | `true` for stretch fabrics only, `false` for none |
| `colors` | string[] | Colour keys or names, English or Arabic; a fabric in any of them passes |
| `maxPrice` | number | Highest price per unit (EGP) at `quantity`. Fabrics without a price are left out |
| `quantity` | number | In the fabric's unit. Sets `price.atQuantity` and leaves out fabrics whose minimum order is above it |
| `regularSupplyOnly` | boolean | Only fabrics the supplier regularly restocks |
| `text` | string | Name, article code or description |
| `sort` | string | `suited` (default: best for the garment), `price` (low to high, no price last), `weight` (light to heavy), `weight_desc`, `newest` |
| `limit` | integer | 1 to 50, default 24 |
| `page` | integer | From 1 |

Response:

```json
{
  "mode": "live",
  "total": 5,
  "page": 1,
  "limit": 24,
  "nextPage": null,
  "sort": "suited",
  "notes": [],
  "fabrics": [ { "...": "Fabric object, as from /fabrics/{id}" } ],
  "facets": {
    "fabricType": [{ "key": "melton", "name": { "en": "Melton (brushed fleece)", "ar": "ميلتون موبر" }, "count": 3 }],
    "colors": [{ "key": "black", "name": { "en": "Black", "ar": "أسود" }, "swatch": "#1d1f24", "count": 4 }],
    "weightBands": [{ "key": "heavy", "name": { "en": "Heavy (280–379 GSM)", "ar": "تقيل (280–379 جم)" }, "min": 280, "max": 379, "count": 4 }]
  }
}
```

Each facet count ignores its own filter: with `colors=black`, `facets.colors` still counts every colour,
so you can show "Navy (3)" next to the black results. Weight bands: `light` (under 180), `medium` (180–279),
`heavy` (280–379), `very_heavy` (380 and up).

## 5. Allowed values

`GET /reference`

Returns the fabric type, structure, garment and colour keys you can send:

```json
{
  "mode": "test",
  "fabricTypes": [{ "key": "melton", "name": { "en": "Melton (brushed fleece)", "ar": "ميلتون موبر" }, "construction": "knit", "structure": "fleece_knit" }],
  "structures": [{ "key": "twill", "name": { "en": "Twill", "ar": "تويل" }, "construction": "woven" }],
  "garments": [{ "key": "hoodies", "name": { "en": "Hoodies", "ar": "هوديز" } }],
  "colors": [{ "key": "black", "name": { "en": "Black", "ar": "أسود" }, "swatch": "#1d1f24" }]
}
```

## Fabric object

```json
{
  "id": 9,
  "code": "SK-009",
  "name": { "en": "Brushed Fleece 320", "ar": "ميلتون موبر 320" },
  "composition": {
    "text": { "en": "80% cotton, 20% polyester", "ar": "80% قطن, 20% بوليستر" },
    "fibers": { "cotton": 80, "polyester": 20 }
  },
  "weightGsm": 320,
  "weightOz": null,
  "widthCm": 185,
  "stretch": false,
  "stretchType": null,
  "colors": [
    {
      "key": "grey", "name": { "en": "Grey", "ar": "رمادي" }, "swatch": "#8a8f99", "supplierCode": "7093",
      "chip": "https://venduo-fabric-market.vercel.app/api/files/fabrics/9/chip-7093.jpg",
      "photos": [{ "url": "https://venduo-fabric-market.vercel.app/api/files/fabrics/9/grey.jpg", "generated": false }]
    },
    {
      "key": "black", "name": { "en": "Black", "ar": "أسود" }, "swatch": "#1d1f24", "supplierCode": "7001", "chip": null,
      "photos": [{ "url": "https://venduo-fabric-market.vercel.app/api/files/fabrics/9/black-preview.jpg", "generated": true }]
    }
  ],
  "media": [
    { "url": "https://venduo-fabric-market.vercel.app/api/files/fabrics/9/grey.jpg", "kind": "swatch", "colorKey": "grey", "generated": false, "supplierCode": "7093" }
  ],
  "price": {
    "currency": "EGP",
    "unit": "kg",
    "from": 235,
    "atQuantity": 205,
    "tiers": [
      { "minQuantity": 25, "price": 235 },
      { "minQuantity": 125, "price": 220 },
      { "minQuantity": 250, "price": 205 }
    ]
  },
  "availability": {
    "repeatSupply": "regular",
    "label": { "en": "Regularly restocked", "ar": "بيتنزل باستمرار" },
    "status": "in_stock",
    "stock": { "quantity": 900, "unit": "kg" },
    "note": "Stock as last entered by the supplier. Venduo confirms the quantity with the supplier before an order."
  },
  "minimumOrder": { "quantity": 25, "unit": "kg" },
  "sampleAvailable": true,
  "photo": { "url": "https://venduo-fabric-market.vercel.app/fabrics/fleece.webp", "illustrative": true },
  "supplier": {
    "name": { "en": "Sadat Knit Co.", "ar": "السادات للتريكو" },
    "type": "mill",
    "area": { "en": "Sadat City", "ar": "مدينة السادات" }
  },
  "url": "https://venduo-fabric-market.vercel.app/brand/fabrics/9"
}
```

| Field | Meaning |
|---|---|
| `code`, `name` | Supplier's article code; name in English and Arabic |
| `fabricType`, `construction` | e.g. single jersey / knit, poplin / woven |
| `structure` | Weave or knit structure, e.g. twill, plain, single_knit. The fabric's own when stated, else its type's usual one; null when unknown |
| `composition` | Text as the supplier writes it; fibre percentages (`fibers`, `shares` with recycled flags); `mainFiber`, `pure` (single fibre), `fiberClass` (natural, regenerated, synthetic or blend), `elastanePct`, `recycledPct` |
| `finish`, `pattern` | e.g. dyed, printed, ready for dyeing; solid or a print |
| `widthForm`, `opacity`, `drape` | Open or tubular; sheer to opaque; drape level. `null` when not known |
| `performance`, `origin` | e.g. moisture-wicking, quick-dry; country of origin |
| `stretchKind`, `stretchStated` | `none`, `two_way` or `four_way`; `stretchStated` is false when worked out from elastane |
| `leadTimeDays` | Lead time range in days, when known |
| `weightGsm`, `weightOz` | Weight in GSM; oz is given for denim only |
| `widthCm` | Roll width |
| `stretch`, `stretchType` | Has stretch (elastane or stretch denim); the kind when known, e.g. `comfort`, `super`, `four` |
| `colors` | Colours as the supplier sells them, one entry per supplier code (several can share one `key`, e.g. three shades of burgundy), each with `supplierCode`, `supplierName`, `limited`, `swatch` (the chip's colour when known), the `chip` cut from the catalog, and its `photos`. A photo with `generated: true` is a colour preview recoloured from another colour's photo: an approximation, not a photo of that colour |
| `media` | Every image: `kind` (`swatch`, `model`, `detail`, `chip`, `preview`), `colorKey` (null = all colours), `generated`, `supplierCode` |
| `price` | EGP per unit. `unit` is `m`, `kg` or `roll`, as the supplier sells it; `rollSize` and `rollUnit` say what a roll holds. `tiers` is the price by quantity; a `null` price means "ask for price". `atQuantity` is the price for the quantity you sent |
| `availability` | `repeatSupply`: whether the supplier restocks it, `regular` (regularly restocked), `limited` (restock not confirmed) or `leftover` (one-off batch). `status`: `in_stock`, `made_to_order` or `out_of_stock`; `stock`: the quantity on hand as last entered (null when not given). Venduo still confirms the quantity per order |
| `minimumOrder` | Smallest quantity sold, same unit as the price; `0` means no minimum |
| `sampleAvailable` | A sample can be requested |
| `photo` | Image URL. `illustrative: true` means it's a section illustration, not a photo of this fabric; `generated: true` means a colour preview |
| `supplier` | Supplier name, type (`mill` or `trader`) and area |
| `url` | The fabric's page on Venduo |

## Errors

Errors return JSON with a status code:

```json
{ "error": { "code": "validation_error", "message": "Invalid input", "details": { } } }
```

| Status | Code | When |
|---|---|---|
| 400 | `validation_error` | Invalid body, unknown fabric type, unknown fabric id |
| 401 | `unauthorized` | Missing, invalid or revoked key |
| 404 | `not_found` | Fabric not found |
| 500 | `internal_error` | Something went wrong on our side |
