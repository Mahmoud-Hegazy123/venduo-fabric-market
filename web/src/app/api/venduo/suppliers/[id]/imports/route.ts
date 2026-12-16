import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import { listImports, startImport } from "@/server/services/catalog-pdf-import";

type Ctx = RouteContext<"/api/venduo/suppliers/[id]/imports">;

/** The supplier's catalog imports, newest first. */
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  await requireVenduo();
  return { imports: await listImports(idParam((await ctx.params).id)) };
});

/** Starts uploading a PDF catalog: {fileName, fileBytes, fileHash}. The parts follow at /api/venduo/imports/{id}/parts. */
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireVenduo();
  const file = await parseBody(req, z.object({ fileName: z.string().trim().min(1), fileBytes: z.number().int().positive(), fileHash: z.string().regex(/^[0-9a-f]{64}$/).nullable().optional() }));
  return startImport(user, idParam((await ctx.params).id), file);
});
