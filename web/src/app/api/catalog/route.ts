import { getCatalogSnapshot } from "@/server/services/catalog-snapshot";
import { handle } from "@/server/http";

/** The whole active catalog with reference data, for client-side browsing. */
export const GET = handle(async () => getCatalogSnapshot());
