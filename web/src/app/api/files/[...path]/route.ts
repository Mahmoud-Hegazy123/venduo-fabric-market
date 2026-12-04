import { readFile } from "@/server/storage";

/** Stored files (fabric photos) from a private Blob store, or from .uploads/ when running locally. */
export async function GET(_req: Request, ctx: RouteContext<"/api/files/[...path]">) {
  const name = (await ctx.params).path.join("/");
  if (name.includes("..")) return new Response("Not found", { status: 404 });
  const file = await readFile(name);
  if (!file) return new Response("Not found", { status: 404 });
  // File names carry a random part, so a stored file never changes.
  return new Response(file.body as BodyInit, { headers: { "content-type": file.type, "cache-control": "public, max-age=31536000, immutable" } });
}
