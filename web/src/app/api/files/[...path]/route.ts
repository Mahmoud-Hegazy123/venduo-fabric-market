import { readFile } from "node:fs/promises";
import path from "node:path";
import { LOCAL_DIR } from "@/server/storage";

const TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

/** Files saved on this machine when there is no Blob store (local runs only). */
export async function GET(_req: Request, ctx: RouteContext<"/api/files/[...path]">) {
  const parts = (await ctx.params).path;
  const file = path.resolve(LOCAL_DIR, ...parts);
  if (!file.startsWith(LOCAL_DIR + path.sep)) return new Response("Not found", { status: 404 });
  try {
    return new Response(new Uint8Array(await readFile(file)), {
      headers: { "content-type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream", "cache-control": "public, max-age=31536000, immutable" },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
