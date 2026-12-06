import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import { applyPriceList } from "@/server/services/catalog-pdf-import";

/**
 * Applies a reviewed price list: {activeGradeKey, actions: [{rowIndex, action: update_fabric |
 * update_draft | create_draft | skip, targetId?, activePrice}]}. Rows without a fabric become drafts.
 */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/venduo/imports/[id]/apply-prices">) => {
  const user = await requireVenduo();
  const body = await parseBody(req, z.object({
    activeGradeKey: z.string().min(1),
    actions: z.array(z.object({
      rowIndex: z.number().int().min(0),
      action: z.enum(["update_fabric", "update_draft", "create_draft", "skip"]),
      targetId: z.number().int().positive().nullable().optional(),
      activePrice: z.number().positive().nullable(),
    })).max(300),
  }));
  return applyPriceList(user, idParam((await ctx.params).id), body);
});
