import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import type { Extracted } from "@/lib/fabric-inference";
import { scanImport } from "@/server/services/catalog-pdf-import";

export const maxDuration = 120;

const image = z.object({ mime: z.enum(["image/jpeg", "image/png"]), data: z.string().min(100).max(2_500_000) });
const box = z.array(z.number().min(0).max(1000)).length(4);

/**
 * The light reading: {layout (from /layout), specs (read batch by batch from /specs; or specPages, up
 * to 4 full-size pages to read here), chips (found in the browser, with their colours), codeSheet (one
 * image of the strips under the chips)}.
 * Builds the drafts; saves no fabric.
 */
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/venduo/imports/[id]/scan">) => {
  const user = await requireVenduo();
  const body = await parseBody(req, z.object({
    layout: z.array(z.object({
      page: z.number().int().min(1),
      role: z.enum(["cover", "specs", "fabric_sheet", "colors", "limited_colors", "price_list", "models", "other"]),
      chipLabels: z.enum(["below", "above"]).nullable().optional(),
      fabric: z.string().nullable(),
      photos: z.array(z.object({ box, kind: z.enum(["texture", "model"]) })),
    })).max(60),
    // Details already read batch by batch (/specs), or up to 4 spec pages to read here (with their PDF text).
    specs: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
    specPages: z.array(image.extend({ page: z.number().int().min(1), text: z.string().max(20000).optional() })).max(4).optional(),
    chips: z.array(z.object({ page: z.number().int().min(1), box, hex: z.string().regex(/^#[0-9a-f]{6}$/i) })).max(400),
    codeSheet: image.nullable(),
  }));
  return scanImport(user, idParam((await ctx.params).id), { ...body, specs: body.specs as Extracted[] | undefined });
});
