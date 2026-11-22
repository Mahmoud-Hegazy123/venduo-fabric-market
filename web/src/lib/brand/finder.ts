import type { FilterState } from "./engine";
import type { CatalogIndex } from "./engine";

/*
 * The guided fabric finder from the prototype: product → fabric → a few questions → results with
 * filters preset. Option copy is English; the screens translate it.
 */

type Apply = ((S: FilterState, idx: CatalogIndex) => void) | null;
export type Option = { label: string; desc: string; apply: Apply };
const O = (label: string, desc: string, apply: Apply): Option => ({ label, desc, apply });

const W = {
  weight: (a: number | "", b: number | "", u: "gsm" | "oz" = "gsm"): Apply => (S) => {
    S.wUnit = u;
    S.wSet = true;
    S.wmin = a === "" ? "" : String(a);
    S.wmax = b === "" ? "" : String(b);
  },
  col: (c: string[]): Apply => (S) => { S.col = c; },
  x: (k: string, v: string[] | boolean): Apply => (S) => { S.x[k] = v; },
};

const elastaneComps = (idx: CatalogIndex, withElastane: boolean) =>
  [...new Set(idx.c.fabrics.filter((f) => f.cat === "jersey" && /elastane/i.test(f.compEn) === withElastane).map((f) => f.comp ?? ""))];

