import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import { readImport } from "@/server/services/catalog-pdf-import";

// Reading a catalog takes a while.
export const maxDuration = 120;

const body = z.object({
  pages: z
    .array(z.object({ mime: z.enum(["image/jpeg", "image/png"]), data: z.string().min(100), text: z.string().max(20000).optional() }))
    .min(1)
    .max(8),
  /** Page number of the first page sent (1-based), and how many pages are read in all. */
  first: z.number().int().min(1).max(2000).default(1),
  total: z.number().int().min(1).max(2000).optional(),
});

/** Reads a few pages of the catalog (as images, with their own text) and rebuilds its drafts. Saves no fabric. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/venduo/imports/[id]/read">) => {
  const user = await requireVenduo();
  const { pages, first, total } = await parseBody(req, body);
  return readImport(user, idParam((await ctx.params).id), pages, { first, total: total ?? first + pages.length - 1 });
});
