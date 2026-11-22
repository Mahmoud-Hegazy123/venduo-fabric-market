import type { NextRequest } from "next/server";
import { fabricCards } from "@/server/services/catalog";
import { handle } from "@/server/http";

/** Cards for up to 4 fabrics: /api/fabrics/compare?ids=1,2 */
export const GET = handle(async (req: NextRequest) => {
  const ids = (req.nextUrl.searchParams.get("ids") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 4);
  return { fabrics: await fabricCards(ids) };
});
