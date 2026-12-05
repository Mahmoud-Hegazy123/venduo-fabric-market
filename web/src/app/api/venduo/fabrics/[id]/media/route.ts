import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import { addFabricMedia, listFabricMedia, removeFabricMedia, setMediaColor } from "@/server/services/fabric-media";

type Ctx = RouteContext<"/api/venduo/fabrics/[id]/media">;

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  await requireVenduo();
  return { media: await listFabricMedia(idParam((await ctx.params).id)) };
});

/**
 * Adds photos to a fabric: {images: [{data (base64), mime, kind, variantId? or colorKey + code?, source?, meta?}]}:
 * the colour it shows; none = all colours. kind "preview" is a generated colour preview and is always stored as generated.
 */
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireVenduo();
  const { images } = await parseBody(req, z.object({
    images: z.array(z.object({ data: z.string().min(100), mime: z.string(), kind: z.enum(["swatch", "model", "detail", "chip", "preview"]), colorKey: z.string().nullable().optional(),
      variantId: z.number().int().positive().nullable().optional(), code: z.string().nullable().optional(),
      source: z.enum(["upload", "catalog"]).optional(), meta: z.record(z.string(), z.unknown()).optional() })).min(1).max(12),
  }));
  return { media: await addFabricMedia(user, idParam((await ctx.params).id), images) };
});

/** Sets the colour a photo shows: {mediaId, variantId} or {mediaId, colorKey, code?}; neither = all colours. */
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireVenduo();
  const { mediaId, ...colour } = await parseBody(req, z.object({
    mediaId: z.number().int().positive(),
    variantId: z.number().int().positive().nullable().optional(),
    colorKey: z.string().nullable().optional(),
    code: z.string().nullable().optional(),
  }));
  return { media: await setMediaColor(user, idParam((await ctx.params).id), mediaId, colour) };
});

/** Removes a photo: ?mediaId=… */
export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireVenduo();
  const mediaId = Number(new URL(req.url).searchParams.get("mediaId"));
  return { media: await removeFabricMedia(user, idParam((await ctx.params).id), mediaId) };
});
