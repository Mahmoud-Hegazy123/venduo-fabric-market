import { z } from "zod";
import { requireVenduo } from "@/server/current-user";
import { ValidationError } from "@/server/errors";
import { handle, parseBody } from "@/server/http";
import { recolor } from "@/server/services/recolor";

const image = z.string().min(100).max(4_000_000);

/**
 * A colour preview: {source (base64 photo of the fabric), swatch? (base64 chip) or hex?}.
 * Returns {data (base64 JPEG), hex, flags}. Nothing is stored until the fabric is saved.
 */
export const POST = handle(async (req: Request) => {
  await requireVenduo();
  const body = await parseBody(req, z.object({ source: image, swatch: image.nullable().optional(), hex: z.string().nullable().optional() }));
  if (!body.swatch && !body.hex) throw new ValidationError("Give the colour as a chip or a hex value");
  const out = await recolor(Buffer.from(body.source, "base64"), { swatch: body.swatch ? Buffer.from(body.swatch, "base64") : null, hex: body.hex });
  return { data: out.jpeg.toString("base64"), hex: out.hex, flags: out.flags };
});
