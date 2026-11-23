import type { Catalog } from "@/lib/catalog-types";
import { requireApiKey } from "./api-keys";
import { getCatalogSnapshot } from "./services/catalog-snapshot";
import { getTestCatalog } from "./services/test-catalog";

/** Checks the API key and returns the catalog for its mode: the fixed demo catalog for test keys. */
export async function catalogFor(req: Request): Promise<{ catalog: Catalog; mode: "test" | "live"; origin: string }> {
  const { mode } = await requireApiKey(req);
  const catalog = mode === "test" ? getTestCatalog() : await getCatalogSnapshot();
  return { catalog, mode, origin: new URL(req.url).origin };
}
