import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { addTeamMessage } from "@/server/services/requests";
import { handle, idParam, parseBody } from "@/server/http";

/** A note on the request. `visibleToBrand: false` keeps it inside the Venduo team. */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/venduo/requests/[id]/messages">) => {
  const user = await requireVenduo();
  const { body, visibleToBrand } = await parseBody(req, z.object({ body: z.string().trim().min(1).max(2000), visibleToBrand: z.boolean() }));
  await addTeamMessage(user, idParam((await ctx.params).id), body, visibleToBrand);
});
