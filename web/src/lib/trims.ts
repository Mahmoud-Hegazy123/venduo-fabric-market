import { normalizeFabricName } from "./price-list-match";

/*
 * Trims: what a supplier sells beside a body fabric, in that fabric's colour, for cuffs, waistbands
 * and collars. Which trim goes with which fabric follows the suppliers' own rules (Alwan, 2026-12):
 *   rib            → single jersey and melton
 *   rib 1x1        → interlock
 *   derby (cotton) → "melton HD" and "melton without kastara"
 *   derby cashmere → every "cashmere" fabric
 *   collars & cuffs → piqué
 * Market names decide as much as the fabric type, because a name like "cashmere" says more than a
 * type guessed from it. Pure functions; the server stores the result in fabric_trims.
 */

/** Fabric types that are trims rather than body fabrics. */
export const TRIM_TYPES = ["rib", "derby", "collar_cuff"];

export type TrimFabric = { id: number; nameAr: string; nameEn: string; fabricTypeKey: string | null; colorIds: number[] };

const nameOf = (f: Pick<TrimFabric, "nameAr" | "nameEn">) => `${normalizeFabricName(f.nameAr)} ${normalizeFabricName(f.nameEn)}`;

type Kind = "rib" | "rib_1x1" | "derby_cotton" | "derby_cashmere" | "collar_cuff";

/** Which trim this is, from its type and name; null for a body fabric or a trim no rule knows. */
export function trimKind(f: TrimFabric): Kind | null {
  const n = nameOf(f);
  if (f.fabricTypeKey === "rib") return /1 ?[x×] ?1|ريبس/.test(n) ? "rib_1x1" : "rib";
  if (f.fabricTypeKey === "derby") return /كشمير|cashmere/.test(n) ? "derby_cashmere" : /قطن|cotton/.test(n) ? "derby_cotton" : null;
  if (f.fabricTypeKey === "collar_cuff") return "collar_cuff";
  return null;
}

/** Whether a trim of this kind goes with the body fabric. */
function fits(kind: Kind, body: TrimFabric) {
  const n = nameOf(body);
  const cashmere = /كشمير|cashmere/.test(n);
  switch (kind) {
    case "rib":
      // A "cashmere" takes its own derby, whatever type it was filed under.
      return !cashmere && (["single_jersey", "melton"].includes(body.fabricTypeKey ?? "") || /سنجل|ميلتون|single jersey|melton/.test(n));
    case "rib_1x1":
      return body.fabricTypeKey === "interlock" || /انترلوك|interlock/.test(n);
    case "derby_cotton":
      return /ميلتون (هاي ?دي|hd)|ميلتون بدون كستر|melton (hd|without)/.test(n);
    case "derby_cashmere":
      return cashmere;
    case "collar_cuff":
      return body.fabricTypeKey === "pique" || /بيكا|بيكيه|pique/.test(n);
  }
}

/**
 * The (fabric, trim) pairs among one supplier's fabrics. A trim listed without colours comes in every
 * colour of the body fabric; one with its own colours only goes with fabrics sharing one of them.
 */
export function trimPairs(all: TrimFabric[]) {
  const trims = all.map((t) => ({ t, kind: trimKind(t) })).filter((x): x is { t: TrimFabric; kind: Kind } => x.kind !== null);
  const bodies = all.filter((f) => !TRIM_TYPES.includes(f.fabricTypeKey ?? ""));
  const pairs: { fabricId: number; trimId: number }[] = [];
  for (const body of bodies) {
    for (const { t, kind } of trims) {
      if (!fits(kind, body)) continue;
      if (t.colorIds.length && !t.colorIds.some((c) => body.colorIds.includes(c))) continue;
      pairs.push({ fabricId: body.id, trimId: t.id });
    }
  }
  return pairs;
}

/** The fabric type of a trim row on a price list, from its name ("ياقات و أساور", "ديري قطن", "ريب"). */
export function trimTypeFromName(name: string): "collar_cuff" | "derby" | "rib" {
  const n = normalizeFabricName(name);
  if (/ياق|اساور|collar|cuff/.test(n)) return "collar_cuff";
  if (/ديري|ديربي|derby/.test(n)) return "derby";
  return "rib";
}
