import type { Catalog, CatalogFabric, CatalogFilter, CatalogSection } from "../catalog-types";
import { FIBERS } from "@/db/reference-data";
import { blendIfSeveral, extractFiberConditions, fiberCondition } from "../composition";
import { stripPrefixes } from "../search-words";
import type { Lang } from "../i18n";

/*
 * Browsing logic for the brand screens, carried over from the prototype (index.html): filters with
 * live counts, smart search with typo tolerance, and scopes (section, supplier, product, search).
 * Pure functions over the catalog snapshot; React components hold the state.
 */

/** Sections of knitted fabrics (sold by the kilo, weighed in GSM only). */
export const KNITS = ["tees", "fleece", "rib", "sport"];
export const KG_PRODUCTS = ["hoodies", "t-shirts", "sportswear"];
export const AVL = { regular: "Regularly restocked", limited: "Restock not confirmed", leftover: "One-off batch" } as const;
export const AVL_HINT = {
  regular: "Supplier regularly restocks this fabric",
  limited: "Ask the supplier whether this fabric will return",
  leftover: "This batch will not be repeated",
} as const;
export const WBAND = { lt150: "Under 150 cm", "150to160": "150–160 cm", gt160: "Over 160 cm" } as const;
export const PARTS: Record<string, [string, string, string[]][]> = {
  hoodies: [["Body fabric", "Fleece or French terry for the body and hood", ["fleece"]], ["Rib for cuffs and waistband", "Same supplier, so colours can match", ["rib"]]],
  "t-shirts": [["Body fabric", "Jersey and knits for the body", ["tees", "sport"]], ["Neck rib", "For the collar band", ["rib"]]],
  sportswear: [["Body fabric", "Performance knits", ["sport", "tees"]], ["Rib & trims", "For cuffs and collars", ["rib"]]],
};

export const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
export const oz = (g: number) => (g / 33.906).toFixed(1);
export const pick = (lang: Lang, o: { nameEn: string; nameAr: string }) => (lang === "ar" ? o.nameAr || o.nameEn : o.nameEn);
export const widthBand = (w: number) => (w < 150 ? "lt150" : w <= 160 ? "150to160" : "gt160");

/** Index into f.p for a quantity; falls back to a lower tier when a tier has no listed price. */
export function tierFor(f: CatalogFabric, q: number) {
  let i = 0;
  f.p.forEach((t, k) => { if (q >= t.minQty) i = k; });
  while (i > 0 && f.p[i].price == null) i--;
  return i;
}
export function unitPrice(f: CatalogFabric, qty: number) {
  return (qty > 0 ? f.p[tierFor(f, qty)]?.price : f.p[0]?.price) ?? null;
}
export function priceRange(f: CatalogFabric) {
  const v = f.p.map((t) => t.price).filter((x): x is number => x != null);
  return v.length ? { lo: Math.min(...v), hi: Math.max(...v) } : null;
}

export class CatalogIndex {
  readonly byId = new Map<number, CatalogFabric>();
  constructor(readonly c: Catalog) {
    [...c.fabrics, ...(c.trimFabrics ?? [])].forEach((f) => this.byId.set(f.id, f));
  }
  fabric(id: number) { return this.byId.get(id); }
  supplier(slug: string) { return this.c.suppliers.find((s) => s.slug === slug)!; }
  section(id: string) { return this.c.sections.find((x) => x.id === id)!; }
  color(key: string) { return this.c.colors.find((x) => x.key === key); }
  colorFamily(key: string) { return this.c.colorFamilies.find((x) => x.key === key); }
  colorFamilyOf(colorKey: string) { return this.color(colorKey)?.familyKey ?? null; }
  colorsInFamily(key: string) {
    const members = this.c.colors.filter((x) => x.familyKey === key).map((x) => x.key);
    return members.length ? members : [key];
  }
  garment(key: string) { return this.c.garments.find((x) => x.key === key); }
  fiber(key: string) { return this.c.fibers.find((x) => x.key === key); }
  fabricType(key: string | null) { return key ? this.c.fabricTypes.find((x) => x.key === key) : undefined; }
  ribMatch = (f: CatalogFabric) =>
    this.c.fabrics.some((r) => r.section === "rib" && r.id !== f.id && r.sup === f.sup && r.col.some((c) => f.col.includes(c)));
  ribBody = (f: CatalogFabric) =>
    this.c.fabrics.some((b) => (b.section === "tees" || b.section === "fleece") && b.sup === f.sup && b.col.some((c) => f.col.includes(c)));
}

