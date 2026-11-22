import { z } from "zod";
import { requireBrand } from "@/server/current-user";
import { deleteCollection, renameCollection } from "@/server/services/library";
import { handle, idParam, parseBody } from "@/server/http";

type Ctx = RouteContext<"/api/brand/collections/[id]">;

export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireBrand();
  const { name } = await parseBody(req, z.object({ name: z.string().trim().min(1).max(80) }));
  return { collection: await renameCollection(user.brandExternalId, idParam((await ctx.params).id), name) };
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const user = await requireBrand();
  await deleteCollection(user.brandExternalId, idParam((await ctx.params).id));
});
