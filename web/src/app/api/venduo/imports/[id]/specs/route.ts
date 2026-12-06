import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import { readImportSpecs } from "@/server/services/catalog-pdf-import";

export const maxDuration = 120;

/** The details read from up to 4 cover, specs or fabric pages (full size, with their PDF text). Saves nothing. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/venduo/imports/[id]/specs">) => {
  const user = await requireVenduo();
  const { pages } = await parseBody(req, z.object({
    pages: z.array(z.object({
      mime: z.enum(["image/jpeg", "image/png"]),
      data: z.string().min(100).max(2_500_000),
      text: z.string().max(20000).optional(),
      page: z.number().int().min(1),
    })).min(1).max(4),
  }));
  return readImportSpecs(user, idParam((await ctx.params).id), pages);
});
