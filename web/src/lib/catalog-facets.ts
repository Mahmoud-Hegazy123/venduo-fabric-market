import type { CatalogFabric } from "./catalog-types";

/*
 * What section filters look at: the catalog v2 fields under fixed names, plus the fabric's rare
 * type-specific details (`attributes`). Section filter keys (db/reference-data.ts) name these.
 */
export type Facets = Record<string, unknown>;

export function facetsOf(f: Omit<CatalogFabric, "facets">): Facets {
  return {
    ...f.attrs,
    type: f.fabricType,
    structure: f.structure,
    finishState: f.finish,
    stretchKind: f.stretch,
    stretchy: f.stretch !== "none",
    widthForm: f.widthForm,
    opacity: f.opacity,
    drape: f.drape,
    patternType: f.patternType,
    perf: f.performance,
  };
}
