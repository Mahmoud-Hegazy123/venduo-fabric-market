import { requireVenduo } from "@/server/current-user";
import { handle, idParam } from "@/server/http";
import { getImport } from "@/server/services/catalog-pdf-import";

/** One catalog import with its drafts. */
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/venduo/imports/[id]">) => {
  const user = await requireVenduo();
  return getImport(user, idParam((await ctx.params).id));
});
