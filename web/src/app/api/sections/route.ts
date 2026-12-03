import { listSections } from "@/server/services/catalog";
import { handle } from "@/server/http";

/** Home page sections with their fabric types and filters. */
export const GET = handle(async () => ({ sections: await listSections() }));
