import { fabricInput } from "@/lib/catalog-input";
import { requireVenduo } from "@/server/current-user";
import { createFabric, listSupplierFabrics } from "@/server/services/supplier-catalog";
import { handle, idParam, parseBody } from "@/server/http";

type Ctx = RouteContext<"/api/venduo/suppliers/[id]/fabrics">;

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  await requireVenduo();
  return { fabrics: await listSupplierFabrics(idParam((await ctx.params).id)) };
});

export const POST = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireVenduo();
  return createFabric(user, idParam((await ctx.params).id), await parseBody(req, fabricInput));
});
