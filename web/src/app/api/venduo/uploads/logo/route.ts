import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { ValidationError } from "@/server/errors";
import { handle, parseBody } from "@/server/http";
import { saveFile } from "@/server/storage";

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Stores a supplier's logo picked from the computer: {data (base64), mime}. Returns {url} for the supplier form. */
export const POST = handle(async (req: Request) => {
  await requireVenduo();
  const { data, mime } = await parseBody(req, z.object({ data: z.string().min(100), mime: z.string() }));
  if (!EXT[mime]) throw new ValidationError("The logo must be JPEG, PNG or WebP");
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > 2 * 1024 * 1024) throw new ValidationError("The logo must be under 2 MB");
  return { url: await saveFile(`suppliers/logo-${randomUUID()}.${EXT[mime]}`, bytes, mime) };
});
