import { fabricInput } from "@/lib/catalog-input";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import { confirmDraft } from "@/server/services/catalog-pdf-import";

/** Saves a reviewed draft as a fabric. Stock and availability are required; an empty price means "ask for price". */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/venduo/imports/drafts/[id]/confirm">) => {
  const user = await requireVenduo();
  return confirmDraft(user, idParam((await ctx.params).id), await parseBody(req, fabricInput));
});
