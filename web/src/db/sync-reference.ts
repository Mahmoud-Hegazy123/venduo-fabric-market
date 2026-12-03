/*
 * Writes the reference lists (db/reference-data.ts) to the database. Runs on every deploy and
 * after seeding. Safe to run again. Run by hand with `npm run db:sync-reference`.
 */
import "dotenv/config";
import { syncReference } from "../server/services/catalog-reference";

syncReference()
  .then(() => {
    console.log("Reference lists synced.");
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
