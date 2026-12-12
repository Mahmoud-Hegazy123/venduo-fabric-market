import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import { applySupplierTerms } from "@/server/services/supplier-catalog";

/** Sets the minimum order, roll size and/or samples on every fabric of the supplier. Fields left out stay as they are. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/venduo/suppliers/[id]/terms">) => {
  const user = await requireVenduo();
  const terms = await parseBody(req, z.object({
    moq: z.number().finite().nonnegative().optional(),
    rollSize: z.number().finite().positive().nullable().optional(),
    samples: z.array(z.enum(["swatch", "hanger", "metre", "yardage"])).max(4).optional(),
  }));
  return applySupplierTerms(user, idParam((await ctx.params).id), terms);
});
