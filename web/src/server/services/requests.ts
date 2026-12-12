import { and, asc, count, desc, eq, inArray, ne, notInArray, sql, type SQL } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "@/db";
import type { RequestEventDetails } from "@/db/schema";
import {
  allowedStatuses,
  CLOSED,
  publicStatus,
  type RequestStatus,
  type RequestType,
} from "@/lib/request-status";
import type { CurrentUser } from "../current-user";
import { NotFoundError, ValidationError } from "../errors";

/*
 * Brand requests (sample, price, purchase, reorder). They come to the Venduo team, which deals
 * with the supplier; the supplier ships straight to the brand. One request per supplier.
 */

const { requests, requestItems, requestEvents, fabrics, suppliers, colors } = schema;

/** The fabric's ready offer, its sale unit, its section picture, and whether it has samples. */
const READY_OFFER = sql`(select o.id from fabric_offers o where o.fabric_id = "fabrics"."id" and o.kind = 'ready' order by o.id limit 1)`;
const unitSql = sql<"m" | "kg" | "roll">`(select o.unit from fabric_offers o where o.id = ${READY_OFFER})`;
const imageSql = sql<string | null>`(select s.image from section_types st join sections s on s.key = st.section_key
  where st.fabric_type_key = "fabrics"."fabric_type_key" order by s.sort limit 1)`;
const hasSamplesSql = sql<boolean>`exists (select 1 from sample_options so where so.fabric_id = "fabrics"."id")`;

/** A brand can cancel until the Venduo team has ordered from the supplier. */
const CANCELLABLE: RequestStatus[] = ["new", "contacting_supplier"];

export type CreateRequestInput = {
  type: RequestType;
  /** variantId: the exact supplier colour, when the brand picked one; it sets colorId too. */
  items: {
    fabricId: number; colorId?: number | null; variantId?: number | null;
    /** A trim line (rib, derby, collars and cuffs): its own quantity, and the body fabric whose colour it takes. */
    quantity?: number | null; trimOf?: number | null;
  }[];
  quantity?: number | null;
  neededBy?: string | null;
  sampleSize?: string | null;
  deliveryAddress?: string;
  note?: string;
  sourceRequestId?: number | null;
};

