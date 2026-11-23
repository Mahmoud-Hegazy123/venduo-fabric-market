import type { NextRequest } from "next/server";
import { CatalogIndex } from "@/lib/brand/engine";
import { NotFoundError } from "@/server/errors";
import { handle, idParam } from "@/server/http";
import { catalogFor } from "@/server/public-api";
import { fabricOut } from "@/server/services/fabric-matching";

/** One fabric. Optional ?quantity= adds the price at that quantity. */
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/v1/fabrics/[id]">) => {
  const { catalog, mode, origin } = await catalogFor(req);
  const idx = new CatalogIndex(catalog);
  const f = idx.fabric(idParam((await ctx.params).id));
  if (!f) throw new NotFoundError("Fabric");
  const quantity = Number(req.nextUrl.searchParams.get("quantity")) || undefined;
  return { mode, fabric: fabricOut(idx, f, origin, quantity) };
});
