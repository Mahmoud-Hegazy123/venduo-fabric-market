import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, parseBody } from "@/server/http";
import { findUploadedBefore } from "@/server/services/catalog-pdf-import";

/** Which of these files were uploaded before (by SHA-256, or by name and size for older uploads), from any supplier. */
export const POST = handle(async (req: Request) => {
  const user = await requireVenduo();
  const { files } = await parseBody(req, z.object({
    files: z.array(z.object({ fileName: z.string().trim().min(1).max(200), fileBytes: z.number().int().positive(), fileHash: z.string().regex(/^[0-9a-f]{64}$/) })).max(100),
  }));
  return findUploadedBefore(user, files);
});
