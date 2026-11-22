import { requireBrand } from "@/server/current-user";
import { getBrandRequest } from "@/server/services/requests";
import { handle, idParam } from "@/server/http";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/brand/requests/[id]">) => {
  const user = await requireBrand();
  return { request: await getBrandRequest(user.brandExternalId, idParam((await ctx.params).id)) };
});
