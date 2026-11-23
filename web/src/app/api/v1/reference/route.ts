import { handle } from "@/server/http";
import { catalogFor } from "@/server/public-api";

/** Allowed values for categories, garments and colours. */
export const GET = handle(async (req: Request) => {
  const { catalog, mode } = await catalogFor(req);
  const pair = (o: { nameEn: string; nameAr: string }) => ({ en: o.nameEn, ar: o.nameAr });
  return {
    mode,
    categories: catalog.categories.map((c) => ({ key: c.id, name: pair(c) })),
    garments: catalog.garments.map((g) => ({ key: g.key, name: pair(g) })),
    colors: catalog.colors.map((c) => ({ key: c.key, name: pair(c), swatch: c.swatch })),
  };
});