/**
 * The photo to show for a fabric: a photo of one of `colors` when it has one (a colour filter or a
 * picked colour), else its first photo, else any colour's photo, else its section's illustration.
 */
/*
 * A colour without a photo of its own is shown as the fabric's texture tinted to the colour of its chip:
 * a "swatch:" source that FabricImg draws (the colour, then a grey photo of the fabric multiplied over it).
 */
const SWATCH = "swatch:";
export const isSwatch = (src: string) => src.startsWith(SWATCH);
export function parseSwatch(src: string) {
  if (!isSwatch(src)) return null;
  const [hex, texture] = src.slice(SWATCH.length).split("|");
  return { hex, texture };
}
/** The tinted swatch of one supplier colour, on a photo of this fabric (or of its kind). */
function swatchOf(f: CatalogFabric, variant: { hex: string | null } | undefined, kindPhoto?: string | null) {
  if (!variant?.hex) return undefined;
  const texture = realColourPhotos(f)[0] || f.photos[0] || kindPhoto || "/fabrics/cotton.webp";
  return `${SWATCH}${variant.hex}|${texture}`;
}

export function photoOf(idx: CatalogIndex, f: CatalogFabric, colors: string[] = []) {
  for (const c of colors) if (f.colorPhotos[c]?.length) return f.colorPhotos[c][0];
  // A colour asked for without a photo: the fabric in that colour, before another colour's photo.
  for (const c of colors) { const s = swatchOf(f, f.variants.find((v) => v.key === c && v.hex), f.section ? idx.section(f.section)?.image : undefined); if (s) return s; }
  return realColourPhotos(f)[0] || f.photos[0] || Object.values(f.colorPhotos)[0]?.[0] || (f.section && idx.section(f.section)?.image) || "/fabrics/cotton.webp";
}

/**
 * All photos to show for a fabric in a colour (or for all colours when none is picked): the colour's
 * own photos, then the model photos, which go with every colour whatever colour is worn.
 */
export function photosFor(f: CatalogFabric, color: string | null) {
  if (color && f.colorPhotos[color]?.length) return [...f.colorPhotos[color], ...f.modelPhotos.filter((u) => !f.colorPhotos[color].includes(u))];
  // No colour picked: the real photos of the fabric (a catalog photo belongs to the colour it shows), then the rest.
  const all = [...realColourPhotos(f), ...f.photos.filter((u) => !realColourPhotos(f).includes(u))];
  return all.length ? all : Object.values(f.colorPhotos)[0] ?? [];
}

/**
 * Photos for one supplier colour: its own (a real photo or a colour preview), then the model photos.
 * A colour without photos of its own shows the fabric tinted to it, else the fabric's general photos, never another shade's.
 */
export function photosForVariant(f: CatalogFabric, variantId: number | null, kindPhoto?: string | null) {
  const own = variantId ? f.variantPhotos[variantId] ?? [] : [];
  // No photo of its own: the fabric tinted to the colour, so the brand sees the colour it picked.
  const swatch = variantId ? swatchOf(f, f.variants.find((v) => v.id === variantId), kindPhoto) : undefined;
  if (!own.length && swatch) return [swatch, ...f.modelPhotos];
  if (!own.length) return photosFor(f, null);
  return [...own, ...f.modelPhotos.filter((u) => !own.includes(u))];
}

/** Real photos of one colour or another (not generated previews), in colour order. */
function realColourPhotos(f: CatalogFabric) {
  return [...new Set(Object.values(f.colorPhotos).flat().filter((u) => !f.previews.includes(u) && !f.modelPhotos.includes(u)))];
}

const SOFT_FINISHES = ["silicone", "peached", "peach", "bio", "enzyme"];
const SOFT_FIBERS = ["viscose", "modal", "lyocell", "silk"];
/** Soft to the touch: a softening finish, a soft fibre, or a type known for it. */
export function isSoft(f: CatalogFabric) {
  return SOFT_FINISHES.includes(f.attrs.finish as string) || f.attrs.hand === "washed"
    || f.fibers.some((x) => SOFT_FIBERS.includes(x.fiber) && x.pct >= 50)
    || ["melton", "interlock", "satin", "chiffon"].includes(f.fabricType ?? "");
}

