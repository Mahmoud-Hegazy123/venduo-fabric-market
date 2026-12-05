import { z } from "zod";
import { fabricInput } from "@/lib/catalog-input";
import { requireVenduo } from "@/server/current-user";
import { deleteFabric, getFabricForEdit, setFabricActive, updateFabric } from "@/server/services/supplier-catalog";
import { handle, idParam, parseBody } from "@/server/http";

type Ctx = RouteContext<"/api/venduo/fabrics/[id]">;

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  await requireVenduo();
  return getFabricForEdit(idParam((await ctx.params).id));
});

export const PUT = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireVenduo();
  return updateFabric(user, idParam((await ctx.params).id), await parseBody(req, fabricInput));
});

/** Show or hide a fabric. */
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireVenduo();
  const { isActive } = await parseBody(req, z.object({ isActive: z.boolean() }));
  return setFabricActive(user, idParam((await ctx.params).id), isActive);
});

/** Deletes a fabric no brand has requested; a requested one must be hidden instead. */
export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const user = await requireVenduo();
  return deleteFabric(user, idParam((await ctx.params).id));
});
