/*
 * Loads demo data: the 66 fictional fabrics and 6 suppliers from the prototype, plus a demo
 * brand library and a few requests. Run with `npm run db:seed`. It wipes existing data first.
 */
import "dotenv/config";
import { sql } from "drizzle-orm";
import { db, schema } from "../index";
import { DEMO_USERS } from "../../server/demo-users";
import catalog from "./catalog.json";

const brand = DEMO_USERS.brand;
const ops = DEMO_USERS.venduo;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);

async function main() {
  // On deploys the seed runs with --if-empty, so existing data is never wiped.
  if (process.argv.includes("--if-empty")) {
    const [{ n }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from categories`)).rows;
    if (n > 0) {
      console.log("Database already has data; seed skipped.");
      return;
    }
  }
  await db.execute(sql`TRUNCATE request_events, request_items, requests, saved_fabrics, collections,
    fabric_media, fabric_colors, fabric_prices, fabrics, suppliers, garments, feels, compositions, colors,
    category_filters, categories RESTART IDENTITY CASCADE`);

  await db.insert(schema.categories).values(
    catalog.categories.map(({ filters: _filters, ...c }) => c as typeof schema.categories.$inferInsert),
  );
  await db.insert(schema.categoryFilters).values(
    catalog.categories.flatMap((c) =>
      c.filters.map((f, sort) => ({ ...f, categoryId: c.id, sort }) as typeof schema.categoryFilters.$inferInsert),
    ),
  );
  const colorRows = await db.insert(schema.colors).values(catalog.colors).returning();
  const colorId = new Map(colorRows.map((c) => [c.key, c.id]));
  await db.insert(schema.garments).values(catalog.garments);
  await db.insert(schema.compositions).values(catalog.compositions);
  await db.insert(schema.feels).values(catalog.feels);

  const supplierRows = await db
    .insert(schema.suppliers)
    .values(catalog.suppliers.map(({ ini: _ini, ...s }) => s as typeof schema.suppliers.$inferInsert))
    .returning();
  const supplierId = new Map(supplierRows.map((s) => [s.slug, s.id]));

  // Fabrics keep the prototype's ids so demo data below can refer to them.
  const fabricId = new Map<number, number>();
  for (const f of catalog.fabrics) {
    const [row] = await db
      .insert(schema.fabrics)
      .values({
        supplierId: supplierId.get(f.supplier)!,
        categoryId: f.category,
        supplierRef: f.supplierRef,
        nameEn: f.nameEn,
        nameAr: f.nameAr,
        unit: f.unit as "m" | "kg",
        gsm: f.gsm,
        widthCm: f.widthCm,
        compositionEn: f.compositionEn,
        compositionAr: f.compositionAr,
        compositionKey: f.compositionKey,
        shrinkagePct: f.shrinkagePct,
        sanforized: f.sanforized,
        moq: f.moq,
        rollSize: f.rollSize,
        sampleAvailable: f.sampleAvailable,
        repeatSupply: f.repeatSupply as "regular" | "limited" | "leftover",
        garments: f.garments,
        feels: f.feels,
        attributes: f.attributes,
        swatch: f.swatch,
        catalogUpdatedAt: daysAgo(f.daysSinceUpdate),
      })
      .returning({ id: schema.fabrics.id });
    fabricId.set(f.legacyId, row.id);
    await db.insert(schema.fabricPrices).values(f.prices.map((p) => ({ fabricId: row.id, ...p })));
    await db.insert(schema.fabricColors).values(f.colors.map((c) => ({ fabricId: row.id, colorId: colorId.get(c)! })));
  }

  await seedLibrary(fabricId);
  await seedRequests(fabricId, supplierId, colorId);
  await seedPopularity(fabricId);
  console.log(`Seeded ${catalog.fabrics.length} fabrics from ${catalog.suppliers.length} suppliers.`);
}

async function seedLibrary(fabricId: Map<number, number>) {
  const names = ["Hoodie FW26", "Straight jeans", "Summer 27", "Abaya capsule"];
  const rows = await db
    .insert(schema.collections)
    .values(names.map((name) => ({ brandExternalId: brand.brandExternalId!, name })))
    .returning();
  const col = new Map(rows.map((r) => [r.name, r.id]));
  const saved: [number, string][] = [
    [9, "Hoodie FW26"], [11, "Hoodie FW26"], [5, "Straight jeans"],
    [14, "Abaya capsule"], [4, "Summer 27"], [41, "Summer 27"],
  ];
  await db.insert(schema.savedFabrics).values(
    saved.map(([legacy, name]) => ({
      brandExternalId: brand.brandExternalId!,
      fabricId: fabricId.get(legacy)!,
      collectionId: col.get(name)!,
    })),
  );
}

type DemoRequest = {
  type: "sample" | "quote" | "buy" | "reorder";
  supplier: string;
  items: [number, string][];
  status: typeof schema.requestStatus.enumValues[number];
  daysAgo: number;
  extra?: Partial<typeof schema.requests.$inferInsert>;
  messages?: { body: string; visibleToBrand: boolean }[];
};

async function seedRequests(fabricId: Map<number, number>, supplierId: Map<string, number>, colorId: Map<string, number>) {
  const address = "12 Abbas El Akkad St, Nasr City, Cairo";
  const demo: DemoRequest[] = [
    // Purchases already delivered, so "order the same again" has something to repeat.
    { type: "buy", supplier: "ddw", items: [[5, "indigo"]], status: "delivered", daysAgo: 300, extra: { quantity: 400, quotedPrice: 142, deliveryAddress: address } },
    { type: "buy", supplier: "skc", items: [[9, "grey"]], status: "delivered", daysAgo: 240, extra: { quantity: 300, quotedPrice: 220, deliveryAddress: address } },
    {
      type: "sample", supplier: "skc", items: [[27, "black"], [9, "grey"]], status: "shipped", daysAgo: 5,
      extra: { sampleSize: "A4 swatch", deliveryAddress: address, trackingNumber: "Bosta 48201937" },
      messages: [{ body: "السادات أكدت العينتين وهتشحن النهارده.", visibleToBrand: false }],
    },
    {
      type: "quote", supplier: "atl", items: [[21, "grey"]], status: "answered", daysAgo: 3,
      extra: { quantity: 600, quotedPrice: 128, quoteValidUntil: daysAgo(-7).toISOString().slice(0, 10) },
      messages: [{ body: "السعر ده لـ 600 متر من نفس اللون.", visibleToBrand: true }],
    },
    { type: "buy", supplier: "ddw", items: [[5, "indigo"]], status: "new", daysAgo: 1, extra: { quantity: 400, neededBy: daysAgo(-14).toISOString().slice(0, 10), deliveryAddress: address } },
  ];

  for (const r of demo) {
    const created = daysAgo(r.daysAgo);
    const [req] = await db
      .insert(schema.requests)
      .values({
        brandExternalId: brand.brandExternalId!,
        createdByExternalId: brand.userExternalId,
        supplierId: supplierId.get(r.supplier)!,
        type: r.type,
        status: r.status,
        createdAt: created,
        updatedAt: created,
        ...r.extra,
      })
      .returning();
    await db.insert(schema.requestItems).values(
      r.items.map(([legacy, color]) => ({ requestId: req.id, fabricId: fabricId.get(legacy)!, colorId: colorId.get(color)! })),
    );
    await db.insert(schema.requestEvents).values([
      { requestId: req.id, kind: "created", status: "new", visibleToBrand: true, authorRole: "brand", authorExternalId: brand.userExternalId, createdAt: created },
      ...(r.extra?.quotedPrice != null || r.extra?.trackingNumber
        ? [{ requestId: req.id, kind: "update" as const, details: { quotedPrice: r.extra.quotedPrice ?? undefined, quoteValidUntil: r.extra.quoteValidUntil ?? undefined, trackingNumber: r.extra.trackingNumber ?? undefined }, visibleToBrand: true, authorRole: "venduo" as const, authorExternalId: ops.userExternalId, createdAt: created }]
        : []),
      ...(r.status !== "new"
        ? [{ requestId: req.id, kind: "status" as const, status: r.status, visibleToBrand: true, authorRole: "venduo" as const, authorExternalId: ops.userExternalId, createdAt: created }]
        : []),
      ...(r.messages ?? []).map((m) => ({ requestId: req.id, kind: "message" as const, ...m, authorRole: "venduo" as const, authorExternalId: ops.userExternalId, createdAt: created })),
    ]);
  }
}

/**
 * Past purchases by other (fictional) brands, so "Popular" has real orders to rank by.
 * The counts follow the prototype's illustrative numbers, scaled down.
 */
async function seedPopularity(fabricId: Map<number, number>) {
  const fabricRows = await db.select({ id: schema.fabrics.id, supplierId: schema.fabrics.supplierId, moq: schema.fabrics.moq }).from(schema.fabrics);
  let brand = 0;
  for (const { id: legacy, purchases } of catalog.popular) {
    const fabric = fabricRows.find((f) => f.id === fabricId.get(legacy))!;
    for (let i = 0; i < Math.round(purchases / 12); i++) {
      const created = daysAgo(20 + ((i * 37 + legacy) % 300));
      const [req] = await db
        .insert(schema.requests)
        .values({
          brandExternalId: `demo-brand-${(brand++ % 40) + 1}`,
          createdByExternalId: "demo-user",
          supplierId: fabric.supplierId,
          type: "buy",
          status: "delivered",
          quantity: Math.max(fabric.moq, 50) * (1 + (i % 4)),
          createdAt: created,
          updatedAt: created,
        })
        .returning({ id: schema.requests.id });
      await db.insert(schema.requestItems).values({ requestId: req.id, fabricId: fabric.id });
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