/** Stretch as the supplier states it, or worked out from elastane when not stated. */
export function isStretch(f: CatalogFabric) {
  return f.stretch !== "none";
}
export function decorationMatches(f: CatalogFabric, kind: string) {
  const methods = [...((f.attrs.print as string[]) || []), ...((f.attrs.deco as string[]) || [])];
  return kind === "emb" ? methods.includes("emb") : methods.some((m) => ["screen", "dtf", "dtg", "puff", "sub"].includes(m));
}

/* ---------- filter state ---------- */

export type FilterState = {
  av: string[];
  pmin: string;
  pmax: string;
  moq: string;
  wmin: string;
  wmax: string;
  wUnit: "gsm" | "oz";
  wSet: boolean;
  shr: string;
  sanf: boolean;
  col: string[];
  /** Main fibre keys. */
  fiber: string[];
  width: string[];
  sample: boolean;
  decoration: string;
  sups: string[];
  sort: "rel" | "price" | "upd";
  /** Section filters, keyed like the filters in reference-data SECTIONS (fabric facets). */
  x: Record<string, string[] | boolean | string>;
  /** Fleece: matching rib from the same supplier. Rib: matching body fabric. */
  rib: boolean;
  body: boolean;
};

export const freshState = (): FilterState => ({
  av: [], pmin: "", pmax: "", moq: "any", wmin: "", wmax: "", wUnit: "gsm", wSet: false, shr: "any", sanf: false,
  col: [], fiber: [], width: [], sample: false, decoration: "any", sups: [], sort: "rel", x: {}, rib: false, body: false,
});

export function categoryFilterPasses(f: CatalogFabric, cf: CatalogFilter, sel: FilterState["x"][string]) {
  const v = f.facets[cf.key];
  if (cf.type === "bool") return !sel || !!v;
  if (cf.type === "yesno") return !sel || sel === "any" || (sel === "yes") === !!v;
  const picked = Array.isArray(sel) ? sel : [];
  if (!picked.length) return true;
  // Wash & fade: acid-wash fabric is garment-wash ready too.
  if (cf.key === "fwash") return picked.every((k) => (k === "acid" ? v === "acid" : !!v && v !== "no"));
  if (cf.type === "many") return picked.every((o) => ((v as string[]) || []).includes(o));
  return picked.includes(v as string);
}

export type Scope = {
  title: string;
  sub: string;
  test: (f: CatalogFabric) => boolean;
  cat: string | null;
  fixedCat: boolean;
  sup: string | null;
  prodFixed: string | null;
  prodSel: string | null;
  /** Text typed in the search box of a category or supplier page. */
  q: string;
  query: ParsedQuery | null;
  search?: { P: ParsedQuery; relaxed: string[]; active: QueryCond[] };
  score?: (f: CatalogFabric) => number;
  reason?: (f: CatalogFabric) => string;
  wiz?: { prod: string; fab: string; answers: string[]; dropped: string[]; qty: number | null };
};

export type Ctx = { idx: CatalogIndex; scope: Scope; S: FilterState; qty: number };

export function passes(ctx: Ctx, f: CatalogFabric, skip?: string) {
  const { S, qty, idx, scope } = ctx;
  const u = f.unit;
  if (skip !== "sups" && S.sups.length && !S.sups.includes(f.sup)) return false;
  if (skip !== "av" && S.av.length && !S.av.includes(f.av)) return false;
  const pr = unitPrice(f, qty);
  if (skip !== "price" && S.pmin !== "" && (pr == null || pr < +S.pmin)) return false;
  if (skip !== "price" && S.pmax !== "" && (pr == null || pr > +S.pmax)) return false;
  if (skip !== "moq" && S.moq !== "any" && f.moq > +S.moq * (u === "kg" ? 0.5 : 1)) return false;
  const wv = S.wUnit === "oz" ? f.gsm / 33.906 : f.gsm;
  if (skip !== "w" && S.wmin !== "" && wv < +S.wmin) return false;
  if (skip !== "w" && S.wmax !== "" && wv > +S.wmax) return false;
  if (skip !== "shr" && S.shr !== "any" && f.shr > +S.shr) return false;
  if (skip !== "sanf" && S.sanf && !f.sanf) return false;
  if (skip !== "col" && S.col.length && !f.col.some((c) => { const fam = idx.colorFamilyOf(c); return S.col.includes(c) || (fam !== null && S.col.includes(fam)); })) return false;
  if (skip !== "fiber" && S.fiber.length && !S.fiber.includes(f.composition.mainFiber ?? "")) return false;
  if (skip !== "width" && S.width.length && !S.width.includes(widthBand(f.w))) return false;
  if (skip !== "sample" && S.sample && !f.sample) return false;
  if (skip !== "decoration" && S.decoration !== "any" && !decorationMatches(f, S.decoration)) return false;
  if (skip !== "rib" && S.rib && !idx.ribMatch(f)) return false;
  if (skip !== "body" && S.body && !idx.ribBody(f)) return false;
  const cat = scope.cat ? idx.section(scope.cat) : null;
  for (const [k, sel] of Object.entries(S.x)) {
    if (skip === "x:" + k) continue;
    const cf = (cat ?? (f.section ? idx.section(f.section) : null))?.filters.find((x) => x.key === k);
    if (cf && !categoryFilterPasses(f, cf, sel)) return false;
  }
  return true;
}

