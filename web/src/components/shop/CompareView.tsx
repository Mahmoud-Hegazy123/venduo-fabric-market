"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AVL, fmt, KNITS, oz, photoOf, pick, priceRange, unitPrice } from "@/lib/brand/engine";
import type { CatalogFabric } from "@/lib/catalog-types";
import { specRows } from "./FabricView";
import { useBodyView, useShop } from "./ShopProvider";
import { Tip } from "./Tip";

type Row = { label: string; show: (f: CatalogFabric) => React.ReactNode; text: (f: CatalogFabric) => string; num?: (f: CatalogFabric) => number | null };

const BEST: Record<string, string> = { Price: "Lowest", "Can I buy it again?": "Most reliable", "Minimum order": "Lowest", Supplier: "Fastest reply", Shrinkage: "Lowest" };

export function CompareView() {
  const { t, lang, idx, qty, setQty, cmp, toggleCmp, saved, openSave, openReq } = useShop();
  const router = useRouter();
  const [diffOnly, setDiffOnly] = useState(false);
  useBodyView("compare");
  const L = cmp.map((id) => idx.fabric(id)).filter((f): f is CatalogFabric => !!f);
  const q = +qty;

  if (L.length < 2) {
    return (
      <div id="view-compare">
        <div className="cmphead"><div><h1>{t("Compare fabrics")}</h1><p className="sub">{t("Pick at least 2 fabrics with “Compare” on any card.")}</p></div></div>
        <button className="btn" onClick={() => router.push("/brand")}>{t("Browse fabrics")}</button>
      </div>
    );
  }

  const units = [...new Set(L.map((f) => f.unit))];
  const price = (f: CatalogFabric) => unitPrice(f, q);
  const priceText = (f: CatalogFabric) => {
    if (q > 0) { const v = price(f); return v == null ? t("Ask for price") : `${t("EGP")} ${fmt(v)}/${t(f.unit)}`; }
    const r = priceRange(f);
    return r ? `${t("EGP")} ${fmt(r.lo)}–${fmt(r.hi)}/${t(f.unit)}` : t("Ask for price");
  };
  const sup = (f: CatalogFabric) => idx.supplier(f.sup);
  const swatches = (f: CatalogFabric) => (
    <><span className="colrow" style={{ justifyContent: "flex-start" }}>{f.col.map((c) => { const col = idx.color(c); return <i key={c} title={col ? pick(lang, col) : c} style={{ background: col?.swatch }} />; })}</span> <small style={{ color: "var(--muted)" }}>{f.col.length}</small></>
  );

  const rows: Row[] = [
    {
      label: "Price",
      show: (f) => <>{priceText(f)}{q > 0 && price(f) != null && <><br /><small style={{ color: "var(--muted)" }}>{t(`≈ EGP ${fmt(price(f)! * q)} for ${fmt(q)} ${f.unit}`)}</small></>}</>,
      text: priceText,
      num: price,
    },
    { label: "Can I buy it again?", show: (f) => t(AVL[f.av]), text: (f) => f.av, num: (f) => ({ regular: 0, limited: 1, leftover: 2 })[f.av] },
    { label: "Minimum order", show: (f) => (f.moq ? t(`${f.moq} ${f.unit}`) : t("No minimum")), text: (f) => `${f.moq}${f.unit}`, num: (f) => f.moq },
    {
      label: "Supplier",
      show: (f) => <>{pick(lang, sup(f))}<br /><small style={{ color: "var(--muted)" }}>{t(sup(f).type === "mill" ? "Mill" : "Large trader")}{sup(f).reply != null && <> · {t(`replies in ~${sup(f).reply} h`)}</>}</small></>,
      text: (f) => f.sup,
      num: (f) => sup(f).reply,
    },
    { label: "Fabric type", show: (f) => { const x = idx.fabricType(f.fabricType); return x ? pick(lang, x) : "—"; }, text: (f) => f.fabricType ?? "" },
    { label: "Weight", show: (f) => t(`${f.gsm} GSM${KNITS.includes(f.section ?? "") ? "" : ` · ${oz(f.gsm)} oz`}`), text: (f) => String(f.gsm) },
    { label: "Width", show: (f) => t(`${f.w} cm`), text: (f) => String(f.w) },
    { label: "Shrinkage", show: (f) => t(`${f.shr}%${f.sanf ? " · pre-shrunk" : ""}`), text: (f) => `${f.shr}${f.sanf}`, num: (f) => f.shr },
    { label: "Composition", show: (f) => (lang === "ar" ? f.compAr : f.compEn), text: (f) => f.compEn },
    { label: "Colours", show: swatches, text: (f) => f.col.join() },
  ];
  // Category details from the spec list, once per label.
  const skip = new Set(["Category", "Composition", "Weight", "Width", "Shrinkage", "Colours", "Minimum order", "Roll size"]);
  const extra: string[] = [];
  L.forEach((f) => specRows(idx, lang, t, f).forEach(([k]) => { if (!skip.has(k) && !extra.includes(k)) extra.push(k); }));
  const cell = (f: CatalogFabric, k: string) => specRows(idx, lang, t, f).find((x) => x[0] === k)?.[1];
  extra.forEach((k) => rows.push({
    label: k,
    show: (f) => cell(f, k) ?? <span style={{ color: "var(--tertiary)" }}>—</span>,
    text: (f) => { const v = cell(f, k); return typeof v === "string" ? v : v ? "x" : "—"; },
  }));

  const body = rows.map((r) => {
    const texts = L.map(r.text);
    const differs = new Set(texts).size > 1;
    if (diffOnly && !differs) return null;
    let best = -1;
    if (r.num && differs && (r.label !== "Price" || units.length === 1)) {
      const ns = L.map(r.num);
      const ok = ns.filter((n): n is number => n != null);
      if (ok.length) {
        const target = Math.min(...ok);
        if (ns.filter((n) => n === target).length === 1) best = ns.indexOf(target);
      }
    }
    return (
      <tr key={r.label} className={differs ? "diff" : ""}>
        <th scope="row">{t(r.label)}<Tip k={r.label} /></th>
        {L.map((f, i) => <td key={f.id}>{r.show(f)}{i === best && <span className="best">{t(BEST[r.label] ?? "Best")}</span>}</td>)}
      </tr>
    );
  });

  return (
    <div id="view-compare">
      <div className="cmphead">
        <div><h1>{t("Compare fabrics")}</h1><p className="sub">{t("Rows that differ are highlighted.")}</p></div>
        <div className="cmptools">
          <label htmlFor="cq">{t("I need")}</label>
          <input id="cq" type="number" min={0} step={10} value={qty} placeholder="300" onChange={(e) => setQty(e.target.value)} />
          <span>{units.map((u) => t(u)).join(" / ")}</span>
          <label className="tg"><input type="checkbox" checked={diffOnly} onChange={(e) => setDiffOnly(e.target.checked)} />{t("Show only differences")}</label>
        </div>
      </div>
      {units.length > 1 && <p className="sub" style={{ margin: "0 0 10px" }}>{t(`These fabrics are priced in different units (${units.join(" and ")}), so prices aren't ranked.`)}</p>}
      <div className="cmpscroll">
        <table className="ctab" style={{ ["--compare-count" as string]: L.length }}>
          <thead>
            <tr>
              <th scope="row" />
              {L.map((f) => (
                <td key={f.id}>
                  <div className="ccol">
                    <img className="cphoto" src={photoOf(idx, f)} alt={pick(lang, f)} loading="lazy" style={{ cursor: "pointer" }} onClick={() => router.push(`/brand/fabrics/${f.id}`)} />
                    <b>{pick(lang, f)}</b>
                    <small>{pick(lang, sup(f))}</small>
                    <button className="rm" onClick={() => toggleCmp(f.id)}>{t("Remove")}</button>
                  </div>
                </td>
              ))}
            </tr>
          </thead>
          <tbody>
            {body}
            <tr>
              <th scope="row" />
              {L.map((f) => (
                <td key={f.id}>
                  <div className="cacts">
                    <button className="btn ghost" onClick={() => openSave(f.id)}>{f.id in saved ? `♥ ${t("Saved")}` : `♡ ${t("Save")}`}</button>
                    {f.sample && <button className="btn ghost" onClick={() => openReq({ type: "sample", ids: [f.id] })}>{t("Get a sample")}</button>}
                    <button className="btn" onClick={() => openReq({ type: "buy", ids: [f.id] })}>{t("Ask to buy")}</button>
                  </div>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      {cmp.length < 3 && <p className="sub" style={{ marginTop: 12 }}>{t("You can add one more fabric with “Compare” on any card.")}</p>}
    </div>
  );
}
