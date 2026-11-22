import { z } from "zod";
import { requireBrand } from "@/server/current-user";
import { saveFabric, savedMap } from "@/server/services/library";
import { handle, parseBody } from "@/server/http";

/** Map of saved fabric id → collection id. */
export const GET = handle(async () => ({ saved: await savedMap((await requireBrand()).brandExternalId) }));

/** Save a fabric, or move it to another collection. */
export const POST = handle(async (req: Request) => {
  const user = await requireBrand();
  const body = await parseBody(req, z.object({ fabricId: z.number().int().positive(), collectionId: z.number().int().positive().nullable().default(null) }));
  return { saved: await saveFabric(user.brandExternalId, body.fabricId, body.collectionId) };
});
