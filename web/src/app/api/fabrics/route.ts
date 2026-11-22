import type { NextRequest } from "next/server";
import { parseFilters } from "@/lib/filters";
import { searchFabrics } from "@/server/services/catalog";
import { handle } from "@/server/http";

/** Search and filter fabrics. Accepts the same query params as the results page (see lib/filters). */
export const GET = handle(async (req: NextRequest) => searchFabrics(parseFilters(req.nextUrl.searchParams)));
