import type { Catalog, CatalogCategory, CatalogFabric, CatalogFilter } from "../catalog-types";
import { fiberOf } from "../composition";
import type { Lang } from "../i18n";

/*
 * Browsing logic for the brand screens, carried over from the prototype (index.html): filters with
 * live counts, smart search with typo tolerance, and scopes (category, supplier, product, search).
 * Pure functions over the catalog snapshot; React components hold the state.
 */

export const KNITS = ["jersey", "fleece", "rib", "sport"];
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
  "t-shirts": [["Body fabric", "Jersey and knits for the body", ["jersey", "sport"]], ["Neck rib", "For the collar band", ["rib"]]],
  sportswear: [["Body fabric", "Performance knits", ["sport", "jersey"]], ["Rib & trims", "For cuffs and collars", ["rib"]]],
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
    c.fabrics.forEach((f) => this.byId.set(f.id, f));
  }
  fabric(id: number) { return this.byId.get(id); }
  supplier(slug: string) { return this.c.suppliers.find((s) => s.slug === slug)!; }
  category(id: string) { return this.c.categories.find((x) => x.id === id)!; }
  color(key: string) { return this.c.colors.find((x) => x.key === key); }
  garment(key: string) { return this.c.garments.find((x) => x.key === key); }
  composition(key: string | null) { return key ? this.c.compositions.find((x) => x.key === key) : undefined; }
  feel(key: string) { return this.c.feels.find((x) => x.key === key); }
  ribMatch = (f: CatalogFabric) =>
    this.c.fabrics.some((r) => r.cat === "rib" && r.id !== f.id && r.sup === f.sup && r.col.some((c) => f.col.includes(c)));
  ribBody = (f: CatalogFabric) =>
    this.c.fabrics.some((b) => (b.cat === "jersey" || b.cat === "fleece") && b.sup === f.sup && b.col.some((c) => f.col.includes(c)));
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
  comp: string[];
  width: string[];
  sample: boolean;
  decoration: string;
  sups: string[];
  sort: "rel" | "price" | "upd";
  /** Category filters, keyed like category_filters.key. */
  x: Record<string, string[] | boolean | string>;
  /** Fleece: matching rib from the same supplier. Rib: matching body fabric. */
  rib: boolean;
  body: boolean;
};

export const freshState = (): FilterState => ({
  av: [], pmin: "", pmax: "", moq: "any", wmin: "", wmax: "", wUnit: "gsm", wSet: false, shr: "any", sanf: false,
  col: [], comp: [], width: [], sample: false, decoration: "any", sups: [], sort: "rel", x: {}, rib: false, body: false,
});

