import { z } from "zod";
import { STATUSES } from "@/lib/request-status";
import { requireVenduo } from "@/server/current-user";
import { getRequest, updateRequest } from "@/server/services/requests";
import { handle, idParam, parseBody } from "@/server/http";

type Ctx = RouteContext<"/api/venduo/requests/[id]">;

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  await requireVenduo();
  return { request: await getRequest(idParam((await ctx.params).id)) };
});

const updateSchema = z.object({
  status: z.enum(STATUSES).optional(),
  quotedPrice: z.number().positive().nullable().optional(),
  quoteValidUntil: z.iso.date().nullable().optional(),
  trackingNumber: z.string().max(120).nullable().optional(),
});

/** Move the request forward, or record the price or tracking number. */
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireVenduo();
  return { request: await updateRequest(user, idParam((await ctx.params).id), await parseBody(req, updateSchema)) };
});
