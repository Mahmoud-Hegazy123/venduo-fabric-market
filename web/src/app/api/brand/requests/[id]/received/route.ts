import { requireBrand } from "@/server/current-user";
import { markReceived } from "@/server/services/requests";
import { handle, idParam } from "@/server/http";

/** The brand confirms a shipped request arrived. */
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/brand/requests/[id]/received">) => {
  const user = await requireBrand();
  await markReceived(user, idParam((await ctx.params).id));
});
