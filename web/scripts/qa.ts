/*
 * End-to-end checks against a running server: pages, the brand catalog and search, the Venduo
 * catalog form API, Excel import, requests and the public API.
 * Run on a test database only (it adds fabrics, keys and requests):
 *   npm run qa -- http://localhost:3100
 */
import ExcelJS from "exceljs";
import { CatalogIndex, inScope, passes, sortedResults, type Ctx } from "../src/lib/brand/engine";
import { buildScope } from "../src/lib/brand/scopes";
import type { Catalog } from "../src/lib/catalog-types";

const BASE = process.argv[2] ?? "http://localhost:3100";
let pass = 0;
const fails: string[] = [];
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (ok) pass++;
  else fails.push(`${name} -> ${typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 300)}`);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
};

/** A client with its own role cookie. */
function client() {
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const isForm = body instanceof FormData;
    const res = await fetch(BASE + path, {
      method,
      redirect: "manual",
      headers: { ...(cookie ? { cookie } : {}), ...(body && !isForm ? { "content-type": "application/json" } : {}), ...headers },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const type = res.headers.get("content-type") ?? "";
    const data = type.includes("json") ? await res.json() : type.includes("text") ? await res.text() : await res.arrayBuffer();
    return { status: res.status, data };
  };
  return { call, as: (role: "brand" | "venduo") => call("POST", "/api/session", { role }) };
}

async function main() {
  const brand = client();
  const ops = client();
  await brand.as("brand");
  await ops.as("venduo");

  /* ---------- pages ---------- */
  for (const p of ["/?choose=1", "/developers"]) check(`page ${p}`, (await client().call("GET", p)).status === 200);
  for (const p of ["/brand", "/brand/fabrics", "/brand/fabrics?section=fleece", "/brand/library", "/brand/requests", "/brand/compare"]) {
    check(`brand page ${p}`, (await brand.call("GET", p)).status === 200);
  }
  for (const p of ["/venduo/requests", "/venduo/suppliers", "/venduo/suppliers/1", "/venduo/suppliers/1/fabrics/new", "/venduo/suppliers/1/import", "/venduo/fabrics/1", "/venduo/api-keys"]) {
    check(`venduo page ${p}`, (await ops.call("GET", p)).status === 200);
  }
  check("brand page without a role redirects", [302, 307].includes((await client().call("GET", "/brand")).status));

  /* ---------- catalog snapshot ---------- */
  const catalog = (await brand.call("GET", "/api/catalog")).data as Catalog;
  check("catalog has 10 sections", catalog.sections.length === 10, catalog.sections.map((s) => s.id));
  const typesInSections = new Set(catalog.sections.flatMap((s) => s.types));
  // A section with no fabrics yet is hidden, so only types that have fabrics need a shown section.
  check("every fabric type in use is in a section", catalog.fabricTypes.every((t) => typesInSections.has(t.key) || !catalog.fabrics.some((f) => f.fabricType === t.key)));
  check("every fabric has a section", catalog.fabrics.every((f) => f.section), catalog.fabrics.filter((f) => !f.section).map((f) => f.ref));
  check("every fabric has prices and fibres adding to 100", catalog.fabrics.every((f) => f.p.length && Math.abs(f.fibers.reduce((t, x) => t + x.pct, 0) - 100) < 0.6));
  check("facets carry the v2 fields", catalog.fabrics.every((f) => f.facets.type === f.fabricType && Array.isArray(f.facets.perf)));
  check("no old fields in the catalog", !("categories" in catalog) && !("compositions" in catalog) && !("feels" in catalog));
  const melton = catalog.fabrics.find((f) => f.fabricType === "melton")!;
  check("melton sits in fleece and is a fleece knit", melton.section === "fleece" && melton.structure === "fleece_knit" && melton.construction === "knit");

  /* ---------- brand browsing and search ---------- */
  const idx = new CatalogIndex(catalog);
  const results = (params: Parameters<typeof buildScope>[2]) => {
    const { scope, S, qty } = buildScope(idx, "en", params, 0);
    const ctx: Ctx = { idx, scope, S, qty: qty ?? 0 };
    return { ctx, list: sortedResults(ctx) };
  };
  const bySection = results({ section: "twill" });
  check("twill section shows twill, drill, gabardine and canvas", bySection.list.length > 0 && bySection.list.every((f) => ["twill", "drill", "gabardine", "canvas"].includes(f.fabricType!)));
  const cotton50 = results({ q: "قطن 50%" }).list;
  const expected = catalog.fabrics.filter((f) => f.fibers.filter((x) => x.fiber === "cotton").reduce((t, x) => t + x.pct, 0) >= 50);
  check("search قطن 50% = fabrics with 50% cotton or more", cotton50.length === expected.length && cotton50.length > 0, `${cotton50.length} vs ${expected.length}`);
  check("search جينز = denim", results({ q: "جينز" }).list.every((f) => f.fabricType === "denim"));
  check("search بوبلين finds poplin", results({ q: "بوبلين" }).list.some((f) => f.fabricType === "poplin"));
  check("search ميلتون اسود = black fleece (brushed or loop back)", (() => { const l = results({ q: "ميلتون اسود" }).list; return l.length > 0 && l.every((f) => f.section === "fleece" && f.col.includes("black")); })());
  check("search هوديز = fabrics for hoodies", results({ q: "هوديز" }).list.every((f) => f.prod.includes("hoodies")));
  // Market words and Arabic prefixes.
  const types = (q: string) => new Set(results({ q }).list.map((f) => f.fabricType));
  check("ميلتون = brushed and loop back", types("ميلتون").has("melton") && types("ميلتون").has("french_terry"));
  check("ميلتون موبر = brushed only", [...types("ميلتون موبر")].join() === "melton");
  check("ميلتون حلقات = loop back only", [...types("ميلتون حلقات")].join() === "french_terry");
  check("للفساتين is understood (prefix)", results({ q: "قماش للفساتين" }).list.length > 0 && results({ q: "قماش للفساتين" }).list.every((f) => f.prod.includes("dresses")));
  check("ترينج = fleece family", results({ q: "قماش ترينج" }).list.every((f) => f.section === "fleece") && results({ q: "قماش ترينج" }).list.length > 0);
  check("بولو = piqué", [...types("بولو")].join() === "pique");
  check("شينو = twill section", results({ q: "شينو" }).list.every((f) => f.section === "twill"));
  check("مش بيتكرمش = wrinkle-resistant", results({ q: "مش بيتكرمش" }).list.length > 0 && results({ q: "مش بيتكرمش" }).list.every((f) => f.performance.includes("wrinkle_resistant")));
  check("ستان لامع = shiny satin", results({ q: "ستان لامع" }).list.length > 0);
  check("قطن 100 = 100% cotton, not 100 gsm", results({ q: "ميلتون قطن 100" }).list.every((f) => f.composition.pure && f.composition.mainFiber === "cotton"));
  const cheap = results({ q: "قماش رخيص للتيشيرتات" });
  check("رخيص sorts by price", cheap.ctx.S.sort === "price");
  const tees = results({ q: "تيشيرت قطن" }).list;
  check("تيشيرت: rib comes after body fabric", tees.findIndex((f) => f.section === "rib") > tees.findIndex((f) => f.section === "tees"));
  check("an unknown word ranks, it doesn't empty the list", results({ q: "ريب للياقه الجديده" }).list.length > 0);

  // A section filter: fleece back of fabric = French terry.
  const fleece = results({ section: "fleece" });
  fleece.ctx.S.x.type = ["french_terry"];
  check("fleece filter: French terry only", inScope(fleece.ctx).filter((f) => passes(fleece.ctx, f)).every((f) => f.fabricType === "french_terry"));
  const sport = results({ section: "sport" });
  sport.ctx.S.x.perf = ["moisture_wicking"];
  check("sport filter: moisture-wicking", inScope(sport.ctx).filter((f) => passes(sport.ctx, f)).every((f) => f.performance.includes("moisture_wicking")));
  const finder = results({ finder: encodeURIComponent(JSON.stringify({ prod: "hoodies", fab: "melton", ans: { hoodieWarmthSimple: 1 }, qty: null })) });
  check("finder: extra-warm hoodie = melton", finder.list.length > 0 && finder.list.every((f) => f.fabricType === "melton"));

  /* ---------- server search ---------- */
  const s1 = (await brand.call("GET", "/api/fabrics?q=" + encodeURIComponent("قطن 50%"))).data as { total: number };
  check("server search قطن 50% matches the brand search", s1.total === expected.length, s1);
  const s2 = (await brand.call("GET", "/api/fabrics?section=denim")).data as { items: { fabricType: { key: string } | null }[] };
  check("server search by section", s2.items.length > 0 && s2.items.every((i) => i.fabricType?.key === "denim"));
  check("sections endpoint", ((await brand.call("GET", "/api/sections")).data as { sections: unknown[] }).sections.length === 11);
  check("old categories endpoint is gone", (await brand.call("GET", "/api/categories")).status === 404);
  const fab = (await brand.call("GET", `/api/fabrics/${melton.id}`)).data as { fabric: { section: { id: string }; fabricType: { key: string }; unit: string; samples: unknown[] } };
  check("fabric endpoint has section, type, unit and samples", fab.fabric.section?.id === "fleece" && fab.fabric.fabricType?.key === "melton" && !!fab.fabric.unit && fab.fabric.samples.length > 0, fab);

  /* ---------- Venduo catalog form ---------- */
  const input = {
    supplierRef: `QA-${Date.now()}`, nameEn: "QA Roll Jersey", nameAr: "جيرسيه تيست", fabricTypeKey: "single_jersey",
    gsm: 180, widthCm: 180, widthForm: "tubular", fibers: [{ fiber: "cotton", pct: 95 }, { fiber: "elastane", pct: 5 }],
    finishStateKey: "dyed", patternTypeKey: "solid", colorKeys: ["black", "white"], endUses: ["t-shirts"], performance: ["anti_pilling"],
    attributes: { yarn: "combed" },
    offer: { unit: "roll", rollSize: 25, rollSizeUnit: "kg", moq: 1, repeatSupply: "regular", prices: [{ minQty: 1, price: 4500 }, { minQty: 5, price: 4300 }] },
    samples: ["swatch"],
  };
  const created = await ops.call("POST", "/api/venduo/suppliers/3/fabrics", input);
  check("create a fabric sold by the roll", created.status === 200, created.data);
  const newId = (created.data as { id: number }).id;
  const after = (await brand.call("GET", "/api/catalog")).data as Catalog;
  const nf = after.fabrics.find((f) => f.id === newId);
  check("new fabric shows in the tees section, per roll", nf?.section === "tees" && nf.unit === "roll" && nf.roll === 25 && nf.rollUnit === "kg" && nf.compEn.includes("95% cotton"), nf);
  check("new fabric stretch from elastane", nf?.stretch === "two_way" && nf.stretchStated === false);
  const edit = (await ops.call("GET", `/venduo/fabrics/${newId}`)).status;
  check("edit page opens for the new fabric", edit === 200);
  const updated = await ops.call("PUT", `/api/venduo/fabrics/${newId}`, { ...input, nameEn: "QA Roll Jersey 2", colorKeys: ["black"], offer: { ...input.offer, unit: "kg", rollSizeUnit: "kg" } });
  check("update the fabric", updated.status === 200, updated.data);
  const nf2 = ((await brand.call("GET", "/api/catalog")).data as Catalog).fabrics.find((f) => f.id === newId);
  check("update applied (name, colours, unit)", nf2?.nameEn === "QA Roll Jersey 2" && nf2.col.join() === "black" && nf2.unit === "kg");
  const bad = await ops.call("POST", "/api/venduo/suppliers/3/fabrics", { ...input, supplierRef: "QA-BAD", fibers: [{ fiber: "cotton", pct: 80 }] });
  check("composition not adding to 100 is refused", bad.status === 400);
  const badType = await ops.call("POST", "/api/venduo/suppliers/3/fabrics", { ...input, supplierRef: "QA-BAD2", fabricTypeKey: "velvet" });
  check("unknown fabric type is refused", badType.status === 400);
  const rollNoSize = await ops.call("POST", "/api/venduo/suppliers/3/fabrics", { ...input, supplierRef: "QA-BAD3", offer: { ...input.offer, rollSize: null } });
  check("selling by the roll needs the roll size", rollNoSize.status === 400);
  const hide = await ops.call("PATCH", `/api/venduo/fabrics/${newId}`, { isActive: false });
  const hidden = !((await brand.call("GET", "/api/catalog")).data as Catalog).fabrics.some((f) => f.id === newId);
  check("hiding removes it from the brand catalog", hide.status === 200 && hidden);

  /* ---------- Excel import ---------- */
  const tpl = await ops.call("GET", "/api/venduo/import-template");
  check("template downloads", tpl.status === 200 && tpl.data instanceof ArrayBuffer);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(tpl.data as ArrayBuffer);
  const sheet = wb.getWorksheet("Fabrics")!;
  const headers = (sheet.getRow(1).values as string[]).slice(1);
  const row = (values: Record<string, string | number>) => sheet.addRow(headers.map((h) => values[h] ?? ""));
  const ref = `QX-${Date.now()}`;
  row({ article_code: ref, name_en: "QA Excel Fleece", name_ar: "ميلتون إكسل", fabric_type: "ميلتون موبر", composition: "80% قطن، 20% بوليستر", gsm: 330, unit: "kg", roll_size: 25, moq: 25, repeat_supply: "regular", colors: "black, رمادي", garments: "hoodies", price_1_min: 25, price_1: 240, details: "yarn=combed; print=screen|dtf" });
  row({ article_code: `${ref}-bad`, name_en: "Bad", name_ar: "غلط", fabric_type: "velvet", composition: "100% cotton", unit: "m", repeat_supply: "regular", price_1_min: 1 });
  const file = Buffer.from(await wb.xlsx.writeBuffer());
  const form = () => { const f = new FormData(); f.append("file", new Blob([file]), "c.xlsx"); return f; };
  const preview = (await ops.call("POST", "/api/venduo/suppliers/3/import", form())).data as { created: number; failed: number; committed: boolean };
  check("import preview: 1 to add, 1 with problems, nothing saved", preview.created === 1 && preview.failed === 1 && !preview.committed, preview);
  const commit = (await ops.call("POST", "/api/venduo/suppliers/3/import?commit=1", form())).data as { committed: boolean };
  const imported = ((await brand.call("GET", "/api/catalog")).data as Catalog).fabrics.find((f) => f.ref === ref);
  check("import: missing shrinkage = 2% when there is polyester", imported?.shr === 2, imported?.shr);
  check("import saved the valid row as melton with its details", commit.committed && imported?.fabricType === "melton" && imported.col.length === 2 && imported.attrs.yarn === "combed", imported);

  /* ---------- requests ---------- */
  const reqFabric = catalog.fabrics.find((f) => f.sample)!;
  const sample = await brand.call("POST", "/api/brand/requests", { type: "sample", items: [{ fabricId: reqFabric.id }], deliveryAddress: "QA address", sampleSize: "A4 swatch" });
  check("sample request", sample.status === 200, sample.data);
  const quote = await brand.call("POST", "/api/brand/requests", { type: "quote", items: [{ fabricId: reqFabric.id }], quantity: 100 });
  check("price request", quote.status === 200, quote.data);
  const mine = (await brand.call("GET", "/api/brand/requests")).data as { requests: { items: { unit: string; image: string | null }[] }[] };
  check("requests carry unit and picture", mine.requests.length > 0 && mine.requests.every((r) => r.items.every((i) => !!i.unit && !!i.image)), mine.requests[0]);

  /* ---------- public API ---------- */
  const live = ((await ops.call("POST", "/api/venduo/api-keys", { name: "qa live", mode: "live" })).data as { key: { key: string } }).key.key;
  const test = ((await ops.call("POST", "/api/venduo/api-keys", { name: "qa test", mode: "test" })).data as { key: { key: string } }).key.key;
  const pub = (path: string, key: string, body?: unknown) => client().call(body ? "POST" : "GET", path, body, { authorization: `Bearer ${key}` });
  check("API refuses a request without a key", (await client().call("GET", "/api/v1/reference")).status === 401);
  const reference = (await pub("/api/v1/reference", live)).data as Record<string, unknown[]>;
  check("reference lists fabric types and structures, no categories", reference.fabricTypes?.length === 26 && reference.structures?.length === 12 && !("categories" in reference));
  const m1 = (await pub("/api/v1/fabrics/match", live, { fabricType: ["melton", "french_terry"], composition: "80% cotton, 20% polyester", gsm: 320 })).data as { matches: { fabric: Record<string, unknown> & { fabricType: { key: string } } }[] };
  check("match by fabric type", m1.matches.length > 0 && m1.matches.every((m) => ["melton", "french_terry"].includes(m.fabric.fabricType.key)));
  check("match output has no category", m1.matches.every((m) => !("category" in m.fabric)) && m1.matches.every((m) => !!m.fabric.structure));
  check("unknown fabric type is a 400", (await pub("/api/v1/fabrics/match", live, { fabricType: "velvet" })).status === 400);
  check("old category field is ignored, not used", (await pub("/api/v1/fabrics/match", live, { category: "fleece", limit: 50 })).status === 200);
  const m2 = (await pub("/api/v1/fabrics/match", test, { fabricType: "denim" })).data as { mode: string; matches: { fabric: { fabricType: { key: string }; photo: { url: string } } }[] };
  check("test key: fixed catalog, denim matches", m2.mode === "test" && m2.matches.length > 0 && m2.matches.every((m) => m.fabric.fabricType.key === "denim" && !!m.fabric.photo.url));
  const ids = m1.matches.slice(0, 2).map((m) => m.fabric.id as number);
  const cmp = (await pub("/api/v1/fabrics/compare", live, { ids })).data as { rows: { field: string }[] };
  check("compare has a fabric type row", cmp.rows.some((r) => r.field === "fabricType"));
  check("compare has a lead time row", cmp.rows.some((r) => r.field === "leadTimeDays"));
  type Browse = { total: number; nextPage: number | null; notes: string[]; fabrics: { id: number; weightGsm: number; fabricType: { key: string } }[]; facets: { fabricType: { key: string; count: number }[]; colors: { key: string; count: number }[]; weightBands: { count: number }[] } };
  const b1 = (await pub("/api/v1/fabrics?garment=hoodies&limit=2", live)).data as Browse;
  check("browse: hoodies, a page of 2, total and facets", b1.fabrics.length <= 2 && b1.total >= b1.fabrics.length && (b1.total > 2 ? b1.nextPage === 2 : b1.nextPage === null) && b1.facets.weightBands.length === 4, b1);
  const b2 = (await pub("/api/v1/fabrics?fabricType=melton,french_terry&sort=weight&limit=50", live)).data as Browse;
  check("browse: fabric types and weight order", b2.fabrics.every((f) => ["melton", "french_terry"].includes(f.fabricType.key)) && b2.fabrics.every((f, i, a) => !i || a[i - 1].weightGsm <= f.weightGsm));
  const b3 = (await pub("/api/v1/fabrics?garment=sweatshirts&colors=black", live)).data as Browse;
  check("browse: sweatshirts read as hoodies, colour counts ignore their own filter", b3.notes.some((n) => n.includes("hoodies")) && b3.facets.colors.length > 1);
  check("browse: unknown colour is a 400", (await pub("/api/v1/fabrics?colors=rainbow", live)).status === 400);
  check("openapi documents fabricType", JSON.stringify((await client().call("GET", "/api/v1/openapi.json")).data).includes('"fabricType"'));

  console.log(`\n${pass}/${pass + fails.length} passed`);
  if (fails.length) {
    console.log("\nFailures:\n" + fails.join("\n"));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
