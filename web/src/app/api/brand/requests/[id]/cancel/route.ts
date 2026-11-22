import { requireBrand } from "@/server/current-user";
import { cancelBrandRequest } from "@/server/services/requests";
import { handle, idParam } from "@/server/http";

export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/brand/requests/[id]/cancel">) => {
  const user = await requireBrand();
  await cancelBrandRequest(user, idParam((await ctx.params).id));
});
