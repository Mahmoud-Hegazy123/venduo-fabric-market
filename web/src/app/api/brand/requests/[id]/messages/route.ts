import { z } from "zod";
import { requireBrand } from "@/server/current-user";
import { addBrandMessage } from "@/server/services/requests";
import { handle, idParam, parseBody } from "@/server/http";

export const POST = handle(async (req: Request, ctx: RouteContext<"/api/brand/requests/[id]/messages">) => {
  const user = await requireBrand();
  const { body } = await parseBody(req, z.object({ body: z.string().trim().min(1).max(2000) }));
  await addBrandMessage(user, idParam((await ctx.params).id), body);
});
