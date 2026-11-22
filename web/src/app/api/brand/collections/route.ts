import { z } from "zod";
import { requireBrand } from "@/server/current-user";
import { createCollection, listCollections } from "@/server/services/library";
import { handle, parseBody } from "@/server/http";

export const GET = handle(async () => ({ collections: await listCollections((await requireBrand()).brandExternalId) }));

export const POST = handle(async (req: Request) => {
  const user = await requireBrand();
  const { name } = await parseBody(req, z.object({ name: z.string().trim().min(1).max(80) }));
  return { collection: await createCollection(user.brandExternalId, name) };
});
