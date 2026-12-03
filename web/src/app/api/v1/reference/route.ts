import { handle } from "@/server/http";
import { catalogFor } from "@/server/public-api";

/** Allowed values for fabric types, structures, garments and colours. */
export const GET = handle(async (req: Request) => {
  const { catalog, mode } = await catalogFor(req);
  const pair = (o: { nameEn: string; nameAr: string }) => ({ en: o.nameEn, ar: o.nameAr });
  return {
    mode,
    fabricTypes: catalog.fabricTypes.map((t) => ({ key: t.key, name: pair(t), construction: t.construction, structure: t.structure })),
    structures: catalog.structures.map((x) => ({ key: x.key, name: pair(x), construction: x.construction })),
    garments: catalog.garments.map((g) => ({ key: g.key, name: pair(g) })),
    colors: catalog.colors.map((c) => ({ key: c.key, name: pair(c), swatch: c.swatch })),
  };
});
