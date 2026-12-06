"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  AVL, AVL_HINT, autoCat, baseScope, condLabel, countFor, fmt, freshState, inScope, KG_PRODUCTS, KNITS, PARTS,
  passes, pick, quickWeightBands, sortedResults, unitPrice, WBAND, widthBand,
  type Ctx, type FilterState, type Scope,
} from "@/lib/brand/engine";
import { buildScope, type ResultsParams } from "@/lib/brand/scopes";
import type { CatalogFabric, CatalogFilter } from "@/lib/catalog-types";
import { ResultCard } from "./ResultCard";
import { SearchForm } from "./SearchForm";
import { useBodyView, useShop } from "./ShopProvider";
import { Tip } from "./Tip";

export function ResultsView({ params }: { params: ResultsParams & { rm?: string } }) {
  const shop = useShop();
  const { t, lang, idx, qty, setQty } = shop;
  const router = useRouter();
  useBodyView("results");

  const initial = useMemo(() => buildScope(idx, lang, params, +qty), [idx, lang, params]); // eslint-disable-line react-hooks/exhaustive-deps
  const [scope, setScope] = useState<Scope>(initial.scope);
  const [S, setS] = useState<FilterState>(() => withUnit(initial.S, initial.scope.cat));
  const [showCmp, setShowCmp] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set(["Price", "Colour"]));
  const [extrasOpen, setExtrasOpen] = useState(false);

  useEffect(() => {
    if (initial.qty) setQty(String(initial.qty));
  }, [initial.qty, setQty]);
  useEffect(() => {
    document.body.dataset.filtersOpen = String(filtersOpen);
    if (!filtersOpen) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setFiltersOpen(false);
    const resize = () => window.innerWidth > 860 && setFiltersOpen(false);
    document.addEventListener("keydown", esc);
    window.addEventListener("resize", resize);
    return () => { document.removeEventListener("keydown", esc); window.removeEventListener("resize", resize); };
  }, [filtersOpen]);
  useEffect(() => () => { delete document.body.dataset.filtersOpen; }, []);

  const q = +qty;
  const ctx: Ctx = { idx, scope, S, qty: q };
  const sc = inScope(ctx);
  const cat = scope.cat ? idx.section(scope.cat) : null;
  const list = sortedResults(ctx);
  const update = (fn: (s: FilterState) => void) => setS((prev) => { const next = structuredClone(prev); fn(next); return next; });
  const resetKeep = () => setS((prev) => ({ ...freshState(), sort: prev.sort, sups: prev.sups }));
  const clearAll = () => setS((prev) => ({ ...freshState(), sort: prev.sort, wUnit: prev.wUnit, wSet: prev.wSet }));
  const toggleIn = (arr: string[], v: string) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  /* ---------- filter groups ---------- */
  const group = (title: string, inner: React.ReactNode, note?: string, small?: string) => {
    if (!inner) return null;
    return (
      <details
        key={title}
        className="fgroup"
        data-g={title}
        open={open.has(title)}
        onToggle={(e) => {
          const isOpen = (e.currentTarget as HTMLDetailsElement).open;
          setOpen((s) => { const n = new Set(s); if (isOpen) n.add(title); else n.delete(title); return n; });
        }}
      >
        <summary>
          <h3>
            <span>{t(title)}{small && <> <small>{small}</small></>}<Tip k={title} /></span>
            {note && <small>{t(note)}</small>}
          </h3>
        </summary>
        {inner}
      </details>
    );
  };
  const opt = (key: string, label: string, checked: boolean, onChange: () => void, count?: number, hint?: string, type: "checkbox" | "radio" = "checkbox", name?: string) => (
    <label key={key} className="opt">
      <input type={type} name={name} checked={checked} onChange={onChange} />
      <span>{label}{hint && <span className="hint2">{hint}</span>}</span>
      {count !== undefined && <span className="n">{count}</span>}
    </label>
  );
  const checks = (key: "av" | "fiber" | "width", values: { value: string; label: string; hint?: string }[], valOf: (f: CatalogFabric) => string) => {
    const vals = values.filter((v) => sc.some((f) => valOf(f) === v.value));
    if (vals.length < 2 && !S[key].length) return null;
    return vals.map((v) => opt(v.value, v.label, S[key].includes(v.value), () => update((s) => { s[key] = toggleIn(s[key], v.value); }), countFor(ctx, key, (f) => valOf(f) === v.value), v.hint));
  };
  const boolOpt = (key: "sample" | "sanf" | "rib" | "body", label: string, pred: (f: CatalogFabric) => boolean, hint?: string) =>
    opt(key, label, S[key], () => update((s) => { s[key] = !s[key]; }), countFor(ctx, key, pred), hint);

  const label = (o: { labelEn: string; labelAr: string }) => (lang === "ar" ? o.labelAr || o.labelEn : o.labelEn);
  const hint = (o: { hintEn?: string; hintAr?: string }) => (lang === "ar" ? o.hintAr || o.hintEn : o.hintEn);

  const categoryGroup = (cf: CatalogFilter, siblings: CatalogFilter[]) => {
    const sel = S.x[cf.key];
    const xk = "x:" + cf.key;
    const title = label(cf);
    const note = cf.noteEn ?? undefined;
    if (cf.type === "bool") {
      // Yes/no filters with the same title share one group (e.g. Quality: anti-pilling, PFD).
      return group(title, siblings.map((b) =>
        opt(b.key, b.options[0] ? label(b.options[0]) : label(b), !!S.x[b.key], () => update((s) => { s.x[b.key] = !s.x[b.key]; }), countFor(ctx, "x:" + b.key, (f) => !!f.facets[b.key]), b.options[0] ? hint(b.options[0]) : undefined),
      ), note);
    }
    if (cf.type === "yesno") {
      const cur = typeof sel === "string" ? sel : "any";
      const name = cf.labelEn.toLowerCase();
      return group(title, (["any", "no", "yes"] as const).map((v) =>
        opt(v, t(v === "any" ? "Any" : v === "no" ? `No ${name}` : `With ${name}`), cur === v, () => update((s) => { s.x[cf.key] = v; }), undefined, undefined, "radio", cf.key),
      ), note);
    }
    const picked = Array.isArray(sel) ? sel : [];
    const present = (f: CatalogFabric, o: string) => (cf.type === "many" ? ((f.facets[cf.key] as string[]) || []).includes(o) : f.facets[cf.key] === o);
    const all = cf.key === "fwash";
    const opts = cf.options.filter((o) => (all ? o.value !== "no" : sc.some((f) => present(f, o.value))));
    if (!all && opts.length < 2 && !picked.length && cf.type === "one") return null;
    if (!opts.length) return null;
    return group(title, opts.map((o) =>
      opt(o.value, label(o), picked.includes(o.value), () => update((s) => { s.x[cf.key] = toggleIn(picked, o.value); }),
        countFor(ctx, xk, (f) => (cf.key === "fwash" ? (o.value === "acid" ? f.facets.fwash === "acid" : !!f.facets.fwash && f.facets.fwash !== "no") : present(f, o.value))), hint(o)),
    ), note);
  };

  const catGroups = () => {
    if (!cat) return [];
    const filters = cat.filters;
    const out: React.ReactNode[] = [];
    const seenBool = new Set<string>();
    for (const cf of filters) {
      if (cf.type === "bool") {
        if (seenBool.has(cf.labelEn)) continue;
        seenBool.add(cf.labelEn);
        out.push(categoryGroup(cf, filters.filter((x) => x.type === "bool" && x.labelEn === cf.labelEn)));
      } else out.push(categoryGroup(cf, []));
      // Matching pieces from the same supplier, placed as in the prototype.
      if (cat.id === "fleece" && cf.key === "type") out.push(group("Matching rib", boolOpt("rib", t("Rib in the same colour, same supplier"), idx.ribMatch, t("For cuffs and waistband"))));
      if (cat.id === "rib" && cf.key === "ribtype") out.push(group("Matching fabric", boolOpt("body", t("Jersey or fleece in the same colour"), idx.ribBody, t("Same supplier"))));
    }
    return out;
  };

  const isKnit = !!cat && KNITS.includes(cat.id);
  const isWoven = !!cat && !isKnit;
  const u = isKnit ? "kg" : "m";
  const prices = sc.map((f) => f.p[0]?.price).filter((p): p is number => p != null);
  const pLo = prices.length ? Math.min(...prices) : 0;
  const pHi = prices.length ? Math.max(...prices) : 0;
  const famsInSet = new Set(sc.flatMap((f) => f.col.map((c) => idx.colorFamilyOf(c)).filter((x): x is string => Boolean(x))));
  const famsIn = idx.c.colorFamilies.filter((fam) => famsInSet.has(fam.key) || S.col.includes(fam.key));

  const priceGroup = group("Price", (
    <>
      <div className="range">
        <div><label htmlFor="pmin">{t("Min")}</label><NumInput id="pmin" placeholder={String(pLo)} value={S.pmin} onCommit={(v) => update((s) => { s.pmin = v; })} /></div>
        <div><label htmlFor="pmax">{t("Max")}</label><NumInput id="pmax" placeholder={String(pHi)} value={S.pmax} onCommit={(v) => update((s) => { s.pmax = v; })} /></div>
      </div>
      <input type="range" id="pslide" aria-label={t("Maximum price")} min={pLo} max={pHi} step={5} value={S.pmax || pHi} onChange={(e) => update((s) => { s.pmax = e.target.value; })} />
    </>
  ), q ? "at your quantity" : undefined, `${t("EGP")} / ${t(u)}`);

  const colourGroup = famsIn.length ? group("Colour", (
    <div className="swatches">
      {famsIn.map((fam) => (
        <button key={fam.key} type="button" className="swb" aria-pressed={S.col.includes(fam.key)} onClick={() => update((s) => { s.col = toggleIn(s.col, fam.key); })}>
          <i style={{ background: fam.swatch }} />{pick(lang, fam)}
        </button>
      ))}
    </div>
  )) : null;

  const moqOpts: [string, string][] = [["any", "Any"], ["0", "No minimum"], ["50", `Up to 1 roll (${isKnit ? "25 kg" : "50 m"})`], ["100", `Up to ${isKnit ? "50 kg" : "100 m"}`]];
  const bands = cat?.weightBands ?? [];
  const weightGroup = group("Weight", (
    <>
      {bands.length > 0 && (
        <div className="chips" style={{ gap: 6, marginBottom: 10 }}>
          {bands.map((b) => {
            const on = S.wmin === String(b.min ?? "") && S.wmax === String(b.max ?? "");
            return (
              <button key={b.key} type="button" className="chip" style={{ padding: "5px 10px", fontSize: 13, ...(on ? { background: "var(--ink)", borderColor: "var(--ink)", color: "#fff" } : {}) }}
                onClick={() => update((s) => { s.wUnit = b.unit; s.wmin = String(b.min ?? ""); s.wmax = String(b.max ?? ""); })}>
                {label(b)}
              </button>
            );
          })}
        </div>
      )}
      <div style={{ marginBottom: 8 }}>
        {!isKnit && (
          <span className="seg" role="group" aria-label={t("Weight unit")}>
            {(["gsm", "oz"] as const).map((w) => (
              <button key={w} type="button" aria-pressed={S.wUnit === w} onClick={() => S.wUnit !== w && update((s) => { s.wUnit = w; s.wmin = ""; s.wmax = ""; })}>{w === "gsm" ? "GSM" : "oz"}</button>
            ))}
          </span>
        )}
      </div>
      <div className="range">
        <div><label htmlFor="wmin">{t("Min")} {t(S.wUnit)}</label><NumInput id="wmin" step={S.wUnit === "oz" ? 0.5 : 10} value={S.wmin} onCommit={(v) => update((s) => { s.wmin = v; })} /></div>
        <div><label htmlFor="wmax">{t("Max")} {t(S.wUnit)}</label><NumInput id="wmax" step={S.wUnit === "oz" ? 0.5 : 10} value={S.wmax} onCommit={(v) => update((s) => { s.wmax = v; })} /></div>
      </div>
    </>
  ), S.wUnit === "oz" ? "1 oz ≈ 34 GSM" : undefined);

  const shrinkGroup = group("Shrinkage", (
    <>
      {([["any", "Any"], ["2", "2% or less"], ["4", "4% or less"]] as const).map(([v, l]) => opt(v, t(l), S.shr === v, () => update((s) => { s.shr = v; }), undefined, undefined, "radio", "shr"))}
      {(isWoven || !cat) && boolOpt("sanf", t("Pre-shrunk (sanforized)"), (f) => f.sanf)}
    </>
  ), "after wash");

  const extraGroups = [
    group("Can I buy it again?", checks("av", (Object.keys(AVL) as (keyof typeof AVL)[]).map((k) => ({ value: k, label: t(AVL[k]), hint: t(AVL_HINT[k]) })), (f) => f.av)),
    group("Sample", boolOpt("sample", t("Sample available"), (f) => f.sample)),
    ...catGroups(),
    group("Minimum order", moqOpts.map(([v, l]) => opt(v, t(l), S.moq === v, () => update((s) => { s.moq = v; }), undefined, undefined, "radio", "moq"))),
    weightGroup,
    shrinkGroup,
    group("Main fibre", checks("fiber", idx.c.fibers.map((x) => ({ value: x.key, label: pick(lang, x) })), (f) => f.composition.mainFiber ?? "")),
    group("Width", checks("width", (Object.keys(WBAND) as (keyof typeof WBAND)[]).map((k) => ({ value: k, label: t(WBAND[k]) })), (f) => widthBand(f.w))),
  ];

  /* ---------- active filter chips ---------- */
  const chips: [string, string, () => void][] = [];
  const unitName = (scope.cat ? KNITS.includes(scope.cat) : KG_PRODUCTS.includes(scope.prodSel ?? "")) ? "kg" : "m";
  if (q > 0) chips.push(["qty", t(`Need ${fmt(q)} ${unitName}`), () => setQty("")]);
  S.av.forEach((v) => chips.push(["av:" + v, t(AVL[v as keyof typeof AVL]), () => update((s) => { s.av = s.av.filter((x) => x !== v); })]));
  if (S.pmin !== "") chips.push(["pmin", t(`From EGP ${S.pmin}`), () => update((s) => { s.pmin = ""; })]);
  if (S.pmax !== "") chips.push(["pmax", t(`Up to EGP ${S.pmax}`), () => update((s) => { s.pmax = ""; })]);
  if (S.moq !== "any") chips.push(["moq", t(S.moq === "0" ? "No minimum order" : `Min. order ≤ ${S.moq}`), () => update((s) => { s.moq = "any"; })]);
  if (S.wmin !== "") chips.push(["wmin", t(`≥ ${S.wmin} ${S.wUnit}`), () => update((s) => { s.wmin = ""; })]);
  if (S.wmax !== "") chips.push(["wmax", t(`≤ ${S.wmax} ${S.wUnit}`), () => update((s) => { s.wmax = ""; })]);
  if (S.shr !== "any") chips.push(["shr", t(`Shrink ≤ ${S.shr}%`), () => update((s) => { s.shr = "any"; })]);
  if (S.sanf) chips.push(["sanf", t("Pre-shrunk"), () => update((s) => { s.sanf = false; })]);
  S.col.forEach((v) => { const c = idx.colorFamily(v) ?? idx.color(v); chips.push(["col:" + v, c ? pick(lang, c) : v, () => update((s) => { s.col = s.col.filter((x) => x !== v); })]); });
  S.fiber.forEach((v) => { const c = idx.fiber(v); chips.push(["fiber:" + v, c ? pick(lang, c) : v, () => update((s) => { s.fiber = s.fiber.filter((x) => x !== v); })]); });
  S.width.forEach((v) => chips.push(["width:" + v, t(WBAND[v as keyof typeof WBAND]), () => update((s) => { s.width = s.width.filter((x) => x !== v); })]));
  S.sups.forEach((v) => chips.push(["sups:" + v, pick(lang, idx.supplier(v)), () => update((s) => { s.sups = s.sups.filter((x) => x !== v); })]));
  if (S.sample) chips.push(["sample", t("Sample available"), () => update((s) => { s.sample = false; })]);
  if (S.rib) chips.push(["rib", t("Matching rib"), () => update((s) => { s.rib = false; })]);
  if (S.body) chips.push(["body", t("Matching fabric"), () => update((s) => { s.body = false; })]);
  for (const [k, v] of Object.entries(S.x)) {
    const cf = cat?.filters.find((f) => f.key === k) ?? idx.c.sections.flatMap((c) => c.filters).find((f) => f.key === k);
    if (!cf) continue;
    if (Array.isArray(v)) v.forEach((o) => { const op = cf.options.find((x) => x.value === o); chips.push([`x|${k}|${o}`, op ? label(op) : o, () => update((s) => { s.x[k] = (s.x[k] as string[]).filter((x) => x !== o); })]); });
    else if (v === true) chips.push([`x|${k}`, cf.options[0] ? label(cf.options[0]) : label(cf), () => update((s) => { delete s.x[k]; })]);
    else if (v === "yes" || v === "no") chips.push([`x|${k}`, t(v === "yes" ? `With ${cf.labelEn.toLowerCase()}` : `No ${cf.labelEn.toLowerCase()}`), () => update((s) => { delete s.x[k]; })]);
  }
  if (S.decoration !== "any") chips.push(["decoration", t(S.decoration === "emb" ? "Embroidery" : "Printed design"), () => update((s) => { s.decoration = "any"; })]);

  /* ---------- results ---------- */
  let results: React.ReactNode;
  if (!list.length) {
    results = (
      <div className="empty">
        {t("No fabrics match all these filters.")} <button className="link" onClick={clearAll}>{t("Clear all filters")}</button>
        {scope.search && (
          <div className="chips" style={{ justifyContent: "center", marginTop: 12 }}>
            {idx.c.sections.slice(0, 6).map((c) => <button key={c.id} className="chip" onClick={() => router.push(`/brand/fabrics?section=${c.id}`)}>{pick(lang, c)}</button>)}
          </div>
        )}
      </div>
    );
  } else if (scope.prodSel && !scope.cat) {
    // A product page: body fabric and matching rib first, then the rest by section.
    const used = new Set<number>();
    const sections: React.ReactNode[] = [];
    (PARTS[scope.prodSel] ?? []).forEach(([title, sub, cats]) => {
      const l = list.filter((f) => cats.includes(f.section ?? "") && !used.has(f.id));
      l.forEach((f) => used.add(f.id));
      if (l.length) sections.push(<div key={title} className="gsec"><h2>{t(title)}</h2><span>{t(sub)} · {l.length}</span></div>, ...l.map((f) => <ResultCard key={f.id} f={f} note={scope.reason?.(f)} />));
    });
    idx.c.sections.forEach((c) => {
      const l = list.filter((f) => f.section === c.id && !used.has(f.id));
      if (l.length) sections.push(<div key={c.id} className="gsec"><h2>{pick(lang, c)}</h2><span>{l.length}</span></div>, ...l.map((f) => <ResultCard key={f.id} f={f} />));
    });
    results = sections;
  } else {
    results = list.map((f) => <ResultCard key={f.id} f={f} note={scope.reason?.(f)} showSupplier={!scope.sup} colors={[...S.col.flatMap((v) => idx.colorsInFamily(v)), ...(scope.search?.active.filter((c) => c.type === "col").map((c) => String(c.val)) ?? [])]} />);
  }

  const category = scope.fixedCat && scope.cat && !scope.search ? idx.section(scope.cat) : null;
  const supplier = scope.sup ? idx.supplier(scope.sup) : null;
  const n = list.length;

  return (
    <div id="view-results">
      <div className={`cat-head${category && !supplier ? " category-header" : ""}${supplier ? " supplier-header" : ""}`}>
        <button className="back" id="back" onClick={() => router.push("/brand")}>{t("← Discover")}</button>
        {supplier ? (
          <div className="profile" id="profile">
            {supplier.logo && <img className="result-supplier-logo" src={supplier.logo} width={48} height={48} alt="" />}
            <div className="who2">
              <h1 title={pick(lang, supplier)}>{pick(lang, supplier)}</h1>
              <p className="sub">{t(supplier.type === "mill" ? "Mill" : "Large trader")} · {lang === "ar" ? supplier.areaAr : supplier.areaEn}</p>
            </div>
          </div>
        ) : (
          <div id="titleBox">
            <div>
              <h1 id="rTitle">{scope.title}</h1>
              {scope.sub && <p className={`sub${/[؀-ۿ]/.test(scope.sub) ? " ar-only" : ""}`} id="rSub">{scope.sub}</p>}
            </div>
          </div>
        )}
        <SearchForm
          id="rsearch"
          className="search rsearch"
          placeholder={t(supplier ? "Search this supplier's fabrics" : category ? "Search within this category" : "Search fabrics")}
          scope={supplier ? { supplier: supplier.slug, test: (id) => scope.test(idx.fabric(id)!) } : category ? { section: category.id, test: (id) => scope.test(idx.fabric(id)!) } : undefined}
          initial={scope.q || scope.search?.P.raw || ""}
        />
      </div>
      <div className="layout">
        <aside className={`filters${filtersOpen ? " open" : ""}`} id="filters" aria-label={t("Filters")} role={filtersOpen ? "dialog" : undefined} aria-modal={filtersOpen || undefined}>
          <div className="fhead">
            <h2>{t("Filters")}</h2>
            <button className="link" type="button" onClick={clearAll}>{t("Clear")}</button>
            <button className="btn" id="closeF" type="button" onClick={() => setFiltersOpen(false)}>{n ? t(`Show ${n} ${n === 1 ? "fabric" : "fabrics"}`) : t("No matches")}</button>
          </div>
          <div id="fbody">
            {priceGroup}
            {colourGroup}
            <details id="extraFilters" className="extra-filters" open={extrasOpen} onToggle={(e) => setExtrasOpen((e.currentTarget as HTMLDetailsElement).open)}>
              <summary>{t("More filters")}</summary>
              <div>{extraGroups}</div>
            </details>
          </div>
        </aside>
        <div>
          <ScopeBar ctx={ctx} setScope={(s) => { setScope(s); resetKeep(); setS((prev) => withUnit(prev, s.cat)); }} setS={update} showCmp={showCmp} setShowCmp={setShowCmp} />
          <QuickRow ctx={ctx} update={update} />
          <div className="toolbar">
            <button className="btn ghost ffbtn" id="openF" type="button" aria-expanded={filtersOpen} aria-controls="filters" onClick={() => setFiltersOpen(true)}>
              {chips.length ? `${t("Filters")} (${chips.length})` : t("Filters")}
            </button>
            <span className="count" id="rCount">{n} {t(n === 1 ? "fabric" : "fabrics")}</span>
            <label htmlFor="fSort" className="sr-only">{t("Sort by")}</label>
            <select id="fSort" value={S.sort} onChange={(e) => update((s) => { s.sort = e.target.value as FilterState["sort"]; })}>
              <option value="rel">{t("Recommended")}</option>
              <option value="price">{t("Lowest price")}</option>
              <option value="upd">{t("Recently updated")}</option>
            </select>
          </div>
          <Understood scope={scope} params={params} />
          <div className="active" id="active">
            {chips.length > 0 && (
              <>
                {chips.map(([k, l, rm]) => (
                  <button key={k} className="achip" aria-label={`${t("Remove")} ${l}`} onClick={rm}>{l}<span aria-hidden="true">×</span></button>
                ))}
                <button className="link" onClick={clearAll}>{t("Clear all")}</button>
              </>
            )}
          </div>
          <div className="grid" id="results">{results}</div>
        </div>
      </div>
      <div className="filter-backdrop" id="filterBackdrop" hidden={!filtersOpen} onClick={() => setFiltersOpen(false)} />
    </div>
  );
}

