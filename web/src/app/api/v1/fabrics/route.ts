import type { NextRequest } from "next/server";
import { handle, parse } from "@/server/http";
import { catalogFor } from "@/server/public-api";
import { browseFabrics, browseInput } from "@/server/services/fabric-matching";

/** Every fabric that fits the filters, sorted, a page at a time, with counts per filter value. See /developers. */
export const GET = handle(async (req: NextRequest) => {
  const { catalog, mode, origin } = await catalogFor(req);
  const sp = req.nextUrl.searchParams;
  const raw: Record<string, string | string[]> = {};
  for (const key of new Set(sp.keys())) { const all = sp.getAll(key); raw[key] = all.length > 1 ? all : all[0]; }
  return { mode, ...browseFabrics(catalog, parse(browseInput, raw), origin) };
});
