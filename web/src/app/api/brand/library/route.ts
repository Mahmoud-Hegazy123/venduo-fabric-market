import { requireBrand } from "@/server/current-user";
import { getLibrary } from "@/server/services/library";
import { handle } from "@/server/http";

/** Saved fabrics, collections and past purchases. */
export const GET = handle(async () => getLibrary((await requireBrand()).brandExternalId));
