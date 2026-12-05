import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import { addImportPart } from "@/server/services/catalog-pdf-import";

/** One part of the PDF, in order: {index, data (base64, at most 3 MB)}. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/venduo/imports/[id]/parts">) => {
  const user = await requireVenduo();
  const { index, data } = await parseBody(req, z.object({ index: z.number().int().min(0).max(40), data: z.string().min(4) }));
  return addImportPart(user, idParam((await ctx.params).id), index, data);
});