/** Denim weights read in oz, as in the prototype. */
function withUnit(S: FilterState, cat: string | null): FilterState {
  return cat === "denim" && !S.wSet ? { ...S, wUnit: "oz", wSet: true } : S;
}

/** Number field that applies its value on blur or Enter. */
function NumInput({ id, value, placeholder, step, onCommit }: { id: string; value: string; placeholder?: string; step?: number; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  const [prev, setPrev] = useState(value);
  if (prev !== value) { setPrev(value); setV(value); }
  return (
    <input
      id={id}
      type="number"
      step={step}
      placeholder={placeholder}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== value && onCommit(v)}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (v !== value) onCommit(v); } }}
    />
  );
}

function ScopeBar({
  ctx,
  setScope,
  setS,
  showCmp,
  setShowCmp,
}: {
  ctx: Ctx;
  setScope: (s: Scope) => void;
  setS: (fn: (s: FilterState) => void) => void;
  showCmp: boolean;
  setShowCmp: (v: boolean) => void;
}) {
  const { t, lang, idx } = useShop();
  const router = useRouter();
  const { scope, S, qty } = ctx;
  const b = baseScope({ ...ctx, scope: { ...scope, cat: null } });
  const cats = idx.c.sections.filter((c) => b.some((f) => f.section === c.id));
  const sc = inScope(ctx);
  const supIds = idx.c.suppliers.filter((s) => sc.some((f) => f.sup === s.slug));
  const rows: React.ReactNode[] = [];

  if (!scope.fixedCat) {
    rows.push(
      <div key="cat" className="srow">
        <span className="lbl">{t("Category")}</span>
        <button className="tab" aria-pressed={!scope.cat} onClick={() => setScope({ ...scope, cat: null })}>{t("All")}</button>
        {cats.map((c) => <button key={c.id} className="tab" aria-pressed={scope.cat === c.id} onClick={() => setScope({ ...scope, cat: c.id })}>{pick(lang, c)}</button>)}
      </div>,
    );
  }
  if (scope.sup) {
    const prods = idx.c.garments.filter((g) => idx.c.fabrics.some((f) => scope.test(f) && f.prod.includes(g.key)));
    rows.push(
      <details key="prod" className="browse-products">
        <summary>{t("Filter by product")}</summary>
        <div className="srow">
          <button className="tab" aria-pressed={!scope.prodSel} onClick={() => { const s = { ...scope, prodSel: null }; setScope({ ...s, cat: autoCat({ ...ctx, scope: s }) }); }}>{t("Anything")}</button>
          {prods.map((g) => (
            <button key={g.key} className="tab" aria-pressed={scope.prodSel === g.key} onClick={() => { const s = { ...scope, prodSel: g.key }; setScope({ ...s, cat: autoCat({ ...ctx, scope: s }) }); }}>{pick(lang, g)}</button>
          ))}
        </div>
      </details>,
    );
  }
  if (scope.prodFixed) {
    const g = idx.garment(scope.prodFixed);
    rows.push(<div key="making" className="srow"><span className="lbl">{t("Making")}</span><button className="tab" aria-pressed disabled>{g ? pick(lang, g) : scope.prodFixed}</button></div>);
  }
  if (!scope.sup) {
    rows.push(
      <div key="sup" id="supRow">
        <div className="srow">
          <span className="lbl">{t("Supplier")}</span>
          <button className="tab" aria-pressed={!S.sups.length} onClick={() => setS((s) => { s.sups = []; })}>{t("All")}</button>
          {supIds.map((s) => (
            <button key={s.slug} className="tab" aria-pressed={S.sups.includes(s.slug)} onClick={() => setS((st) => { st.sups = st.sups.includes(s.slug) ? st.sups.filter((x) => x !== s.slug) : [...st.sups, s.slug]; })}>
              {pick(lang, s)}
            </button>
          ))}
          {supIds.length > 1 && <button className="link" style={{ marginInlineStart: 4 }} onClick={() => setShowCmp(!showCmp)}>{t(showCmp ? "Hide comparison" : "Compare suppliers")}</button>}
        </div>
        {S.sups.length === 1 && (
          <div className="supplier-page-link"><button className="link" onClick={() => router.push(`/brand/fabrics?supplier=${S.sups[0]}`)}>{t("Open supplier page")}</button></div>
        )}
        {showCmp && supIds.length > 1 && (
          <div className="cmpwrap">
            <table className="cmp">
              <thead>
                <tr>
                  <th>{t("Supplier")}</th><th>{t("Fabrics")}</th><th>{t("Price from")}</th><th>{t("Regularly restocked")}</th><th>{t("Lowest min. order")}</th><th>{t("Reply time")}</th><th />
                </tr>
              </thead>
              <tbody>
                {supIds.map((s) => {
                  const l = sc.filter((f) => f.sup === s.slug && passes(ctx, f, "sups"));
                  if (!l.length) return null;
                  const ps = l.map((f) => unitPrice(f, qty)).filter((p): p is number => p != null);
                  const reg = Math.round((l.filter((f) => f.av === "regular").length / l.length) * 100);
                  const mq = l.map((f) => f.moq).filter((m) => m > 0);
                  return (
                    <tr key={s.slug}>
                      <td><b>{pick(lang, s)}</b><br /><small>{t(s.type === "mill" ? "Mill" : "Large trader")}</small></td>
                      <td>{l.length}</td>
                      <td>{ps.length ? <>{t("EGP")} {fmt(Math.min(...ps))} <small>/{t(l[0].unit)}</small></> : "—"}</td>
                      <td>{reg}%</td>
                      <td>{mq.length ? t(`${Math.min(...mq)} ${l[0].unit}`) : t("None")}</td>
                      <td>{s.reply ? t(`~${s.reply} h`) : "—"}</td>
                      <td><button className="link" onClick={() => setS((st) => { st.sups = [s.slug]; })}>{t("Show only")}</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>,
    );
  }
  return <div className="scopebar" id="scopebar" hidden={!rows.length}>{rows}</div>;
}

function QuickRow({ ctx, update }: { ctx: Ctx; update: (fn: (s: FilterState) => void) => void }) {
  const { t, lang, idx } = useShop();
  const { scope, S } = ctx;
  const cat = scope.cat ? idx.section(scope.cat) : null;
  const knit = (!!scope.cat && KNITS.includes(scope.cat)) || (!scope.cat && KG_PRODUCTS.includes(scope.prodSel ?? ""));
  const mixed = !scope.cat && !knit;
  const one = mixed ? "50 m / 25 kg" : knit ? "25 kg" : "50 m";
  const two = mixed ? "100 m / 50 kg" : knit ? "50 kg" : "100 m";
  const bands = quickWeightBands(cat);
  const active = S.wmin !== "" || S.wmax !== "";
  const match = active ? bands.find((b) => String(b.min ?? "") === S.wmin && String(b.max ?? "") === S.wmax && b.unit === S.wUnit) : null;
  const bandLabel = (b: (typeof bands)[number]) => (lang === "ar" && b.labelAr ? b.labelAr : t(b.labelEn));
  return (
    <div className="qrow" id="qrow" aria-label={t("Quick filters")}>
      <div className="qg">
        <label className="qlbl" htmlFor="quickMoq">{t("Minimum order")}</label>
        <select id="quickMoq" value={S.moq} onChange={(e) => update((s) => { s.moq = e.target.value; })}>
          {([["any", "Any minimum"], ["0", "No minimum"], ["50", `Up to ${one}`], ["100", `Up to ${two}`]] as const).map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
        </select>
      </div>
      <div className="qg">
        <label className="qlbl" id="quickWeightLabel" htmlFor="quickWeight">{t(scope.cat === "denim" ? "Weight (oz)" : "Weight (GSM)")}</label>
        <select
          id="quickWeight"
          value={active ? (match ? match.key : "custom") : "any"}
          onChange={(e) => {
            const band = bands.find((b) => b.key === e.target.value);
            update((s) => { s.wmin = band ? String(band.min ?? "") : ""; s.wmax = band ? String(band.max ?? "") : ""; if (band) { s.wUnit = band.unit; s.wSet = true; } });
          }}
        >
          <option value="any">{t("Any weight")}</option>
          {bands.map((b) => <option key={b.key} value={b.key}>{bandLabel(b)}</option>)}
          {active && !match && <option value="custom" disabled>{t("Custom weight")}</option>}
        </select>
      </div>
    </div>
  );
}

/** "Searching for" chips, or "Based on your answers" after the finder. */
function Understood({ scope, params }: { scope: Scope; params: ResultsParams & { rm?: string } }) {
  const { t, lang, idx } = useShop();
  const router = useRouter();
  if (scope.wiz) {
    const z = scope.wiz;
    const g = idx.garment(z.prod);
    return (
      <div className="understood" id="understood">
        <div className="und">
          <span className="lbl2">{t("Based on your answers")}</span>
          {[g ? pick(lang, g) : z.prod, z.fab, ...z.answers].map((l, i) => <span key={i} className="achip ghostchip" style={{ cursor: "default" }}>{t(l)}</span>)}
          {z.qty && <span className="achip ghostchip" style={{ cursor: "default" }}>{z.qty}</span>}
          <button className="link" onClick={() => router.push("/brand/assistant")}>{t("Ask the fabric assistant")}</button>
        </div>
        {z.dropped.length > 0 && <p className="saved warnline">{t("Nothing matched every answer, so we left out:")} {z.dropped.map((d) => t(d)).join("، ")}.</p>}
        <p className="saved">{t("You can fine-tune with the filters.")}</p>
      </div>
    );
  }
  if (!scope.search) return null;
  const { P, relaxed, active } = scope.search;
  const remove = (i: number) => {
    const rm = [...(params.rm ? params.rm.split(",").map(Number) : []), i];
    router.push(`/brand/fabrics?q=${encodeURIComponent(params.q ?? "")}&rm=${rm.join(",")}`);
  };
  return (
    <div className="understood" id="understood">
      <div className="und">
        <span className="lbl2">{t("Searching for")}</span>
        {P.C.some((c) => c.type !== "qty") ? P.C.map((c, i) => c.type === "qty" ? null : (
          <button key={i} className="achip ghostchip" aria-label={`${t("Remove")} ${t(condLabel(idx, lang, c))}`} onClick={() => remove(c.i ?? i)}>
            {t(condLabel(idx, lang, c))}<span aria-hidden="true">×</span>
          </button>
        )) : <span className="saved">{t("everything")}</span>}
      </div>
      {P.fixes.length > 0 && <p className="saved">{t("Showing results for")} <b>{P.fixes.map((x) => x[1]).join(", ")}</b> ({t("you typed")} {P.fixes.map((x) => x[0]).join(", ")}).</p>}
      {active.length > 0 && relaxed.length > 0 && <p className="saved warnline">{t("No exact match, so we loosened:")} {relaxed.map((r) => t(r)).join("، ")}. {t("These are the closest fabrics.")}</p>}
      {!active.length && P.C.length > 0 && <p className="saved warnline">{t(`We couldn't match “${P.raw}”. Try a fabric type, a product or a weight, or browse below.`)}</p>}
    </div>
  );
}