export function categoryFilterPasses(f: CatalogFabric, cf: CatalogFilter, sel: FilterState["x"][string]) {
  const v = f.attrs[cf.key];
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
  if (skip !== "col" && S.col.length && !S.col.some((c) => f.col.includes(c))) return false;
  if (skip !== "comp" && S.comp.length && !S.comp.includes(f.comp ?? "")) return false;
  if (skip !== "width" && S.width.length && !S.width.includes(widthBand(f.w))) return false;
  if (skip !== "sample" && S.sample && !f.sample) return false;
  if (skip !== "decoration" && S.decoration !== "any" && !decorationMatches(f, S.decoration)) return false;
  if (skip !== "rib" && S.rib && !idx.ribMatch(f)) return false;
  if (skip !== "body" && S.body && !idx.ribBody(f)) return false;
  const cat = scope.cat ? idx.category(scope.cat) : null;
  for (const [k, sel] of Object.entries(S.x)) {
    if (skip === "x:" + k) continue;
    const cf = (cat ?? idx.category(f.cat))?.filters.find((x) => x.key === k);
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
export const inScope = (ctx: Ctx) => baseScope(ctx).filter((f) => !ctx.scope.cat || f.cat === ctx.scope.cat);
export const countFor = (ctx: Ctx, key: string, pred: (f: CatalogFabric) => boolean) =>
  inScope(ctx).filter((f) => passes(ctx, f, key) && pred(f)).length;

export function autoCat(ctx: Ctx): string | null {
  if (ctx.scope.fixedCat) return ctx.scope.cat;
  const cats = [...new Set(baseScope({ ...ctx, scope: { ...ctx.scope, cat: null } }).map((f) => f.cat))];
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
export function quickWeightBands(cat: CatalogCategory | null) {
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
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");
const tol = (w: string) => (w.length >= 7 ? 2 : w.length >= 4 ? 1 : 0);

/** [normalised word, type, value, original word], longest first. */
function synMap(idx: CatalogIndex) {
  const out: [string, string, string, string][] = [];
  const add = (words: string[], type: string, value: string) => words.forEach((w) => w && out.push([norm(w), type, value, w]));
  idx.c.synonyms.forEach((s) => add(s.words, s.type, s.value));
  // Names from the database, so new suppliers, colours and categories are understood too.
  idx.c.categories.forEach((c) => add([c.nameEn, c.nameAr], "cat", c.id));
  idx.c.suppliers.forEach((s) => add([s.nameEn, s.nameAr], "sup", s.slug));
  idx.c.colors.forEach((c) => add([c.nameEn, c.nameAr], "col", c.key));
  idx.c.garments.forEach((g) => add([g.nameEn, g.nameAr], "prod", g.key));
  return out.sort((a, b) => b[0].length - a[0].length);
}

export function parseQuery(idx: CatalogIndex, raw: string): ParsedQuery {
  let q = " " + norm(raw) + " ";
  const C: QueryCond[] = [];
  const fixes: [string, string][] = [];
  const take = (re: RegExp, fn: (a: string[]) => void) => {
    q = q.replace(re, (...a) => { fn(a as string[]); return " "; });
  };
  /*
   * Fibres, before market names: "قطن 50%" / "50% cotton" means at least that share; "قطن 100%"
   * means pure cotton; "قطن" on its own means cotton is the main fibre, in any fabric type.
   * Elastane on its own ("ليكرا") means the fabric has some.
   */
  const takeFibers = () => {
    const parts = q.split(/(\d+(?:\.\d+)?\s*%)/);
    if (parts.length > 1) {
      // "قطن 98%" names the fibre before each number; "98% cotton" after it.
      const lastWord = (seg: string) => seg.trim().split(" ").pop() ?? "";
      const firstWord = (seg: string) => seg.trim().split(" ")[0] ?? "";
      const fiberFirst = !!fiberOf(lastWord(parts[0]));
      for (let k = 1; k < parts.length; k += 2) {
        const side = fiberFirst ? k - 1 : k + 1;
        const word = fiberFirst ? lastWord(parts[side] ?? "") : firstWord(parts[side] ?? "");
        const fiber = word ? fiberOf(word) : null;
        if (!fiber) continue;
        C.push({ type: "fiber", val: fiber, min: Math.min(100, parseFloat(parts[k])) });
        parts[k] = " ";
        parts[side] = fiberFirst ? parts[side].replace(new RegExp(`${escapeRe(word)}\\s*$`), " ") : parts[side].replace(new RegExp(`^\\s*${escapeRe(word)}`), " ");
      }
      q = " " + parts.join(" ") + " ";
    }
    q = q.replace(/(^|\s)([^\s\d%]+)(?=\s|$)/g, (m, sp: string, word: string) => {
      const fiber = fiberOf(word);
      if (!fiber || C.some((c) => c.type === "fiber" && c.val === fiber)) return m;
      C.push(fiber === "elastane" ? { type: "fiber", val: fiber, min: 1 } : { type: "fiber", val: fiber, main: true });
      return sp + " ";
    });
  };
  take(/(?:under|below|less than|max|اقل من|تحت|لحد)\s*(\d+(?:\.\d+)?)\s*(?:egp|le|جنيه|ج)?/g, (a) => C.push({ type: "pmax", val: +a[1] }));
  take(/(\d+(?:\.\d+)?)\s*(?:egp|le|جنيه)(?=\s|$)/g, (a) => C.push({ type: "pmax", val: +a[1] }));
  take(/(\d+(?:\.\d+)?)\s*(?:oz|اونصه|اونص|اوقيه)/g, (a) => C.push({ type: "gsm", val: Math.round(+a[1] * 33.906), oz: +a[1] }));
  take(/(\d+)\s*(?:gsm|g\/m2|gm|جرام|جم|غرام)/g, (a) => C.push({ type: "gsm", val: +a[1] }));
  take(/(\d+)\s*(?:cm|سم|سنتي)/g, (a) => C.push({ type: "width", val: +a[1] }));
  take(/(\d+)\s*(?:kg|kilo|كيلو|ك)(?=\s|$)/g, (a) => C.push({ type: "qty", val: +a[1], unit: "kg" }));
  take(/(\d+)\s*(?:m|meter|meters|metre|متر|م)(?=\s|$)/g, (a) => C.push({ type: "qty", val: +a[1], unit: "m" }));
  takeFibers();
  const syn = synMap(idx);
  syn.forEach(([w, type, val]) => {
    const re = new RegExp("(^|\\s)" + w.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&") + "(?=\\s|$)", "g");
    if (re.test(q)) {
      q = q.replace(re, " ");
      if (!C.some((c) => c.type === type && c.val === val)) C.push({ type, val });
    }
  });
  take(/(?:^|\s)(\d+(?:\.\d+)?)(?=\s|$)/g, (a) => {
    const n = +a[1];
    if (n >= 60 && n <= 700) C.push({ type: "gsm", val: n });
    else if (n >= 4 && n <= 20 && C.some((c) => c.type === "cat" && c.val === "denim")) C.push({ type: "gsm", val: Math.round(n * 33.906), oz: n });
  });
  q.split(" ").filter((w) => w && !STOP.has(w) && w.length > 1).forEach((w) => {
    let best: [number, string, string, string] | null = null;
    syn.forEach(([k, type, val, orig]) => {
      if (k.includes(" ")) return;
      const dist = lev(w, k);
      if (dist <= tol(k) && dist > 0 && (!best || dist < best[0])) best = [dist, type, val, orig];
    });
    const found = best as [number, string, string, string] | null;
    if (found) {
      const [, type, val, orig] = found;
      fixes.push([w, orig]);
      if (!C.some((c) => c.type === type && c.val === val)) C.push({ type, val });
    } else C.push({ type: "text", val: w });
  });
  return { raw, C, fixes };
}

function hay(idx: CatalogIndex, f: CatalogFabric) {
  const cat = idx.category(f.cat);
  const sup = idx.supplier(f.sup);
  return norm(
    [f.nameEn, f.nameAr, f.compEn, f.compAr, cat.nameEn, cat.nameAr, cat.aliasesAr, sup.nameEn, sup.nameAr,
      ...f.prod.flatMap((p) => { const g = idx.garment(p); return g ? [g.nameEn, g.nameAr] : [p]; }),
      ...f.col.flatMap((c) => { const x = idx.color(c); return x ? [x.nameEn, x.nameAr] : [c]; })].join(" "),
  ).split(" ");
}

export function testC(idx: CatalogIndex, f: CatalogFabric, c: QueryCond, loose: boolean, qty: number): boolean {
  switch (c.type) {
    case "cat": return f.cat === c.val;
    case "prod": return f.prod.includes(c.val as string);
    case "col": return f.col.includes(c.val as string);
    case "feel": return f.feel.includes(c.val as string);
    case "stretch": return isStretch(f);
    case "back": return f.attrs.back === c.val;
    case "weight": {
      const b = idx.category(f.cat)?.weightBands ?? [];
      const unitOz = b[0]?.unit === "oz";
      const g = f.gsm;
      if (c.val === "heavy") { const h = b[2]; return h ? (unitOz ? g / 33.906 >= (h.min ?? 0) : g >= (h.min ?? 0)) : g >= 300; }
      const l = b[0];
      return l ? (unitOz ? g / 33.906 <= (l.max ?? Infinity) : g <= (l.max ?? Infinity)) : g <= 150;
    }
    case "av": return f.av === c.val;
    case "stype": return idx.supplier(f.sup).type === c.val;
    case "sup": return f.sup === c.val;
    case "attr": return c.val === "sanf" ? f.sanf : !!f.attrs[c.val as string];
    case "comp": return f.comp === c.val;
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
  ["loose", "close sizes"], ["feel", "feel"], ["weight", "weight"], ["col", "colour"], ["text", "other words"], ["attr", "extras"],
  ["back", "fabric back"], ["stretch", "stretch"], ["av", "availability"], ["gsm", "the weight number"], ["width", "width"], ["pmax", "price"],
  ["fiber", "composition"],
];

/** Runs a site-wide search, loosening the query step by step until something matches. */
export function runSearch(idx: CatalogIndex, P: ParsedQuery, qty: number) {
  const C = P.C.filter((c) => c.type !== "qty");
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
    case "cat": return pick(lang, idx.category(c.val as string));
    case "prod": { const g = idx.garment(c.val as string); return g ? pick(lang, g) : String(c.val); }
    case "col": { const x = idx.color(c.val as string); return x ? pick(lang, x) : String(c.val); }
    case "sup": return pick(lang, idx.supplier(c.val as string));
    case "feel": { const x = idx.feel(c.val as string); return x ? pick(lang, x) : String(c.val); }
    case "comp": { const x = idx.composition(c.val as string); return x ? pick(lang, x) : String(c.val); }
    case "fiber": {
      const x = idx.c.fibers.find((fb) => fb.key === c.val);
      const name = x ? pick(lang, x) : String(c.val);
      if (c.main) return lang === "ar" ? `${name} (خامة أساسية)` : `Mainly ${name.toLowerCase()}`;
      if (c.val === "elastane" && c.min === 1) return lang === "ar" ? `فيه ${name}` : `With ${name.toLowerCase()}`;
      if (c.min === 100) return lang === "ar" ? `${name} 100%` : `100% ${name.toLowerCase()}`;
      return lang === "ar" ? `${name} ${c.min}% أو أكتر` : `${name} ${c.min}% or more`;
    }
    case "stretch": return "Stretch";
    case "back": return c.val === "terry" ? "French terry" : "Brushed fleece";
    case "weight": return c.val === "heavy" ? "Heavyweight" : "Lightweight";
    case "av": return AVL[c.val as keyof typeof AVL];
    case "stype": return c.val === "mill" ? "Mills" : "Large traders";
    case "attr": return ({ pfd: "Prepared for dye", pill: "Anti-pilling", sanf: "Pre-shrunk", recyc: "Recycled", eco: "Eco" } as Record<string, string>)[c.val as string] ?? String(c.val);
    default: return String(c.val);
  }
}