export async function createRequests(user: CurrentUser & { brandExternalId: string }, input: CreateRequestInput) {
  if (!input.items.length) throw new ValidationError("Pick at least one fabric");
  const ids = [...new Set(input.items.map((i) => i.fabricId))];
  const found = await db
    .select({ id: fabrics.id, supplierId: fabrics.supplierId, sampleAvailable: hasSamplesSql, nameEn: fabrics.nameEn })
    .from(fabrics)
    .where(and(inArray(fabrics.id, ids), eq(fabrics.isActive, true)));
  if (found.length !== ids.length) throw new NotFoundError("Fabric");

  // A trim line rides with its body fabric: that fabric is in the request and sells this trim.
  const trimLines = input.items.filter((i) => i.trimOf);
  if (trimLines.length) {
    const links = await db
      .select({ fabricId: schema.fabricTrims.fabricId, trimId: schema.fabricTrims.trimId })
      .from(schema.fabricTrims)
      .where(inArray(schema.fabricTrims.trimId, trimLines.map((i) => i.fabricId)));
    for (const item of trimLines) {
      if (!input.items.some((i) => !i.trimOf && i.fabricId === item.trimOf)) throw new ValidationError("A trim goes with a fabric in the same request");
      if (!links.some((l) => l.fabricId === item.trimOf && l.trimId === item.fabricId)) throw new ValidationError("That trim isn't sold with this fabric");
      if (!item.quantity || item.quantity <= 0) throw new ValidationError("Enter a quantity for each trim");
    }
  }

  if (input.type === "sample") {
    const sampled = new Set(input.items.filter((i) => !i.trimOf).map((i) => i.fabricId));
    const noSample = found.filter((f) => sampled.has(f.id) && !f.sampleAvailable);
    if (noSample.length) throw new ValidationError(`No sample available for: ${noSample.map((f) => f.nameEn).join(", ")}`);
  } else {
    if (!input.quantity || input.quantity <= 0) throw new ValidationError("Quantity is required");
    // Below the minimum order is allowed: the brand is warned, and the team settles it with the supplier.
  }
  // Samples need an address; for purchases the brand's address comes from its platform account.
  if (input.type === "sample" && !input.deliveryAddress?.trim()) throw new ValidationError("Delivery address is required");
  if (input.sourceRequestId) await getOwnRequest(user.brandExternalId, input.sourceRequestId);

  // A picked supplier colour must be one of the fabric's; it decides our colour too.
  const variantIds = input.items.map((i) => i.variantId).filter((v): v is number => !!v);
  const variantRows = variantIds.length
    ? await db.select({ id: schema.fabricVariants.id, fabricId: schema.fabricVariants.fabricId, colorId: schema.fabricVariants.colorId }).from(schema.fabricVariants).where(inArray(schema.fabricVariants.id, variantIds))
    : [];
  for (const item of input.items) {
    if (!item.variantId) continue;
    // A trim takes its body fabric's colour, so its variant is one of that fabric's.
    const v = variantRows.find((x) => x.id === item.variantId && x.fabricId === (item.trimOf ?? item.fabricId));
    if (!v) throw new ValidationError("That colour isn't offered for this fabric");
    item.colorId = v.colorId;
  }

  // Group items by supplier: one request each.
  const supplierOf = new Map(found.map((f) => [f.id, f.supplierId]));
  const bySupplier = new Map<number, CreateRequestInput["items"]>();
  for (const item of input.items) {
    const sid = supplierOf.get(item.fabricId)!;
    bySupplier.set(sid, [...(bySupplier.get(sid) ?? []), item]);
  }

  return db.transaction(async (tx) => {
    const created: number[] = [];
    for (const [supplierId, items] of bySupplier) {
      const [req] = await tx
        .insert(requests)
        .values({
          brandExternalId: user.brandExternalId,
          createdByExternalId: user.userExternalId,
          supplierId,
          type: input.type,
          quantity: input.type === "sample" ? null : input.quantity,
          neededBy: input.neededBy || null,
          sampleSize: input.type === "sample" ? input.sampleSize || null : null,
          deliveryAddress: input.deliveryAddress?.trim() ?? "",
          note: input.note?.trim() ?? "",
          sourceRequestId: input.sourceRequestId ?? null,
        })
        .returning({ id: requests.id });
      await tx.insert(requestItems).values(items.map((i) => ({ requestId: req.id, fabricId: i.fabricId, colorId: i.colorId ?? null, variantId: i.variantId ?? null, quantity: i.quantity ?? null, trimOf: i.trimOf ?? null })));
      await tx.insert(requestEvents).values({
        requestId: req.id,
        kind: "created",
        status: "new",
        visibleToBrand: true,
        authorRole: "brand",
        authorExternalId: user.userExternalId,
      });
      created.push(req.id);
    }
    return { requestIds: created };
  });
}

/* ---------- Loading ---------- */

const requestColumns = {
  request: requests,
  supplier: { id: suppliers.id, slug: suppliers.slug, nameEn: suppliers.nameEn, nameAr: suppliers.nameAr, logo: suppliers.logo, managedBy: suppliers.managedBy },
};

type RequestRow = Awaited<ReturnType<typeof selectRequests>>[number];

async function withItems(rows: RequestRow[]) {
  if (!rows.length) return [];
  const items = await db
    .select({
      requestId: requestItems.requestId,
      fabricId: fabrics.id,
      nameEn: fabrics.nameEn,
      nameAr: fabrics.nameAr,
      supplierRef: fabrics.supplierRef,
      unit: unitSql,
      image: imageSql,
      color: { id: colors.id, nameEn: colors.nameEn, nameAr: colors.nameAr, swatch: colors.swatch },
      // The supplier's code for the colour asked for, so the team orders the right shade.
      colorCode: schema.fabricVariants.supplierColorCode,
      variantId: requestItems.variantId,
      quantity: requestItems.quantity,
      trimOf: requestItems.trimOf,
    })
    .from(requestItems)
    .innerJoin(fabrics, eq(fabrics.id, requestItems.fabricId))
    .leftJoin(colors, eq(colors.id, requestItems.colorId))
    .leftJoin(schema.fabricVariants, eq(schema.fabricVariants.id, requestItems.variantId))
    .where(inArray(requestItems.requestId, rows.map((r) => r.request.id)))
    .orderBy(asc(requestItems.id));
  return rows.map((r) => ({
    ...r.request,
    supplier: r.supplier,
    publicStatus: publicStatus(r.request.type, r.request.status),
    items: items.filter((i) => i.requestId === r.request.id).map(({ requestId: _r, color, ...i }) => ({ ...i, color: color?.id ? color : null })),
  }));
}

