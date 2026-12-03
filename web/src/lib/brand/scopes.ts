import type { Lang } from "../i18n";
import { tr } from "../proto-i18n";
import {
  autoCat, CatalogIndex, testC, freshState, inScope, oz, PARTS, parseQuery, passes, pick, runSearch,
  type Ctx, type FilterState, type Scope,
} from "./engine";
import { Q, WIZ, type FinderState } from "./finder";

/*
 * Results scopes, read from the URL so results pages can be linked:
 *   ?section=denim  ?supplier=skc  ?product=hoodies  ?q=…  ?finder=<answers>
 * A section or supplier page with ?q= searches inside it.
 */

/** `rm` lists search conditions the brand removed (indexes into the parsed query). */
export type ResultsParams = { section?: string; supplier?: string; product?: string; q?: string; finder?: string; rm?: string };

const base = (over: Partial<Scope>): Scope => ({
  title: "", sub: "", test: () => true, cat: null, fixedCat: false, sup: null, prodFixed: null, prodSel: null, q: "", query: null, ...over,
});

export function productTitle(idx: CatalogIndex, lang: Lang, key: string) {
  const g = idx.garment(key);
  if (!g) return key;
  return lang === "ar" ? `أقمشة مناسبة لـ${g.nameAr}` : `Fabrics for ${g.nameEn.toLowerCase()}`;
}
export const productSub = (key: string) =>
  PARTS[key] ? "Body fabric and matching rib, from every supplier" : "Matched by what suppliers say each fabric suits";

export function encodeFinder(z: FinderState) {
  return encodeURIComponent(JSON.stringify({ prod: z.prod, fab: z.fab, ans: z.ans, qty: z.qty ?? null }));
}
export function decodeFinder(s: string): FinderState | null {
  try {
    const v = JSON.parse(decodeURIComponent(s));
    return WIZ[v.prod] ? { prod: v.prod, fab: v.fab ?? null, ans: v.ans ?? {}, qty: v.qty ?? null, i: 1 } : null;
  } catch {
    return null;
  }
}

/** Builds the scope and starting filters for a results URL. `qty` is the quantity already set. */
export function buildScope(idx: CatalogIndex, lang: Lang, p: ResultsParams, qty: number): { scope: Scope; S: FilterState; qty?: number } {
  const S = freshState();
  let scope: Scope;
  let newQty: number | undefined;

  if (p.finder) {
    const z = decodeFinder(p.finder);
    if (z) return finishFinder(idx, lang, z, qty);
  }

  if (p.section) {
    const c = idx.section(p.section);
    scope = base({ title: c ? pick(lang, c) : p.section, sub: c?.aliasesAr ?? "", test: (f) => f.section === p.section, cat: p.section, fixedCat: true });
  } else if (p.supplier) {
    const s = idx.supplier(p.supplier);
    scope = base({ title: s ? pick(lang, s) : p.supplier, test: (f) => f.sup === p.supplier, sup: p.supplier });
  } else if (p.product) {
    scope = base({ title: productTitle(idx, lang, p.product), sub: tr(lang, productSub(p.product)), test: (f) => f.prod.includes(p.product!), prodFixed: p.product, prodSel: p.product });
  } else if (p.q) {
    // Site-wide search.
    const P = parseQuery(idx, p.q);
    const removed = new Set((p.rm ?? "").split(",").filter(Boolean).map(Number));
    P.C = P.C.map((c, i) => ({ ...c, i })).filter((c) => !removed.has(c.i));
    const found = runSearch(idx, P, qty);
    const sectionOfType = (t: string) => idx.c.sections.find((x) => x.types.includes(t))?.id;
    const cats = [...new Set(P.C.flatMap((c) => (c.type === "section" ? [String(c.val)] : c.type === "type" ? [sectionOfType(String(c.val)) ?? ""] : [])).filter(Boolean))];
    const prods = P.C.filter((c) => c.type === "prod").map((c) => String(c.val));
    const gsmC = P.C.find((c) => c.type === "gsm");
    scope = base({
      title: lang === "ar" ? `نتائج البحث عن «${P.raw}»` : `Results for “${P.raw}”`,
      test: (f) => found.ids.has(f.id),
      cat: cats.length === 1 ? cats[0] : null,
      fixedCat: cats.length === 1,
      prodFixed: prods.length === 1 ? prods[0] : null,
      prodSel: prods.length === 1 ? prods[0] : null,
      search: { P, relaxed: found.relaxed, active: found.active },
      score: (f) => {
        const words = P.C.filter((c) => c.type === "text").filter((c) => testC(idx, f, c, false, qty)).length;
        // For a product, rib and trims come after the body fabric unless rib was asked for.
        const trims = prods.length && f.section === "rib" && !cats.includes("rib") ? 1 : 0;
        return found.active.length + words + (gsmC ? 1 - Math.min(1, Math.abs(f.gsm - +gsmC.val) / +gsmC.val) : 0) + (f.av === "regular" ? 0.2 : 0) - trims;
      },
      reason: (f) => {
        const r: string[] = [];
        if (gsmC) {
          const d = Math.abs(f.gsm - +gsmC.val);
          r.push(gsmC.oz ? `${oz(f.gsm)} oz${d < 15 ? "" : ", close to " + gsmC.oz + " oz"}` : `${f.gsm} GSM${d < 10 ? "" : ", close to " + gsmC.val}`);
        }
        found.active.forEach((c) => {
          if (c.type === "col" && f.col.includes(String(c.val))) { const col = idx.color(String(c.val)); r.push(lang === "ar" ? `باللون ${col?.nameAr}` : `In ${col?.nameEn.toLowerCase()}`); }
          if (c.type === "stretch") r.push("Has stretch");
          if (c.type === "pmax") r.push(`Under EGP ${c.val}`);
          if (c.type === "fiber") {
            const share = f.fibers.filter((x) => x.fiber === c.val).reduce((t, x) => t + x.pct, 0);
            const fiber = idx.c.fibers.find((x) => x.key === c.val);
            if (share > 0 && fiber) r.push(lang === "ar" ? `${fiber.nameAr} ${+share.toFixed(1)}%` : `${+share.toFixed(1)}% ${fiber.nameEn.toLowerCase()}`);
          }
        });
        return r.length ? tr(lang, "Matches:") + " " + r.slice(0, 3).map((x) => tr(lang, x)).join(" · ") : "";
      },
    });
    if (found.qtyCond) newQty = +found.qtyCond.val;
    if (P.C.some((c) => c.type === "cheap")) S.sort = "price";
    return { scope: withAutoCat(idx, scope, S, newQty ?? qty), S, qty: newQty };
  } else {
    scope = base({ title: tr(lang, "Results") });
  }

  // Search inside a section or supplier page.
  if (p.q && (scope.fixedCat || scope.sup)) {
    scope.q = p.q;
    scope.query = parseQuery(idx, p.q);
    const qc = scope.query.C.find((c) => c.type === "qty");
    if (qc) newQty = +qc.val;
  }
  return { scope: withAutoCat(idx, scope, S, newQty ?? qty), S, qty: newQty };
}