export function textHit(ctx: Ctx, f: CatalogFabric) {
  const { scope, idx } = ctx;
  if (!scope.q) return true;
  if (scope.query) return scope.query.C.filter((c) => c.type !== "qty").every((c) => testC(idx, f, c, false, ctx.qty));
  const h = hay(idx, f).join(" ");
  return norm(scope.q).split(/\s+/).filter(Boolean).every((t) => h.includes(t));
}
export const baseScope = (ctx: Ctx) =>
  ctx.idx.c.fabrics.filter(ctx.scope.test).filter((f) => !ctx.scope.prodSel || f.prod.includes(ctx.scope.prodSel)).filter((f) => textHit(ctx, f));
export const inScope = (ctx: Ctx) => baseScope(ctx).filter((f) => !ctx.scope.cat || f.section === ctx.scope.cat);
export const countFor = (ctx: Ctx, key: string, pred: (f: CatalogFabric) => boolean) =>
  inScope(ctx).filter((f) => passes(ctx, f, key) && pred(f)).length;

export function autoCat(ctx: Ctx): string | null {
  if (ctx.scope.fixedCat) return ctx.scope.cat;
  const cats = [...new Set(baseScope({ ...ctx, scope: { ...ctx.scope, cat: null } }).map((f) => f.section))];
  return cats.length === 1 ? cats[0] : null;
}

const AV_ORDER = { regular: 0, limited: 1, leftover: 2 };
export function sortedResults(ctx: Ctx) {
  const list = inScope(ctx).filter((f) => passes(ctx, f));
  const { S, scope, qty } = ctx;
  if (S.sort === "price") list.sort((a, b) => (unitPrice(a, qty) ?? Infinity) - (unitPrice(b, qty) ?? Infinity));
  else if (S.sort === "upd") list.sort((a, b) => a.upd - b.upd);
  else if (scope.score) list.sort((a, b) => scope.score!(b) - scope.score!(a));
  else list.sort((a, b) => AV_ORDER[a.av] - AV_ORDER[b.av] || a.upd - b.upd);
  return list;
}

/** Weight bands for the quick weight select. */
export function quickWeightBands(cat: CatalogSection | null) {
  return cat?.weightBands.length
    ? cat.weightBands
    : [
        { key: "light", labelEn: "Under 180 GSM", labelAr: "", min: 0, max: 179, unit: "gsm" as const },
        { key: "mid", labelEn: "180–300 GSM", labelAr: "", min: 180, max: 300, unit: "gsm" as const },
        { key: "heavy", labelEn: "Over 300 GSM", labelAr: "", min: 301, max: null, unit: "gsm" as const },
      ];
}

/* ---------- smart search ---------- */

