import { getSection } from "@/server/services/catalog";
import { handle } from "@/server/http";

/** One section with its fabric types and filters. */
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/sections/[key]">) => {
  const { key } = await ctx.params;
  return { section: await getSection(key) };
});
