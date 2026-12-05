import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Venduo Fabric API" };

const MATCH_REQUEST = `curl -X POST https://venduo-fabric-market.vercel.app/api/v1/fabrics/match \\
  -H "Authorization: Bearer vfk_test_…" \\
  -H "Content-Type: application/json" \\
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
  }'`;

const MATCH_RESPONSE = `{
  "mode": "test",
  "matches": [
    {
      "score": 1,
      "matched": ["garment", "composition", "weightGsm", "stretch", "colors", "price", "minimumOrder"],
      "differences": [],
      "fabric": {
        "id": 9,
        "code": "SK-009",
        "name": { "en": "Brushed Fleece 320", "ar": "ميلتون موبر 320" },
        "composition": { "text": { "en": "80% cotton, 20% polyester", "ar": "80% قطن, 20% بوليستر" }, "fibers": { "cotton": 80, "polyester": 20 } },
        "weightGsm": 320, "weightOz": null, "widthCm": 185,
        "stretch": false, "stretchType": null,
        "colors": [{ "key": "grey", "name": { "en": "Grey", "ar": "رمادي" }, "swatch": "#8a8f99" },
                   { "key": "black", "name": { "en": "Black", "ar": "أسود" }, "swatch": "#1d1f24" }, …],
        "price": { "currency": "EGP", "unit": "kg", "from": 235, "atQuantity": 205,
                   "tiers": [{ "minQuantity": 25, "price": 235 }, { "minQuantity": 125, "price": 220 }, { "minQuantity": 250, "price": 205 }] },
        "availability": { "repeatSupply": "regular", "label": { "en": "Regularly restocked", "ar": "بيتنزل باستمرار" },
                          "note": "Repeat supply, not a live stock count. Venduo confirms the quantity with the supplier." },
        "minimumOrder": { "quantity": 25, "unit": "kg" },
        "sampleAvailable": true,
        "photo": { "url": "https://…/fabrics/fleece.webp", "illustrative": true },
        "supplier": { "name": { "en": "Sadat Knit Co.", "ar": "السادات للتريكو" }, "type": "mill", "area": { "en": "Sadat City", "ar": "مدينة السادات" } },
        "url": "https://…/brand/fabrics/9"
      }
    },
    { "score": 0.95, "matched": [ … ], "differences": [{ "field": "weightGsm", "wanted": 320, "fabric": 300 }], "fabric": { … } }
  ],
  "totalConsidered": 9,
  "ignored": []
}`;

const BROWSE_REQUEST = `curl "https://venduo-fabric-market.vercel.app/api/v1/fabrics?garment=hoodies&fabricType=melton,french_terry&colors=black&quantity=300&sort=price&limit=24&page=1" \\
  -H "Authorization: Bearer vfk_live_..."`;

const COMPARE_REQUEST = `curl -X POST https://venduo-fabric-market.vercel.app/api/v1/fabrics/compare \\
  -H "Authorization: Bearer vfk_test_…" \\
  -H "Content-Type: application/json" \\
  -d '{ "ids": [9, 29, 32], "quantity": 300 }'`;

const FIELDS: [string, string][] = [
  ["code, name", "Article code and name (English and Arabic)"],
  ["composition", "Text as the supplier writes it, plus fibre percentages, e.g. { cotton: 98, elastane: 2 }"],
  ["weightGsm, widthCm", "Weight in GSM (and oz for denim), roll width in cm"],
  ["stretch", "true when the fabric has elastane or is a stretch denim; stretchType gives the kind when known"],
  ["colors", "Colours the supplier offers, each with the supplier's code, its catalog chip and its photos. A photo with generated: true is a recoloured preview, not a photo of that colour"],
  ["media", "Every image: kind (swatch, model, detail, chip, preview), the colour it shows, and whether it is generated"],
  ["price", "EGP per unit. unit is m (woven) or kg (knits). tiers lists the price by quantity; atQuantity is the price for the quantity you sent"],
  ["availability", "Whether the supplier restocks it (regular, limited, leftover), status (in_stock, made_to_order, out_of_stock) and stock as last entered. Venduo confirms quantities per order"],
  ["minimumOrder", "Smallest quantity sold, in the same unit"],
  ["photo", "Image URL. illustrative is true while only a section illustration exists"],
];

