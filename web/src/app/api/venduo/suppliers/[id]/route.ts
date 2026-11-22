import { supplierInput } from "@/lib/catalog-input";
import { requireVenduo } from "@/server/current-user";
import { getSupplier } from "@/server/services/catalog";
import { listSupplierFabrics, updateSupplier } from "@/server/services/supplier-catalog";
import { handle, idParam, parseBody } from "@/server/http";

type Ctx = RouteContext<"/api/venduo/suppliers/[id]">;

/** Supplier profile with all its fabrics, hidden ones included. */
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  await requireVenduo();
  const id = idParam((await ctx.params).id);
  const [supplier, fabrics] = await Promise.all([getSupplier(id), listSupplierFabrics(id)]);
  return { supplier, fabrics };
});

export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireVenduo();
  return { supplier: await updateSupplier(user, idParam((await ctx.params).id), await parseBody(req, supplierInput.partial())) };
});
