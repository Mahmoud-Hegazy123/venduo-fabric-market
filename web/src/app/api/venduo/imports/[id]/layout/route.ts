import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import { readImportLayout } from "@/server/services/catalog-pdf-import";

export const maxDuration = 120;

/** What each page is (cover, specs, colours, models…) and where its photos are, from small copies of all pages. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/venduo/imports/[id]/layout">) => {
  const user = await requireVenduo();
  const { thumbs } = await parseBody(req, z.object({
    thumbs: z.array(z.object({ mime: z.enum(["image/jpeg", "image/png"]), data: z.string().min(100).max(400_000) })).min(1).max(60),
  }));
  return readImportLayout(user, idParam((await ctx.params).id), thumbs);
});