function withAutoCat(idx: CatalogIndex, scope: Scope, S: FilterState, qty: number) {
  return { ...scope, cat: autoCat({ idx, scope, S, qty }) };
}

/** Applies the finder answers; if nothing matches, drops the answers that rule out the most fabrics. */
export function finishFinder(idx: CatalogIndex, lang: Lang, z: FinderState, qty: number): { scope: Scope; S: FilterState; qty?: number } {
  const p = WIZ[z.prod];
  const fabs = z.fab ? [p.fabs.find((f) => f.id === z.fab)!] : p.fabs;
  const fab = fabs.length === 1 ? fabs[0] : null;
  const cats = [...new Set(fabs.map((f) => f.cat))];
  // `cat` in the finder is a section key.
  const g = idx.garment(z.prod);
  const prodName = g ? (lang === "ar" ? g.nameAr : g.nameEn.toLowerCase()) : z.prod;
  const title = p.simple || !fab
    ? productTitle(idx, lang, z.prod)
    : lang === "ar" ? `${tr(lang, fab.label)} لـ${prodName}` : `${fab.label} for ${prodName}`;
  let scope = base({
    title,
    test: (f) => fabs.some((fb) => f.section === fb.cat && (!fb.prod || f.prod.includes(fb.prod))),
    cat: cats.length === 1 ? cats[0] : null,
    fixedCat: cats.length === 1,
    prodFixed: cats.length === 1 ? null : z.prod,
    prodSel: cats.length === 1 ? null : z.prod,
  });
  scope = withAutoCat(idx, scope, freshState(), qty);

  type Applied = { label: string; fn: NonNullable<(typeof Q)[string]["opts"][number]["apply"]>; fixed?: boolean };
  const applied: Applied[] = [];
  if (fab?.pre) applied.push({ label: fab.label, fn: fab.pre, fixed: true });
  if (fab) fab.qs.forEach((k) => {
    const a = z.ans[k];
    const opt = a != null && a >= 0 ? Q[k].opts[a] : null;
    if (opt?.apply) applied.push({ label: opt.label, fn: opt.apply });
  });

  const useQty = z.qty || qty;
  const tryApply = (list: Applied[]) => {
    const S = freshState();
    list.forEach((a) => a.fn(S, idx));
    const ctx: Ctx = { idx, scope, S, qty: useQty };
    return { S, n: inScope(ctx).filter((f) => passes(ctx, f)).length };
  };
  const use = applied.slice();
  const dropped: string[] = [];
  let res = tryApply(use);
  while (res.n === 0 && use.some((a) => !a.fixed)) {
    let bestK = -1;
    let bestN = -1;
    use.forEach((a, k) => {
      if (a.fixed) return;
      const m = tryApply(use.filter((_, j) => j !== k)).n;
      if (m > bestN) { bestN = m; bestK = k; }
    });
    dropped.push(use[bestK].label);
    use.splice(bestK, 1);
    res = tryApply(use);
  }
  scope.wiz = { prod: z.prod, fab: fab ? fab.label : "Any fabric", answers: use.filter((a) => !a.fixed).map((a) => a.label), dropped, qty: z.qty ?? null };
  return { scope, S: res.S, qty: z.qty ?? undefined };
}
