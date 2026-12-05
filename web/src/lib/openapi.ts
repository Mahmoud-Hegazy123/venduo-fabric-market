/* OpenAPI description of the public fabric API (/api/v1). Served at /api/v1/openapi.json. */

const fabric = {
  type: "object",
  properties: {
    id: { type: "integer" },
    code: { type: "string", description: "Supplier's article code" },
    name: { $ref: "#/components/schemas/Text" },
    fabricType: { $ref: "#/components/schemas/Named", nullable: true, description: "e.g. single_jersey, melton, poplin, denim" },
    construction: { $ref: "#/components/schemas/Named", nullable: true, description: "woven, knit, nonwoven or coated" },
    structure: { $ref: "#/components/schemas/Named", nullable: true, description: "Weave or knit structure, e.g. twill, plain, single_knit, fleece_knit. The fabric's own when stated, else its type's usual one" },
    composition: {
      type: "object",
      properties: {
        text: { $ref: "#/components/schemas/Text" },
        fibers: { type: "object", additionalProperties: { type: "number" }, example: { cotton: 98, elastane: 2 } },
        shares: { type: "array", items: { type: "object", properties: { fiber: { type: "string" }, pct: { type: "number" }, recycled: { type: "boolean" } } } },
        mainFiber: { type: "string", nullable: true, description: "The fibre with the largest share" },
        pure: { type: "boolean", description: "true when made of a single fibre" },
        fiberClass: { type: "string", enum: ["natural", "regenerated", "synthetic", "blend"], nullable: true },
        elastanePct: { type: "number" },
        recycledPct: { type: "number" },
      },
    },
    weightGsm: { type: "integer" },
    weightOz: { type: "number", nullable: true, description: "Denim only" },
    widthCm: { type: "integer" },
    widthForm: { type: "string", enum: ["open", "tubular"], nullable: true },
    stretch: { type: "boolean" },
    stretchKind: { type: "string", enum: ["none", "two_way", "four_way"], description: "As stated by the supplier, or worked out from elastane" },
    stretchStated: { type: "boolean", description: "false when stretchKind was worked out from elastane" },
    stretchType: { type: "string", nullable: true, example: "comfort", description: "Kept for compatibility; prefer stretchKind" },
    finish: { $ref: "#/components/schemas/Named", nullable: true, description: "greige, rfd, optic_white, dyed, yarn_dyed, printed, melange" },
    pattern: { $ref: "#/components/schemas/Named", nullable: true },
    opacity: { type: "string", enum: ["sheer", "semi_opaque", "opaque"], nullable: true },
    drape: { type: "string", enum: ["high", "medium", "low"], nullable: true },
    performance: { type: "array", items: { $ref: "#/components/schemas/Named" } },
    origin: { $ref: "#/components/schemas/Named", nullable: true, description: "Country of origin" },
    colors: {
      type: "array",
      description: "Colours as the supplier sells them, one per supplier code (several can share one of our colour keys), each with its own images. swatch is the supplier chip's colour when known.",
      items: {
        type: "object",
        properties: {
          key: { type: "string" },
          name: { $ref: "#/components/schemas/Text" },
          swatch: { type: "string" },
          supplierCode: { type: "string", nullable: true, description: "The supplier's own colour code" },
          supplierName: { type: "string", nullable: true, description: "The supplier's name for the colour, if any" },
          limited: { type: "boolean", description: "A limited-edition colour" },
          chip: { type: "string", nullable: true, description: "The colour chip cut from the supplier's catalog" },
          photos: { type: "array", items: { type: "object", properties: { url: { type: "string" }, generated: { type: "boolean", description: "true = a recoloured preview made from another colour's photo, not a photo of this colour" } } } },
        },
      },
    },
    media: {
      type: "array",
      description: "Every image of the fabric",
      items: {
        type: "object",
        properties: {
          url: { type: "string" },
          kind: { type: "string", enum: ["swatch", "model", "detail", "chip", "preview"] },
          colorKey: { type: "string", nullable: true, description: "The colour it shows; null = all colours" },
          generated: { type: "boolean", description: "true = a recoloured preview, not a real photo" },
          supplierCode: { type: "string", nullable: true },
        },
      },
    },
    price: {
      type: "object",
      properties: {
        currency: { type: "string", example: "EGP" },
        unit: { type: "string", enum: ["m", "kg", "roll"], description: "Set by the supplier: per metre, per kilo or per roll" },
        rollSize: { type: "number", description: "How much one roll holds" },
        rollUnit: { type: "string", enum: ["m", "kg"] },
        from: { type: "number", nullable: true, description: "Price of the first tier" },
        atQuantity: { type: "number", nullable: true, description: "Price per unit at the requested quantity" },
        tiers: { type: "array", items: { type: "object", properties: { minQuantity: { type: "number" }, price: { type: "number", nullable: true, description: "null = ask for price" } } } },
      },
    },
    availability: {
      type: "object",
      description: "Repeat supply, and stock as last entered by the supplier. Venduo confirms the quantity per order.",
      properties: {
        repeatSupply: { type: "string", enum: ["regular", "limited", "leftover"], description: "regular = regularly restocked, limited = restock not confirmed, leftover = one-off batch" },
        label: { $ref: "#/components/schemas/Text" },
        status: { type: "string", nullable: true, enum: ["in_stock", "made_to_order", "out_of_stock"] },
        stock: { type: "object", nullable: true, properties: { quantity: { type: "number" }, unit: { type: "string", enum: ["m", "kg", "roll"] } } },
        note: { type: "string" },
      },
    },
    minimumOrder: { type: "object", properties: { quantity: { type: "number", description: "0 = no minimum" }, unit: { type: "string", enum: ["m", "kg", "roll"] } } },
    leadTimeDays: { type: "object", properties: { min: { type: "integer", nullable: true }, max: { type: "integer", nullable: true } } },
    sampleAvailable: { type: "boolean" },
    photo: { type: "object", properties: { url: { type: "string" }, illustrative: { type: "boolean", description: "true while only a section illustration exists" }, generated: { type: "boolean", description: "true = a recoloured preview" } } },
    supplier: { type: "object", properties: { name: { $ref: "#/components/schemas/Text" }, type: { type: "string", enum: ["mill", "trader"] }, area: { $ref: "#/components/schemas/Text" } } },
    url: { type: "string", description: "Fabric page on Venduo" },
  },
};

