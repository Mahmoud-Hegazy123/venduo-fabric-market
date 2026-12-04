import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import { readCatalogDrafts } from "@/server/services/catalog-pdf-import";

// Reading a catalog takes a while.
export const maxDuration = 120;

const body = z.object({
  pages: z
    .array(z.object({ mime: z.enum(["image/jpeg", "image/png"]), data: z.string().min(100) }))
    .min(1)
    .max(30),
});

/** Reads one catalog (its pages as images) and returns draft fabrics to review. Saves nothing. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/venduo/suppliers/[id]/catalog-pdf">) => {
  const user = await requireVenduo();
  const { pages } = await parseBody(req, body);
  return readCatalogDrafts(user, idParam((await ctx.params).id), pages);
});
