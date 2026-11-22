import { getSupplier, searchFabrics } from "@/server/services/catalog";
import { handle } from "@/server/http";

/** Public supplier profile with its fabrics. */
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/suppliers/[slug]">) => {
  const { slug } = await ctx.params;
  const supplier = await getSupplier(slug);
  const { items } = await searchFabrics({ suppliers: [slug] });
  return { supplier, fabrics: items };
});
