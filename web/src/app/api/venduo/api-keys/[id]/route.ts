import { revokeApiKey } from "@/server/api-keys";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam } from "@/server/http";

/** Revokes a key; calls with it are refused from then on. */
export const DELETE = handle(async (_req: Request, ctx: RouteContext<"/api/venduo/api-keys/[id]">) => {
  await requireVenduo();
  await revokeApiKey(idParam((await ctx.params).id));
});
