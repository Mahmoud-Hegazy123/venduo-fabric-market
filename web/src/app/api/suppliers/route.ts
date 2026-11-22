import { listSuppliers } from "@/server/services/catalog";
import { handle } from "@/server/http";

export const GET = handle(async () => ({ suppliers: await listSuppliers() }));
