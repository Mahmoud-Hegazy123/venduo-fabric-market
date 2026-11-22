/*
 * Request statuses. The Venduo team moves a request through internal statuses while it deals
 * with the supplier; the brand only sees a simple status derived from them, so the supplier
 * hand-off stays out of view.
 */

export const REQUEST_TYPES = ["sample", "quote", "buy", "reorder"] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];

export const STATUSES = ["new", "contacting_supplier", "answered", "ordered", "shipped", "delivered", "cancelled"] as const;
export type RequestStatus = (typeof STATUSES)[number];

/** Internal statuses each request type goes through, in order. Cancelled is allowed from any open status. */
export const FLOW: Record<RequestType, RequestStatus[]> = {
  sample: ["new", "contacting_supplier", "ordered", "shipped", "delivered"],
  quote: ["new", "contacting_supplier", "answered"],
  buy: ["new", "contacting_supplier", "ordered", "shipped", "delivered"],
  reorder: ["new", "contacting_supplier", "ordered", "shipped", "delivered"],
};

export const CLOSED: RequestStatus[] = ["delivered", "cancelled", "answered"];

export function allowedStatuses(type: RequestType): RequestStatus[] {
  return [...FLOW[type], "cancelled"];
}

export const PUBLIC_STATUSES = ["received", "accepted", "price_ready", "confirmed", "shipped", "delivered", "cancelled"] as const;
export type PublicStatus = (typeof PUBLIC_STATUSES)[number];

export function publicStatus(type: RequestType, status: RequestStatus): PublicStatus {
  switch (status) {
    case "cancelled": return "cancelled";
    case "delivered": return "delivered";
    case "shipped": return "shipped";
    case "answered": return "price_ready";
    case "ordered": return type === "sample" ? "accepted" : "confirmed";
    default: return "received";
  }
}

/** The steps the brand sees for a request type. */
export function publicFlow(type: RequestType): PublicStatus[] {
  if (type === "quote") return ["received", "price_ready"];
  if (type === "sample") return ["received", "accepted", "shipped", "delivered"];
  return ["received", "confirmed", "shipped", "delivered"];
}

/** Tone used for status pills: waiting on the brand, in progress, or done. */
export function publicTone(s: PublicStatus): "wait" | "progress" | "done" | "muted" {
  if (s === "price_ready") return "wait";
  if (s === "delivered") return "done";
  if (s === "cancelled") return "muted";
  return "progress";
}