function selectRequests(where: SQL | undefined) {
  return db
    .select(requestColumns)
    .from(requests)
    .innerJoin(suppliers, eq(suppliers.id, requests.supplierId))
    .where(where)
    .orderBy(desc(requests.updatedAt));
}

function events(requestId: number, brandView: boolean) {
  return db
    .select()
    .from(requestEvents)
    .where(and(eq(requestEvents.requestId, requestId), brandView ? eq(requestEvents.visibleToBrand, true) : undefined))
    .orderBy(asc(requestEvents.createdAt), asc(requestEvents.id));
}

/* ---------- Brand side ---------- */

/** The brand's requests, each with the latest note the team shared (message, price or tracking). */
export async function listBrandRequests(brandId: string) {
  const list = await withItems(await selectRequests(eq(requests.brandExternalId, brandId)));
  if (!list.length) return [];
  const notes = await db
    .select({ requestId: requestEvents.requestId, kind: requestEvents.kind, body: requestEvents.body, details: requestEvents.details })
    .from(requestEvents)
    .where(and(
      inArray(requestEvents.requestId, list.map((r) => r.id)),
      eq(requestEvents.visibleToBrand, true),
      inArray(requestEvents.kind, ["message", "update"]),
      ne(requestEvents.authorRole, "brand"),
    ))
    .orderBy(desc(requestEvents.createdAt), desc(requestEvents.id));
  return list.map(({ status: _internal, ...r }) => ({
    ...r,
    supplier: { id: r.supplier.id, slug: r.supplier.slug, nameEn: r.supplier.nameEn, nameAr: r.supplier.nameAr, logo: r.supplier.logo },
    latestNote: notes.find((n) => n.requestId === r.id) ?? null,
  }));
}

export type BrandRequestCard = Awaited<ReturnType<typeof listBrandRequests>>[number];

async function getOwnRequest(brandId: string, id: number) {
  const [row] = await selectRequests(and(eq(requests.id, id), eq(requests.brandExternalId, brandId)));
  if (!row) throw new NotFoundError("Request");
  return row;
}

/** A request as the brand sees it: internal status and internal notes are left out. */
export async function getBrandRequest(brandId: string, id: number) {
  const [req] = await withItems([await getOwnRequest(brandId, id)]);
  const timeline = await events(id, true);
  const { status: _internal, ...visible } = req;
  return {
    ...visible,
    canCancel: CANCELLABLE.includes(req.status),
    supplier: { id: req.supplier.id, slug: req.supplier.slug, nameEn: req.supplier.nameEn, nameAr: req.supplier.nameAr, logo: req.supplier.logo },
    events: timeline.map((e) => ({
      id: e.id,
      kind: e.kind,
      publicStatus: e.status ? publicStatus(req.type, e.status) : null,
      body: e.body,
      details: e.details,
      fromBrand: e.authorRole === "brand",
      createdAt: e.createdAt,
    })),
  };
}

export async function addBrandMessage(user: CurrentUser & { brandExternalId: string }, id: number, body: string) {
  await getOwnRequest(user.brandExternalId, id);
  if (!body.trim()) throw new ValidationError("Message is empty");
  await db.insert(requestEvents).values({
    requestId: id,
    kind: "message",
    body: body.trim(),
    visibleToBrand: true,
    authorRole: "brand",
    authorExternalId: user.userExternalId,
  });
  await db.update(requests).set({ updatedAt: new Date() }).where(eq(requests.id, id));
}

export async function cancelBrandRequest(user: CurrentUser & { brandExternalId: string }, id: number) {
  const { request } = await getOwnRequest(user.brandExternalId, id);
  if (!CANCELLABLE.includes(request.status)) {
    throw new ValidationError("This request can no longer be cancelled");
  }
  await setStatus(db, id, request.type, request.status, "cancelled", { role: "brand", id: user.userExternalId });
}

/** The brand confirms delivery of a shipped request. */
export async function markReceived(user: CurrentUser & { brandExternalId: string }, id: number) {
  const { request } = await getOwnRequest(user.brandExternalId, id);
  if (request.status !== "shipped") throw new ValidationError("Only shipped requests can be marked as received");
  await setStatus(db, id, request.type, request.status, "delivered", { role: "brand", id: user.userExternalId });
}

