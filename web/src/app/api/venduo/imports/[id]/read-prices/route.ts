import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import { readPriceListImport } from "@/server/services/catalog-pdf-import";

export const maxDuration = 120;

/** Reads one or two pages of a supplier price list (full-size images, with their PDF text) and returns the rows with their matches. Saves no price. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/venduo/imports/[id]/read-prices">) => {
  const user = await requireVenduo();
  const { pages, first, total } = await parseBody(req, z.object({
    pages: z.array(z.object({
      mime: z.enum(["image/jpeg", "image/png"]),
      data: z.string().min(100).max(2_200_000),
      text: z.string().max(20000).optional(),
      page: z.number().int().min(1),
    })).min(1).max(2),
    first: z.number().int().min(1).default(1),
    total: z.number().int().min(1).optional(),
  }));
  return readPriceListImport(user, idParam((await ctx.params).id), pages, { first, total: total ?? first + pages.length - 1 });
});
