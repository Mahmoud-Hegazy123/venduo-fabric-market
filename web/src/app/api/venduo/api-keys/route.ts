import { z } from "zod";
import { createApiKey, listApiKeys } from "@/server/api-keys";
import { requireVenduo } from "@/server/current-user";
import { handle, parseBody } from "@/server/http";

export const GET = handle(async () => {
  await requireVenduo();
  return { keys: await listApiKeys() };
});

/** Creates a key. The full key is in this response only. */
export const POST = handle(async (req: Request) => {
  const user = await requireVenduo();
  const { name, mode } = await parseBody(req, z.object({ name: z.string().trim().min(1).max(80), mode: z.enum(["test", "live"]) }));
  return { key: await createApiKey(user, name, mode) };
});
