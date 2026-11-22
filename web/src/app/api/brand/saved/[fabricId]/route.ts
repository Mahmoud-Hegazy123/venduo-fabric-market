import { requireBrand } from "@/server/current-user";
import { unsaveFabric } from "@/server/services/library";
import { handle, idParam } from "@/server/http";

export const DELETE = handle(async (_req: Request, ctx: RouteContext<"/api/brand/saved/[fabricId]">) => {
  const user = await requireBrand();
  await unsaveFabric(user.brandExternalId, idParam((await ctx.params).fabricId));
});