export const openapi = {
  openapi: "3.0.3",
  info: {
    title: "Venduo Fabric API",
    version: "1.0.0",
    description:
      "Suggest and compare fabrics for a product. Send the fabric a product needs (from its tech pack); get back the closest fabrics from Venduo's supplier catalogs, each with what matched and what differs.",
  },
  servers: [{ url: "/api/v1" }],
  security: [{ bearer: [] }],
  components: {
    securitySchemes: {
      bearer: { type: "http", scheme: "bearer", description: "API key from Venduo. `vfk_test_…` keys read a fixed demo catalog; `vfk_live_…` keys read the live catalog." },
    },
    schemas: {
      Text: { type: "object", properties: { en: { type: "string" }, ar: { type: "string" } } },
      Named: { type: "object", properties: { key: { type: "string" }, name: { $ref: "#/components/schemas/Text" } } },
      Fabric: fabric,
      Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" }, details: {} } } } },
    },
  },
  paths: {
    "/fabrics/match": {
      post: {
        summary: "Suggest fabrics for a specification",
        description: "All fields are optional. `fabricType` is a hard filter; everything else is scored. Results are ordered by score (0–1).",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  fabricType: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: "Fabric type key or keys, see /reference", example: ["melton", "french_terry"] },
                  garment: { type: "string", description: "Garment key, see /reference", example: "hoodies" },
                  composition: { type: "string", example: "80% cotton, 20% polyester" },
                  gsm: { type: "number", example: 320 },
                  gsmMin: { type: "number" },
                  gsmMax: { type: "number" },
                  widthCm: { type: "number" },
                  stretch: { type: "boolean" },
                  colors: { type: "array", items: { type: "string" }, description: "Colour keys or names (English or Arabic)", example: ["black", "grey"] },
                  maxPrice: { type: "number", description: "Highest price per unit in EGP", example: 250 },
                  quantity: { type: "number", description: "Quantity needed, in the fabric's unit", example: 300 },
                  regularSupplyOnly: { type: "boolean", description: "Only regularly restocked fabrics" },
                  text: { type: "string", description: "Name, article code or description" },
                  limit: { type: "integer", default: 10, maximum: 50 },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Suggestions",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    mode: { type: "string", enum: ["test", "live"] },
                    matches: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          score: { type: "number" },
                          matched: { type: "array", items: { type: "string" } },
                          differences: { type: "array", items: { type: "object", properties: { field: { type: "string" }, wanted: {}, fabric: {} } } },
                          fabric: { $ref: "#/components/schemas/Fabric" },
                        },
                      },
                    },
                    totalConsidered: { type: "integer" },
                    ignored: { type: "array", items: { type: "string" }, description: "Inputs that couldn't be used, e.g. an unknown colour" },
                  },
                },
              },
            },
          },
          "400": { description: "Invalid input", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          "401": { description: "Missing or invalid API key", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
        },
      },
    },
    "/fabrics/compare": {
      post: {
        summary: "Compare 2 to 4 fabrics",
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", required: ["ids"], properties: { ids: { type: "array", items: { type: "integer" }, minItems: 2, maxItems: 4 }, quantity: { type: "number" } } } } },
        },
        responses: {
          "200": {
            description: "Fabrics and comparison rows: price (at `quantity` when sent), availability (repeat supply), minimumOrder, leadTimeDays, then the specification. `best` is the index of the best fabric for that row, or null.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    fabrics: { type: "array", items: { $ref: "#/components/schemas/Fabric" } },
                    rows: { type: "array", items: { type: "object", properties: { field: { type: "string" }, label: { $ref: "#/components/schemas/Text" }, values: { type: "array", items: {} }, best: { type: "integer", nullable: true }, bestMeans: { type: "string" }, differs: { type: "boolean" } } } },
                    pricesComparable: { type: "boolean", description: "false when the fabrics are sold in different units" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/fabrics": {
      get: {
        summary: "Browse fabrics: every fabric that fits the filters, sorted, a page at a time",
        description: "All filters are optional, combinable and strict (a fabric must pass every one given). List parameters accept repeated values (?colors=black&colors=navy) or commas (?colors=black,navy). Each facet count ignores its own filter.",
        parameters: [
          { name: "garment", in: "query", schema: { type: "string" }, description: "Garment key from /reference, e.g. hoodies. \"sweatshirts\" is read as hoodies and \"jeans\" as trousers (said in `notes`)." },
          { name: "fabricType", in: "query", schema: { type: "array", items: { type: "string" } }, style: "form", explode: true, description: "One or more fabric type keys" },
          { name: "gsmMin", in: "query", schema: { type: "number" } },
          { name: "gsmMax", in: "query", schema: { type: "number" } },
          { name: "stretch", in: "query", schema: { type: "boolean" } },
          { name: "colors", in: "query", schema: { type: "array", items: { type: "string" } }, style: "form", explode: true, description: "Colour keys or names (English or Arabic); a fabric in any of them passes" },
          { name: "maxPrice", in: "query", schema: { type: "number" }, description: "Highest price per unit (EGP) at `quantity`. Fabrics without a price are left out." },
          { name: "quantity", in: "query", schema: { type: "number" }, description: "In the fabric's unit. Sets price.atQuantity and leaves out fabrics whose minimum order is above it." },
          { name: "regularSupplyOnly", in: "query", schema: { type: "boolean" } },
          { name: "text", in: "query", schema: { type: "string" }, description: "Name, article code or description, English or Arabic" },
          { name: "sort", in: "query", schema: { type: "string", enum: ["suited", "price", "weight", "weight_desc", "newest"], default: "suited" }, description: "suited = best for the garment; price = low to high (no price last); weight = light to heavy" },
          { name: "limit", in: "query", schema: { type: "integer", default: 24, minimum: 1, maximum: 50 } },
          { name: "page", in: "query", schema: { type: "integer", default: 1, minimum: 1 } },
        ],
        responses: {
          "200": {
            description: "A page of fabrics, the total, and counts per filter value",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    mode: { type: "string", enum: ["live", "test"] },
                    total: { type: "integer" },
                    page: { type: "integer" },
                    limit: { type: "integer" },
                    nextPage: { type: "integer", nullable: true },
                    sort: { type: "string" },
                    notes: { type: "array", items: { type: "string" } },
                    fabrics: { type: "array", items: { $ref: "#/components/schemas/Fabric" } },
                    facets: {
                      type: "object",
                      properties: {
                        fabricType: { type: "array", items: { type: "object", properties: { key: { type: "string" }, name: { $ref: "#/components/schemas/Text" }, count: { type: "integer" } } } },
                        colors: { type: "array", items: { type: "object", properties: { key: { type: "string" }, name: { $ref: "#/components/schemas/Text" }, swatch: { type: "string" }, count: { type: "integer" } } } },
                        weightBands: { type: "array", items: { type: "object", properties: { key: { type: "string", enum: ["light", "medium", "heavy", "very_heavy"] }, name: { $ref: "#/components/schemas/Text" }, min: { type: "integer" }, max: { type: "integer", nullable: true }, count: { type: "integer" } } } },
                      },
                    },
                  },
                },
              },
            },
          },
          "400": { description: "Unknown garment, fabric type or colour, or a bad value" },
        },
      },
    },
    "/fabrics/{id}": {
      get: {
        summary: "One fabric",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "integer" } },
          { name: "quantity", in: "query", schema: { type: "number" } },
        ],
        responses: { "200": { description: "The fabric", content: { "application/json": { schema: { type: "object", properties: { fabric: { $ref: "#/components/schemas/Fabric" } } } } } }, "404": { description: "Not found" } },
      },
    },
    "/reference": {
      get: { summary: "Allowed fabric type, structure, garment and colour keys", responses: { "200": { description: "Lists" } } },
    },
  },
} as const;
