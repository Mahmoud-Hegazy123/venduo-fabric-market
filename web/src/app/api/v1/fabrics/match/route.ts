import { handle, parseBody } from "@/server/http";
import { catalogFor } from "@/server/public-api";
import { matchFabrics, matchInput } from "@/server/services/fabric-matching";

/** Fabrics closest to the requested specification, best first. See /developers. */
export const POST = handle(async (req: Request) => {
  const { catalog, mode, origin } = await catalogFor(req);
  const input = await parseBody(req, matchInput);
  return { mode, ...matchFabrics(catalog, input, origin) };
});
