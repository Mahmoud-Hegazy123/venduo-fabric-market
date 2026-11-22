import { getFabric, matchingRib, similarFabrics } from "@/server/services/catalog";
import { handle, idParam } from "@/server/http";

export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/fabrics/[id]">) => {
  const fabric = await getFabric(idParam((await ctx.params).id));
  const [similar, rib] = await Promise.all([similarFabrics(fabric), matchingRib(fabric)]);
  return { fabric, similar, matchingRib: rib };
});
