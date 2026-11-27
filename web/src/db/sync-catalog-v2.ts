/*
 * Fills the catalog v2 tables from the v1 columns. Runs on every deploy and after seeding.
 * Safe to run again. Run by hand with `npm run db:sync-v2`.
 */
import "dotenv/config";
import { syncCatalogV2 } from "../server/services/catalog-v2-sync";

syncCatalogV2()
  .then(() => {
    console.log("Catalog v2 synced.");
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