export const Q: Record<string, { q: string; opts: Option[] }> = {
  teeLookSimple: { q: "How should your T-shirt feel?", opts: [O("Light and airy", "For hot days", W.weight("", 169)), O("Everyday weight", "Comfortable for daily wear", W.weight(170, 199)), O("Thick and structured", "A heavier feel that holds its shape", W.weight(200, ""))] },
  teeStretchSimple: { q: "Would you like extra stretch?", opts: [O("With extra stretch", "Added elastane for easier movement", (S, idx) => { S.comp = elastaneComps(idx, true); }), O("Without added stretch", "The fabric's natural give, without elastane", (S, idx) => { S.comp = elastaneComps(idx, false); })] },
  teeDecorSimple: { q: "Will you add a design?", opts: [O("Printed design", "Choose the printing method with your supplier", (S) => { S.decoration = "print"; }), O("Embroidery", "Ask the supplier to confirm embroidery suitability", (S) => { S.decoration = "emb"; }), O("Plain, no design", "", null)] },
  hoodieWarmthSimple: { q: "How warm should your hoodie be?", opts: [O("Light warmth", "Loops inside, without the fluffy lining", W.x("back", ["terry"])), O("Extra warm", "Soft and fluffy inside", W.x("back", ["brushed"]))] },
  hoodieWeightSimple: { q: "How thick should the fabric feel?", opts: [O("Everyday thickness", "Comfortable and easy to move in", W.weight("", 360)), O("Thick and structured", "A heavier feel that holds its shape", W.weight(361, ""))] },
  hoodieDecorSimple: { q: "Will you add a design?", opts: [O("Printed design", "Choose the printing method with your supplier", (S) => { S.decoration = "print"; }), O("Embroidery", "", (S) => { S.decoration = "emb"; }), O("Plain, no design", "", null)] },
  season: { q: "When will people wear it?", opts: [O("All-season", "Lighter, with small loops inside (French terry)", W.x("back", ["terry"])), O("Winter", "Warm and fluffy inside (brushed fleece)", W.x("back", ["brushed"]))] },
  denimFit: { q: "How should they fit?", opts: [O("Relaxed or straight", "No stretch (rigid)", W.x("stretch", ["rigid"])), O("Regular", "A little stretch, comfortable", W.x("stretch", ["comfort"])), O("Skinny or slim", "Very stretchy", W.x("stretch", ["super"]))] },
  denimWeight: { q: "Which season?", opts: [O("Light, summer", "Under 11 oz", W.weight("", 10.9, "oz")), O("All year", "11–13 oz", W.weight(11, 13, "oz")), O("Heavy", "13 oz and up", W.weight(13, "", "oz"))] },
  denimCol: { q: "Which colour?", opts: [O("Indigo", "", W.col(["indigo"])), O("Black", "", W.col(["black"])), O("Light wash", "", W.col(["light-wash"])), O("Grey", "", W.col(["grey"])), O("Ecru", "", W.col(["ecru"]))] },
  gabSeason: { q: "Which season?", opts: [O("Summer", "Lighter weight", W.x("season", ["summer"])), O("All year", "", W.x("season", ["all"])), O("Winter", "Warmer, often with wool", W.x("season", ["winter"]))] },
  stretchYN: { q: "Do you want some stretch?", opts: [O("Yes", "More comfortable to move in", W.x("stretch", true)), O("No", "", null)] },
  twillWeight: { q: "How heavy?", opts: [O("Mid weight", "140–220 GSM", W.weight(140, 220)), O("Heavy", "220+ GSM, workwear feel", W.weight(221, ""))] },
  casualCol: { q: "Which colour?", opts: [O("Beige", "", W.col(["beige"])), O("Olive", "", W.col(["olive"])), O("Navy", "", W.col(["navy"])), O("Black", "", W.col(["black"]))] },
  easyIron: { q: "Should it be easy to iron?", opts: [O("Yes, easy-care", "Needs little or no ironing", W.x("finish", ["easy"])), O("Doesn't matter", "", null)] },
  linenHand: { q: "How should it feel?", opts: [O("Soft and washed", "Relaxed, lived-in look", W.x("hand", ["washed"])), O("Crisp", "Smart and structured", W.x("hand", ["crisp"]))] },
  printPlain: { q: "Plain or printed?", opts: [O("Plain", "", W.x("pattern", ["plain"])), O("Printed", "", W.x("pattern", ["print"]))] },
  notSheer: { q: "Can it be a little see-through?", opts: [O("No, it must be opaque", "", W.x("opacity", ["opaque", "semi"])), O("Yes, that's fine", "", null)] },
  lining: { q: "Will you add a lining?", opts: [O("No lining", "Fabric must work on its own", W.x("lining", ["no"])), O("Yes, I'll line it", "", null)] },
  sheen: { q: "How shiny?", opts: [O("Matte", "", W.x("sheen", ["matte"])), O("A soft sheen", "", W.x("sheen", ["semi"])), O("Shiny", "", W.x("sheen", ["high"]))] },
  abayaCol: { q: "Which colour?", opts: [O("Black", "", W.col(["black"])), O("Navy", "", W.col(["navy"])), O("Brown", "", W.col(["brown"])), O("Light colours", "Beige, pink, white", W.col(["beige", "dusty-pink", "white"]))] },
  abayaDeco: { q: "Any decoration?", opts: [O("Embroidery", "", W.x("deco", ["emb"])), O("Beading", "", W.x("deco", ["beads"])), O("Plain", "", null)] },
  sportNeed: { q: "What matters most?", opts: [O("Keeps them dry", "Moisture-wicking", W.x("func", ["wick"])), O("Dries fast", "Quick-dry", W.x("func", ["quick"])), O("Sun protection", "UV", W.x("func", ["uv"]))] },
  sportStretch: { q: "How much stretch?", opts: [O("4-way stretch", "Leggings, fitted tops", W.x("sstretch", ["four"])), O("2-way stretch", "Loose tees and shorts", W.x("sstretch", ["two"]))] },
  sportPrint: { q: "Will you print all over it?", opts: [O("Yes, sublimation", "Needs a white polyester base", W.x("subl", true)), O("No", "", null)] },
};

export type FinderFabric = { id: string; label: string; desc?: string; cat: string; prod?: string; pre?: Apply; qs: string[] };
export type FinderProduct = { simple?: boolean; fabs: FinderFabric[] };

