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
    .max(30),
});

/** Reads the catalog (its pages as images, with their own text) into drafts to review. Saves no fabric. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/venduo/imports/[id]/read">) => {
  const user = await requireVenduo();
  const { pages } = await parseBody(req, body);
  return readImport(user, idParam((await ctx.params).id), pages);
});
