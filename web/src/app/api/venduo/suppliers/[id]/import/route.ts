import type { NextRequest } from "next/server";
import { requireVenduo } from "@/server/current-user";
import { ValidationError } from "@/server/errors";
import { importCatalog } from "@/server/services/catalog-import";
import { handle, idParam } from "@/server/http";

/**
 * Excel catalog upload (multipart field "file"). Without ?commit=1 it only previews;
 * with it, valid rows are saved and rows with problems are skipped.
 */
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/venduo/suppliers/[id]/import">) => {
  const user = await requireVenduo();
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new ValidationError("Attach the Excel file as \"file\"");
  if (file.size > 5 * 1024 * 1024) throw new ValidationError("The file is larger than 5 MB");
  const commit = req.nextUrl.searchParams.get("commit") === "1";
  return importCatalog(user, idParam((await ctx.params).id), await file.arrayBuffer(), commit);
});
