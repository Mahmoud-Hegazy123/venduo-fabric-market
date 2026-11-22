import { listColors, listGarments } from "@/server/services/catalog";
import { handle } from "@/server/http";

/** Colours and garments, for filters and catalog forms. */
export const GET = handle(async () => {
  const [colors, garments] = await Promise.all([listColors(), listGarments()]);
  return { colors, garments };
});
