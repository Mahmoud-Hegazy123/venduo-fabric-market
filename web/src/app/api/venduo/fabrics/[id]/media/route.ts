import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { handle, idParam, parseBody } from "@/server/http";
import { addFabricMedia, listFabricMedia, removeFabricMedia } from "@/server/services/fabric-media";

type Ctx = RouteContext<"/api/venduo/fabrics/[id]/media">;

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  await requireVenduo();
  return { media: await listFabricMedia(idParam((await ctx.params).id)) };
});

/** Adds photos to a fabric: {images: [{data (base64), mime, kind}]}. */
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireVenduo();
  const { images } = await parseBody(req, z.object({
    images: z.array(z.object({ data: z.string().min(100), mime: z.string(), kind: z.enum(["swatch", "model", "detail"]) })).min(1).max(12),
  }));
  return { media: await addFabricMedia(user, idParam((await ctx.params).id), images) };
});

/** Removes a photo: ?mediaId=… */
export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireVenduo();
  const mediaId = Number(new URL(req.url).searchParams.get("mediaId"));
  return { media: await removeFabricMedia(user, idParam((await ctx.params).id), mediaId) };
});
