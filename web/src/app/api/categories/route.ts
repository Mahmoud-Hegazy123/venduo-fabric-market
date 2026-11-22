import { listCategories } from "@/server/services/catalog";
import { handle } from "@/server/http";

export const GET = handle(async () => ({ categories: await listCategories() }));
