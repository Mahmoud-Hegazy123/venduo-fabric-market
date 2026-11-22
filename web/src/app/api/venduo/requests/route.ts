import type { NextRequest } from "next/server";
import { z } from "zod";
import { REQUEST_TYPES, STATUSES } from "@/lib/request-status";
import { requireVenduo } from "@/server/current-user";
import { listRequests } from "@/server/services/requests";
import { handle, parse } from "@/server/http";

const query = z.object({
  status: z.enum(STATUSES).optional(),
  type: z.enum(REQUEST_TYPES).optional(),
  open: z.literal("1").optional(),
});

/** All brand requests. Filters: ?status=new&type=sample&open=1 */
export const GET = handle(async (req: NextRequest) => {
  await requireVenduo();
  const q = parse(query, Object.fromEntries(req.nextUrl.searchParams));
  return { requests: await listRequests({ status: q.status, type: q.type, open: q.open === "1" }) };
});