export async function brandOpenCount(brandId: string) {
  const [row] = await db
    .select({ n: count() })
    .from(requests)
    .where(and(eq(requests.brandExternalId, brandId), notInArray(requests.status, ["delivered", "cancelled"])));
  return row.n;
}

/* ---------- Venduo team side ---------- */

export async function listRequests(f: { status?: RequestStatus; type?: RequestType; open?: boolean } = {}) {
  const where = and(
    f.status ? eq(requests.status, f.status) : undefined,
    f.type ? eq(requests.type, f.type) : undefined,
    f.open ? notInArray(requests.status, CLOSED) : undefined,
  );
  return withItems(await selectRequests(where));
}

export async function getRequest(id: number) {
  const [row] = await selectRequests(eq(requests.id, id));
  if (!row) throw new NotFoundError("Request");
  const [req] = await withItems([row]);
  return { ...req, events: await events(id, false) };
}

export type UpdateRequestInput = {
  status?: RequestStatus;
  quotedPrice?: number | null;
  quoteValidUntil?: string | null;
  trackingNumber?: string | null;
};

export async function updateRequest(user: CurrentUser, id: number, input: UpdateRequestInput) {
  const [current] = await db.select().from(requests).where(eq(requests.id, id));
  if (!current) throw new NotFoundError("Request");
  const actor = { role: "venduo" as const, id: user.userExternalId };

  const fields: Partial<typeof requests.$inferInsert> = {};
  if (input.quotedPrice !== undefined && input.quotedPrice !== current.quotedPrice) fields.quotedPrice = input.quotedPrice;
  if (input.quoteValidUntil !== undefined && (input.quoteValidUntil || null) !== current.quoteValidUntil) fields.quoteValidUntil = input.quoteValidUntil || null;
  if (input.trackingNumber !== undefined && (input.trackingNumber?.trim() || null) !== current.trackingNumber) fields.trackingNumber = input.trackingNumber?.trim() || null;
  const priceAfter = "quotedPrice" in fields ? fields.quotedPrice : current.quotedPrice;
  if (current.type === "quote" && (input.status ?? current.status) === "answered" && priceAfter == null) {
    throw new ValidationError("Add the price before sending the answer");
  }

  await db.transaction(async (tx) => {
    if (Object.keys(fields).length) {
      await tx.update(requests).set(fields).where(eq(requests.id, id));
      await tx.insert(requestEvents).values({
        requestId: id,
        kind: "update",
        details: fields as RequestEventDetails,
        visibleToBrand: true,
        authorRole: "venduo",
        authorExternalId: user.userExternalId,
      });
    }
    if (input.status && input.status !== current.status) {
      await setStatus(tx, id, current.type, current.status, input.status, actor);
    }
  });
  return getRequest(id);
}

async function setStatus(
  tx: Tx | Db,
  id: number,
  type: RequestType,
  from: RequestStatus,
  to: RequestStatus,
  actor: { role: "brand" | "venduo"; id: string },
) {
  if (!allowedStatuses(type).includes(to)) throw new ValidationError(`Status "${to}" does not apply to ${type} requests`);
  await tx.update(requests).set({ status: to }).where(eq(requests.id, id));
  // The brand sees the step only when its own, simpler status changes.
  const visible = publicStatus(type, from) !== publicStatus(type, to);
  await tx.insert(requestEvents).values({
    requestId: id,
    kind: "status",
    status: to,
    visibleToBrand: visible,
    authorRole: actor.role,
    authorExternalId: actor.id,
  });
}

export async function addTeamMessage(user: CurrentUser, id: number, body: string, visibleToBrand: boolean) {
  const [current] = await db.select({ id: requests.id }).from(requests).where(eq(requests.id, id));
  if (!current) throw new NotFoundError("Request");
  if (!body.trim()) throw new ValidationError("Message is empty");
  await db.insert(requestEvents).values({
    requestId: id,
    kind: "message",
    body: body.trim(),
    visibleToBrand,
    authorRole: "venduo",
    authorExternalId: user.userExternalId,
  });
  await db.update(requests).set({ updatedAt: new Date() }).where(eq(requests.id, id));
}

export async function newRequestCount() {
  const [row] = await db.select({ n: count() }).from(requests).where(eq(requests.status, "new"));
  return row.n;
}
