import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import { setDraftRemoved } from "@/server/services/catalog-pdf-import";

/** Removes a draft from the review, or brings it back: {removed}. */
export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/venduo/imports/drafts/[id]">) => {
  const user = await requireVenduo();
  const { removed } = await parseBody(req, z.object({ removed: z.boolean() }));
  return setDraftRemoved(user, idParam((await ctx.params).id), removed);
});
