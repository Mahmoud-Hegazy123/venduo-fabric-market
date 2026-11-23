/* OpenAPI description of the public fabric API (/api/v1). Served at /api/v1/openapi.json. */

const fabric = {
  type: "object",
  properties: {
    id: { type: "integer" },
    code: { type: "string", description: "Supplier's article code" },
    name: { $ref: "#/components/schemas/Text" },
    category: { type: "object", properties: { key: { type: "string" }, name: { $ref: "#/components/schemas/Text" } } },
    composition: {
      type: "object",
      properties: {
        text: { $ref: "#/components/schemas/Text" },
        fibers: { type: "object", additionalProperties: { type: "number" }, example: { cotton: 98, elastane: 2 } },
      },
    },
    weightGsm: { type: "integer" },
    weightOz: { type: "number", nullable: true, description: "Denim only" },
    widthCm: { type: "integer" },
    stretch: { type: "boolean" },
    stretchType: { type: "string", nullable: true, example: "comfort" },
    colors: { type: "array", items: { type: "object", properties: { key: { type: "string" }, name: { $ref: "#/components/schemas/Text" }, swatch: { type: "string" } } } },
    price: {
      type: "object",
      properties: {
        currency: { type: "string", example: "EGP" },
        unit: { type: "string", enum: ["m", "kg"], description: "Woven fabrics are sold by the metre, knits by the kilo" },
        from: { type: "number", nullable: true, description: "Price of the first tier" },
        atQuantity: { type: "number", nullable: true, description: "Price per unit at the requested quantity" },
        tiers: { type: "array", items: { type: "object", properties: { minQuantity: { type: "number" }, price: { type: "number", nullable: true, description: "null = ask for price" } } } },
      },
    },
    availability: {
      type: "object",
      description: "Repeat supply, not a live stock count. Suppliers don't share remaining quantities; Venduo confirms them per order.",
      properties: {
        repeatSupply: { type: "string", enum: ["regular", "limited", "leftover"], description: "regular = regularly restocked, limited = restock not confirmed, leftover = one-off batch" },
        label: { $ref: "#/components/schemas/Text" },
        note: { type: "string" },
      },
    },
    minimumOrder: { type: "object", properties: { quantity: { type: "number", description: "0 = no minimum" }, unit: { type: "string", enum: ["m", "kg"] } } },
    sampleAvailable: { type: "boolean" },
    photo: { type: "object", properties: { url: { type: "string" }, illustrative: { type: "boolean", description: "true while only a category illustration exists" } } },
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
      Fabric: fabric,
      Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" }, details: {} } } } },
    },
  },
  paths: {
    "/fabrics/match": {
      post: {
        summary: "Suggest fabrics for a specification",
        description: "All fields are optional. `category` is a hard filter; everything else is scored. Results are ordered by score (0–1).",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  category: { type: "string", description: "Category key, see /reference", example: "fleece" },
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
            description: "Fabrics and comparison rows. `best` is the index of the best fabric for that row, or null.",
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
      get: { summary: "Allowed category, garment and colour keys", responses: { "200": { description: "Lists" } } },
    },
  },
} as const;