export const norm = (t: string) =>
  t
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/٪/g, "%")
    .replace(/[،,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const STOP = new Set(["for", "fabric", "fabrics", "the", "a", "of", "with", "in", "and", "to", "i", "need", "want", "قماش", "قماشه", "اقمشه", "لل", "ل", "عايز", "محتاج", "عاوز", "و", "في", "من", "بتاع", "علشان", "عشان"]);

/**
 * `i` is the condition's position in the original query, kept when others are removed.
 * Fibre conditions: `min` = at least that share ("قطن 50%"); `main` = the fibre with the largest
 * share ("قطن" on its own).
 */
export type QueryCond = { type: string; val: string | number; oz?: number; unit?: string; i?: number; min?: number; main?: boolean };
export type ParsedQuery = { raw: string; C: QueryCond[]; fixes: [string, string][] };

const lev = (a: string, b: string) => {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};
/** A fibre condition from a fibre named without a share: main fibre, or any elastane. */
const fiberCond = (fiber: string): QueryCond => ({ type: "fiber", val: fiber, ...fiberCondition(fiber) });

const tol = (w: string) => (w.length >= 7 ? 2 : w.length >= 4 ? 1 : 0);

/** [normalised word, type, value, original word], longest first. */
function synMap(idx: CatalogIndex) {
  const out: [string, string, string, string][] = [];
  const add = (words: string[], type: string, value: string) => words.forEach((w) => w && out.push([norm(w), type, value, w]));
  // Fibres first: on a tie, a typo like "cottn" means the fibre.
  FIBERS.forEach(([key, en, ar, , syn]) => add([en, ar, ...syn], "fiber", key));
  idx.c.synonyms.forEach((s) => add(s.words, s.type, s.value));
  // Names from the database, so new suppliers, colours and sections are understood too.
  idx.c.sections.forEach((c) => add([c.nameEn, c.nameAr], "section", c.id));
  idx.c.suppliers.forEach((s) => add([s.nameEn, s.nameAr], "sup", s.slug));
  idx.c.colors.forEach((c) => add([c.nameEn, c.nameAr], "col", c.key));
  idx.c.garments.forEach((g) => add([g.nameEn, g.nameAr], "prod", g.key));
  return out.sort((a, b) => b[0].length - a[0].length);
}

export function parseQuery(idx: CatalogIndex, raw: string): ParsedQuery {
  const syn = synMap(idx);
  const known = new Set(syn.flatMap(([w]) => w.split(" ")));
  let q = " " + stripPrefixes(norm(raw), known) + " ";
  const C: QueryCond[] = [];
  const fixes: [string, string][] = [];
  const take = (re: RegExp, fn: (a: string[]) => void) => {
    q = q.replace(re, (...a) => { fn(a as string[]); return " "; });
  };
  // Fibres, before market names: "قطن 50%", "قطن 100%", "قطن" on its own, "ليكرا".
  const takeFibers = () => {
    const found = extractFiberConditions(q, norm);
    q = found.rest;
    found.conds.forEach((c) => C.push({ type: "fiber", val: c.fiber, min: c.min, main: c.main }));
  };
  take(/(?:under|below|less than|max|اقل من|تحت|لحد)\s*(\d+(?:\.\d+)?)\s*(?:egp|le|جنيه|ج)?/g, (a) => C.push({ type: "pmax", val: +a[1] }));
  take(/(\d+(?:\.\d+)?)\s*(?:egp|le|جنيه)(?=\s|$)/g, (a) => C.push({ type: "pmax", val: +a[1] }));
  take(/(\d+(?:\.\d+)?)\s*(?:oz|اونصه|اونص|اوقيه)/g, (a) => C.push({ type: "gsm", val: Math.round(+a[1] * 33.906), oz: +a[1] }));
  take(/(\d+)\s*(?:gsm|g\/m2|gm|جرام|جم|غرام)/g, (a) => C.push({ type: "gsm", val: +a[1] }));
  take(/(\d+)\s*(?:cm|سم|سنتي)/g, (a) => C.push({ type: "width", val: +a[1] }));
  take(/(\d+)\s*(?:kg|kilo|كيلو|ك)(?=\s|$)/g, (a) => C.push({ type: "qty", val: +a[1], unit: "kg" }));
  take(/(\d+)\s*(?:m|meter|meters|metre|متر|م)(?=\s|$)/g, (a) => C.push({ type: "qty", val: +a[1], unit: "m" }));
  takeFibers();
  syn.forEach(([w, type, val]) => {
    const re = new RegExp("(^|\\s)" + w.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&") + "(?=\\s|$)", "g");
    if (re.test(q)) {
      q = q.replace(re, " ");
      if (!C.some((c) => c.type === type && c.val === val)) C.push(type === "fiber" ? fiberCond(val) : { type, val });
    }
  });
  take(/(?:^|\s)(\d+(?:\.\d+)?)(?=\s|$)/g, (a) => {
    const n = +a[1];
    if (n >= 60 && n <= 700) C.push({ type: "gsm", val: n });
    else if (n >= 4 && n <= 20 && C.some((c) => (c.type === "type" || c.type === "section") && c.val === "denim")) C.push({ type: "gsm", val: Math.round(n * 33.906), oz: n });
  });
  q.split(" ").filter((w) => w && !STOP.has(w) && w.length > 1).forEach((w) => {
    let best: [number, string, string, string] | null = null;
    syn.forEach(([k, type, val, orig]) => {
      if (k.includes(" ")) return;
      if (type === "fiber" && (k.length < 5 || w.startsWith(k))) return;
      const dist = lev(w, k);
      if (dist <= tol(k) && dist > 0 && (!best || dist < best[0])) best = [dist, type, val, orig];
    });
    const found = best as [number, string, string, string] | null;
    if (found) {
      const [, type, val, orig] = found;
      fixes.push([w, orig]);
      if (!C.some((c) => c.type === type && c.val === val)) C.push(type === "fiber" ? fiberCond(val) : { type, val });
    } else C.push({ type: "text", val: w });
  });
  blendIfSeveral(C.filter((c) => c.type === "fiber"));
  return { raw, C, fixes };
}

function hay(idx: CatalogIndex, f: CatalogFabric) {
  const sec = f.section ? idx.section(f.section) : null;
  const type = idx.fabricType(f.fabricType);
  const sup = idx.supplier(f.sup);
  return norm(
    [f.nameEn, f.nameAr, f.compEn, f.compAr, sec?.nameEn ?? "", sec?.nameAr ?? "", sec?.aliasesAr ?? "", type?.nameEn ?? "", type?.nameAr ?? "", sup.nameEn, sup.nameAr,
      ...f.prod.flatMap((p) => { const g = idx.garment(p); return g ? [g.nameEn, g.nameAr] : [p]; }),
      ...f.col.flatMap((c) => { const x = idx.color(c); return x ? [x.nameEn, x.nameAr] : [c]; })].join(" "),
  ).split(" ");
}

export function testC(idx: CatalogIndex, f: CatalogFabric, c: QueryCond, loose: boolean, qty: number): boolean {
  switch (c.type) {
    case "section": return f.section === c.val;
    case "type": return f.fabricType === c.val;
    case "prod": return f.prod.includes(c.val as string);
    case "col": return f.col.includes(c.val as string);
    case "stretch": return isStretch(f);
    case "season": return testC(idx, f, { type: "weight", val: c.val === "summer" ? "light" : "heavy" }, loose, qty);
    case "sheen": return c.val === "high" ? f.attrs.sheen === "high" || f.fabricType === "satin" : f.attrs.sheen === "matte" || f.fabricType === "nida";
    case "soft": return isSoft(f);
    case "cheap": return true;
    case "weight": {
      const b = (f.section ? idx.section(f.section)?.weightBands : null) ?? [];
      const unitOz = b[0]?.unit === "oz";
      const g = f.gsm;
      if (c.val === "heavy") { const h = b[2]; return h ? (unitOz ? g / 33.906 >= (h.min ?? 0) : g >= (h.min ?? 0)) : g >= 300; }
      const l = b[0];
      return l ? (unitOz ? g / 33.906 <= (l.max ?? Infinity) : g <= (l.max ?? Infinity)) : g <= 150;
    }
    case "av": return f.av === c.val;
    case "stype": return idx.supplier(f.sup).type === c.val;
    case "sup": return f.sup === c.val;
    case "attr":
      if (c.val === "sanf") return f.sanf;
      if (c.val === "rfd") return f.finish === "rfd";
      if (c.val === "recycled") return f.composition.recycledPct > 0;
      return f.performance.includes(c.val as string);
    case "fiber": {
      if (c.main) return f.composition.mainFiber === c.val;
      const share = f.fibers.filter((x) => x.fiber === c.val).reduce((t, x) => t + x.pct, 0);
      return share >= (c.min ?? 0) * (loose && (c.min ?? 0) < 100 ? 0.8 : 1);
    }
    case "gsm": return Math.abs(f.gsm - +c.val) <= +c.val * (loose ? 0.35 : 0.15);
    case "width": return Math.abs(f.w - +c.val) <= (loose ? 15 : 5);
    case "pmax": { const p = unitPrice(f, qty); return p != null && p <= +c.val * (loose ? 1.15 : 1); }
    case "text": {
      const h = hay(idx, f);
      const v = String(c.val);
      return h.some((t) => t.startsWith(v) || (tol(v) > 0 && lev(v, t) <= tol(v)));
    }
    default: return true;
  }
}

export const RELAX: [string, string][] = [
  ["loose", "close sizes"], ["soft", "soft"], ["season", "season"], ["sheen", "sheen"], ["weight", "weight"], ["col", "colour"], ["text", "other words"], ["attr", "extras"],
  ["stretch", "stretch"], ["av", "availability"], ["gsm", "the weight number"], ["width", "width"], ["pmax", "price"],
  ["fiber", "composition"],
];

/** Runs a site-wide search, loosening the query step by step until something matches. */
export function runSearch(idx: CatalogIndex, P: ParsedQuery, qty: number) {
  // Words the search doesn't know only rank results when the query also has words it understood,
  // so "ريب للياقة" still lists every rib, with the ones named "ياقة" first.
  const understood = P.C.some((c) => !["qty", "text", "cheap"].includes(c.type));
  const C = P.C.filter((c) => c.type !== "qty" && !(understood && c.type === "text"));
  let active = C.slice();
  let loose = false;
  const relaxed: string[] = [];
  const run = () => idx.c.fabrics.filter((f) => active.every((c) => testC(idx, f, c, loose, qty)));
  let res = run();
  for (const [k, label] of RELAX) {
    if (res.length) break;
    if (k === "loose") {
      if (C.some((c) => ["gsm", "width", "pmax"].includes(c.type) || (c.type === "fiber" && !c.main && (c.min ?? 0) < 100))) { loose = true; relaxed.push(label); }
    } else {
      const before = active.length;
      active = active.filter((c) => c.type !== k);
      if (active.length < before) relaxed.push(label);
    }
    res = run();
  }
  if (!active.length && C.length) res = [];
  return { ids: new Set(res.map((f) => f.id)), relaxed, active, qtyCond: P.C.find((c) => c.type === "qty") };
}

/** Label for a search condition chip (English; the caller translates). */
export function condLabel(idx: CatalogIndex, lang: Lang, c: QueryCond) {
  switch (c.type) {
    case "gsm": return c.oz ? `~${c.oz} oz` : `~${c.val} GSM`;
    case "width": return `~${c.val} cm wide`;
    case "pmax": return `Under EGP ${c.val}`;
    case "qty": return `Need ${c.val} ${c.unit}`;
    case "text": return `“${c.val}”`;
    case "season": return c.val === "summer" ? "Summer weight" : "Winter weight";
    case "sheen": return c.val === "high" ? "Shiny" : "Matte";
    case "soft": return "Soft";
    case "cheap": return "Lowest price first";
    case "section": return pick(lang, idx.section(c.val as string));
    case "type": { const x = idx.fabricType(c.val as string); return x ? pick(lang, x) : String(c.val); }
    case "prod": { const g = idx.garment(c.val as string); return g ? pick(lang, g) : String(c.val); }
    case "col": { const x = idx.color(c.val as string); return x ? pick(lang, x) : String(c.val); }
    case "sup": return pick(lang, idx.supplier(c.val as string));
    case "fiber": {
      const x = idx.c.fibers.find((fb) => fb.key === c.val);
      const name = x ? pick(lang, x) : String(c.val);
      if (c.main) return lang === "ar" ? `${name} (خامة أساسية)` : `Mainly ${name.toLowerCase()}`;
      if (c.min === 1) return lang === "ar" ? `فيه ${name}` : `With ${name.toLowerCase()}`;
      if (c.min === 100) return lang === "ar" ? `${name} 100%` : `100% ${name.toLowerCase()}`;
      return lang === "ar" ? `${name} ${c.min}% أو أكتر` : `${name} ${c.min}% or more`;
    }
    case "stretch": return "Stretch";
    case "weight": return c.val === "heavy" ? "Heavyweight" : "Lightweight";
    case "av": return AVL[c.val as keyof typeof AVL];
    case "stype": return c.val === "mill" ? "Mills" : "Large traders";
    case "attr": {
      const perf = idx.c.performanceProperties.find((x) => x.key === c.val);
      if (perf) return pick(lang, perf);
      return ({ rfd: "Prepared for dye", sanf: "Pre-shrunk", recycled: "Recycled" } as Record<string, string>)[c.val as string] ?? String(c.val);
    }
    default: return String(c.val);
  }
}