export default function DevelopersPage() {
  return (
    <main className="ops wrap" style={{ padding: "32px 20px 64px", maxWidth: 900, display: "grid", gap: 28 }}>
      <div className="stack">
        <div className="logo">venduo<span>.fabrics</span></div>
        <h1>Venduo Fabric API</h1>
        <p className="muted">
          Send the fabric a product needs, from its tech pack, and get back the closest fabrics in Venduo&apos;s supplier catalogs,
          each with what matched and what differs. Then compare the ones you like.
        </p>
        <p><a href="/api/v1/openapi.json">OpenAPI file</a> (import into Postman or Swagger)</p>
      </div>

      <section className="panel section">
        <h2>Authentication</h2>
        <p>Send your key in every request: <code>Authorization: Bearer &lt;key&gt;</code></p>
        <ul>
          <li><b>Test keys</b> (<code>vfk_test_…</code>) read a fixed demo catalog that doesn&apos;t change. Use them while building.</li>
          <li><b>Live keys</b> (<code>vfk_live_…</code>) read the real catalog.</li>
        </ul>
        <p className="muted">Keys are issued by the Venduo team. Keep them on your server; don&apos;t put them in a browser or app.</p>
      </section>

      <section className="panel section">
        <h2>1. Suggest fabrics: <code>POST /api/v1/fabrics/match</code></h2>
        <p>
          All fields are optional; send what the tech pack gives you. <code>fabricType</code> limits results to those fabric types; every other field
          is scored, and results come best first with a <code>score</code> from 0 to 1. <code>matched</code> lists what fits;
          <code>differences</code> shows what you asked for next to what the fabric has.
        </p>
        <table className="table">
          <tbody>
            {[
              ["fabricType", "Fabric type key or keys from /reference, e.g. melton, denim"],
              ["garment", "Garment key, e.g. hoodies, t-shirts"],
              ["composition", "e.g. \"98% cotton, 2% elastane\" (Arabic works too)"],
              ["gsm or gsmMin / gsmMax", "Target weight or a range"],
              ["widthCm", "Roll width"],
              ["stretch", "true / false"],
              ["colors", "Keys or names, English or Arabic"],
              ["maxPrice", "Highest price per unit, EGP"],
              ["quantity", "Quantity needed, for the price tier and minimum order"],
              ["regularSupplyOnly", "Only regularly restocked fabrics"],
              ["text", "Name, article code or description"],
              ["limit", "Number of results, default 10, max 50"],
            ].map(([k, v]) => <tr key={k}><th style={{ width: 200 }}><code>{k}</code></th><td>{v}</td></tr>)}
          </tbody>
        </table>
        <pre style={{ overflowX: "auto", background: "var(--paper)", padding: 14, borderRadius: 8, direction: "ltr" }}>{MATCH_REQUEST}</pre>
        <pre style={{ overflowX: "auto", background: "var(--paper)", padding: 14, borderRadius: 8, direction: "ltr" }}>{MATCH_RESPONSE}</pre>
      </section>

      <section className="panel section">
        <h2>2. Compare: <code>POST /api/v1/fabrics/compare</code></h2>
        <p>
          Send 2 to 4 fabric ids and, optionally, the quantity. You get the fabrics plus comparison <code>rows</code>; each row has the values
          in the same order, <code>differs</code>, and <code>best</code> (the index of the best fabric for that row, or null).
          Prices aren&apos;t ranked when the fabrics are sold in different units. Rows start with price, repeat supply, minimum order and lead time.
        </p>
        <pre style={{ overflowX: "auto", background: "var(--paper)", padding: 14, borderRadius: 8, direction: "ltr" }}>{COMPARE_REQUEST}</pre>
      </section>

      <section className="panel section">
        <h2>3. Browse: <code>GET /api/v1/fabrics</code></h2>
        <p>
          Every fabric that fits the filters, a page at a time. Filters are optional and strict: <code>garment</code>, <code>fabricType</code> (one or more),
          {" "}<code>gsmMin</code>, <code>gsmMax</code>, <code>stretch</code>, <code>colors</code> (one or more), <code>maxPrice</code>, <code>quantity</code> (price at
          this quantity; fabrics with a higher minimum order are left out), <code>regularSupplyOnly</code>, <code>text</code>. Sort with <code>sort</code>
          {" "}(<code>suited</code>, <code>price</code>, <code>weight</code>, <code>weight_desc</code>, <code>newest</code>); page with <code>limit</code> (24, up to 50) and
          {" "}<code>page</code>. The response has <code>total</code>, <code>nextPage</code>, the fabrics (same object as below) and <code>facets</code>: counts per
          fabric type, colour and weight band, each ignoring its own filter.
        </p>
        <pre style={{ overflowX: "auto", background: "var(--paper)", padding: 14, borderRadius: 8, direction: "ltr" }}>{BROWSE_REQUEST}</pre>
      </section>

      <section className="panel section">
        <h2>4. More</h2>
        <ul>
          <li><code>GET /api/v1/fabrics/&#123;id&#125;?quantity=300</code>: one fabric</li>
          <li><code>GET /api/v1/reference</code>: allowed fabric type, structure, garment and colour keys</li>
        </ul>
      </section>

      <section className="panel section">
        <h2>What each fabric includes</h2>
        <table className="table"><tbody>{FIELDS.map(([k, v]) => <tr key={k}><th style={{ width: 200 }}><code>{k}</code></th><td>{v}</td></tr>)}</tbody></table>
      </section>

      <section className="panel section">
        <h2>Errors</h2>
        <p>Errors return JSON: <code>{"{ \"error\": { \"code\", \"message\", \"details\" } }"}</code>. 400 invalid input, 401 missing or revoked key, 404 not found.</p>
      </section>

      <p className="meta"><Link href="/">Venduo fabrics</Link></p>
    </main>
  );
}
