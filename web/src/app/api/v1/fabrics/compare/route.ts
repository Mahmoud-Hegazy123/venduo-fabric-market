import { handle, parseBody } from "@/server/http";
import { catalogFor } from "@/server/public-api";
import { compareFabrics, compareInput } from "@/server/services/fabric-matching";

/** Side-by-side comparison of 2 to 4 fabrics. */
export const POST = handle(async (req: Request) => {
  const { catalog, mode, origin } = await catalogFor(req);
  const { ids, quantity } = await parseBody(req, compareInput);
  return { mode, ...compareFabrics(catalog, ids, origin, quantity) };
});
