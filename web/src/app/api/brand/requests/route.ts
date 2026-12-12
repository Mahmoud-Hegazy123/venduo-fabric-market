import { z } from "zod";
import { REQUEST_TYPES } from "@/lib/request-status";
import { requireBrand } from "@/server/current-user";
import { createRequests, listBrandRequests } from "@/server/services/requests";
import { handle, parseBody } from "@/server/http";

export const GET = handle(async () => ({ requests: await listBrandRequests((await requireBrand()).brandExternalId) }));

const createSchema = z.object({
  type: z.enum(REQUEST_TYPES),
  items: z.array(z.object({
    fabricId: z.number().int().positive(),
    colorId: z.number().int().positive().nullable().optional(),
    variantId: z.number().int().positive().nullable().optional(),
    quantity: z.number().positive().nullable().optional(),
    trimOf: z.number().int().positive().nullable().optional(),
  })).min(1).max(20),
  quantity: z.number().positive().nullable().optional(),
  neededBy: z.iso.date().nullable().optional(),
  sampleSize: z.string().max(60).nullable().optional(),
  deliveryAddress: z.string().max(500).optional(),
  note: z.string().max(2000).optional(),
  sourceRequestId: z.number().int().positive().nullable().optional(),
});

/** Creates one request per supplier for the fabrics picked. */
export const POST = handle(async (req: Request) => {
  const user = await requireBrand();
  return createRequests(user, await parseBody(req, createSchema));
});
