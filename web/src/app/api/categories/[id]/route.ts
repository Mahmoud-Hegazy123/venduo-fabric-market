import { getCategory } from "@/server/services/catalog";
import { handle } from "@/server/http";

/** A category with its specific filters. */
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/categories/[id]">) => {
  const { id } = await ctx.params;
  return { category: await getCategory(id) };
});