/** Keyed by garment key. */
export const WIZ: Record<string, FinderProduct> = {
  hoodies: { simple: true, fabs: [{ id: "melton", label: "Melton / French terry", cat: "fleece", prod: "hoodies", qs: ["hoodieWarmthSimple", "hoodieWeightSimple", "hoodieDecorSimple"] }] },
  "t-shirts": { simple: true, fabs: [{ id: "tee", label: "T-shirt fabric", cat: "jersey", prod: "t-shirts", qs: ["teeLookSimple", "teeStretchSimple", "teeDecorSimple"] }] },
  trousers: { fabs: [
    { id: "denim", label: "Denim", desc: "Jeans", cat: "denim", prod: "trousers", qs: ["denimFit", "denimWeight", "denimCol"] },
    { id: "gab", label: "Gabardine", desc: "Classic trousers and chinos", cat: "suiting", prod: "trousers", qs: ["gabSeason", "stretchYN"] },
    { id: "twill", label: "Cotton twill or drill", desc: "Casual and cargo trousers", cat: "cotton", prod: "trousers", qs: ["twillWeight", "casualCol"] },
    { id: "melton", label: "Melton", desc: "Joggers and sweatpants", cat: "fleece", qs: ["season"] }] },
  shirts: { fabs: [
    { id: "poplin", label: "Poplin", desc: "Smooth and classic", cat: "cotton", pre: W.x("weave", ["poplin"]), qs: ["easyIron", "stretchYN"] },
    { id: "oxford", label: "Oxford", desc: "Textured, casual", cat: "cotton", pre: W.x("weave", ["oxford"]), qs: [] },
    { id: "linen", label: "Linen", desc: "Cool for summer", cat: "linen", prod: "shirts", qs: ["linenHand"] },
    { id: "viscose", label: "Viscose", desc: "Soft and flowy", cat: "viscose", prod: "shirts", qs: ["printPlain"] },
    { id: "denim", label: "Denim shirting", desc: "Light denim for shirts", cat: "denim", prod: "shirts", qs: [] }] },
  jackets: { fabs: [
    { id: "denim", label: "Denim", desc: "Denim jackets", cat: "denim", prod: "jackets", qs: ["denimWeight", "denimCol"] },
    { id: "drill", label: "Drill or twill", desc: "Workwear and casual jackets", cat: "cotton", prod: "jackets", qs: ["casualCol"] },
    { id: "wool", label: "Wool or suiting", desc: "Smart jackets and blazers", cat: "suiting", prod: "jackets", qs: ["gabSeason"] }] },
  dresses: { fabs: [
    { id: "viscose", label: "Viscose", desc: "Flowy, everyday dresses", cat: "viscose", prod: "dresses", qs: ["printPlain", "notSheer"] },
    { id: "crepe", label: "Crepe, chiffon or satin", desc: "Dressy and evening", cat: "crepe", prod: "dresses", qs: ["lining", "sheen"] },
    { id: "linen", label: "Linen", desc: "Summer and casual", cat: "linen", prod: "dresses", qs: ["linenHand", "notSheer"] }] },
  abayas: { fabs: [
    { id: "nida", label: "Nida", desc: "Matte with a heavy drape", cat: "crepe", pre: W.x("ftype", ["nida"]), qs: ["abayaCol", "abayaDeco"] },
    { id: "crepe", label: "Crepe", desc: "Smooth and easy to wear", cat: "crepe", pre: W.x("ftype", ["crepe"]), qs: ["abayaCol", "abayaDeco"] },
    { id: "chiffon", label: "Chiffon or georgette", desc: "Light, for layers", cat: "crepe", pre: W.x("ftype", ["chiffon", "georgette"]), qs: ["abayaCol", "lining"] }] },
  sportswear: { fabs: [{ id: "perf", label: "Performance knits", cat: "sport", qs: ["sportNeed", "sportStretch", "sportPrint"] }] },
};

/** Singular names used in "Which fabric for your …?". */
export const ONE: Record<string, string> = { hoodies: "hoodie", "t-shirts": "T-shirt", trousers: "trousers", shirts: "shirt", jackets: "jacket", dresses: "dress", abayas: "abaya", sportswear: "sportswear" };

/** Progress through the finder: which product and fabric, answers by question key (-1 = not sure), current step. */
export type FinderState = { prod: string; fab: string | null; ans: Record<string, number>; i: number; qty?: number | null };

export function finderSteps(z: FinderState) {
  const p = WIZ[z.prod];
  const steps = ["product"];
  if (p.fabs.length > 1) steps.push("fabric");
  const fab = z.fab ? p.fabs.find((f) => f.id === z.fab) : null;
  if (fab) steps.push(...fab.qs);
  else steps.push(...Array(Math.max(...p.fabs.map((f) => f.qs.length))).fill("?"));
  if (!p.simple) steps.push("qty");
  return steps;
}
