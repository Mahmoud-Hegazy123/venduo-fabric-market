import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import { finishImportUpload } from "@/server/services/catalog-pdf-import";

export const maxDuration = 60;

/** All parts are in: joins them into the original PDF. {pageCount} */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/venduo/imports/[id]/finish">) => {
  const user = await requireVenduo();
  const { pageCount } = await parseBody(req, z.object({ pageCount: z.number().int().min(1).max(2000) }));
  return finishImportUpload(user, idParam((await ctx.params).id), pageCount);
});
