"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { FilterOption } from "@/db/schema";
import { api, ApiError } from "@/lib/api-client";
import type { FabricInput } from "@/lib/catalog-input";
import { loc } from "@/lib/i18n";
import { useI18n } from "../I18nProvider";

type Category = {
  id: string;
  nameEn: string;
  nameAr: string;
  filters: { key: string; type: "one" | "many" | "bool" | "yesno"; labelEn: string; labelAr: string; options: FilterOption[] }[];
};
type Named = { key: string; nameEn: string; nameAr: string; swatch?: string };

const EMPTY = (categoryId: string): FabricInput => ({
  categoryId, supplierRef: "", nameEn: "", nameAr: "", unit: "m", gsm: null, widthCm: null, compositionEn: "", compositionAr: "",
  compositionKey: null, swatch: null, shrinkagePct: null, sanforized: false, moq: 0, rollSize: null, sampleAvailable: true, repeatSupply: "regular",
  garments: [], feels: [], attributes: {}, colorKeys: [], prices: [{ minQty: 1, price: null }], isActive: true,
});

/** Add or edit a fabric: basics, price tiers, colours, garments and category details. */
export function FabricForm({
  supplierId,
  fabricId,
  initial,
  categories,
  colors,
  garments,
  compositions,
}: {
  supplierId: number;
  fabricId?: number;
  initial?: FabricInput;
  categories: Category[];
  colors: Named[];
  garments: Named[];
  compositions: Named[];
}) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [v, setV] = useState<FabricInput>(initial ?? EMPTY(categories[0]?.id ?? ""));
  // Prices are edited as text so a field can be empty ("ask for price").
  const [tiers, setTiers] = useState(v.prices.map((p) => ({ minQty: String(p.minQty), price: p.price?.toString() ?? "" })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const category = categories.find((c) => c.id === v.categoryId);
  const set = <K extends keyof FabricInput>(k: K, value: FabricInput[K]) => setV((s) => ({ ...s, [k]: value }));
  const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));
  const toggle = (k: "colorKeys" | "garments", key: string) => set(k, v[k].includes(key) ? v[k].filter((x) => x !== key) : [...v[k], key]);
  const setAttr = (key: string, value: string | boolean | string[] | undefined) => {
    const attrs = { ...v.attributes };
    if (value === undefined || value === "" || (Array.isArray(value) && !value.length)) delete attrs[key];
    else attrs[key] = value;
    set("attributes", attrs);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body: FabricInput = {
      ...v,
      prices: tiers.filter((tier) => tier.minQty !== "").map((tier) => ({ minQty: Number(tier.minQty), price: numOrNull(tier.price) })),
    };
    try {
      if (fabricId) await api(`/api/venduo/fabrics/${fabricId}`, { method: "PUT", body });
      else await api(`/api/venduo/suppliers/${supplierId}/fabrics`, { body });
      router.push(`/venduo/suppliers/${supplierId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("common.error"));
      setBusy(false);
    }
  }

  const input = (label: string, value: string | number | null | undefined, onChange: (s: string) => void, opts: { required?: boolean; dir?: "ltr" | "rtl"; numeric?: boolean } = {}) => (
    <div className="field">
      <label>{label}</label>
      <input className="input" required={opts.required} dir={opts.dir} inputMode={opts.numeric ? "decimal" : undefined} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
    </div>
  );

  return (
    <form className="stack-lg" onSubmit={submit}>
      <section className="panel section">
        <h2>{t("fform.basics")}</h2>
        <div className="form-grid">
          {input(t("fform.nameEn"), v.nameEn, (s) => set("nameEn", s), { required: true, dir: "ltr" })}
          {input(t("fform.nameAr"), v.nameAr, (s) => set("nameAr", s), { required: true, dir: "rtl" })}
          {input(t("fform.ref"), v.supplierRef, (s) => set("supplierRef", s), { required: true, dir: "ltr" })}
          <div className="field">
            <label>{t("fform.category")}</label>
            <select className="select" value={v.categoryId} onChange={(e) => setV((s) => ({ ...s, categoryId: e.target.value, attributes: {} }))}>
              {categories.map((c) => <option key={c.id} value={c.id}>{loc(lang, c, "name")}</option>)}
            </select>
          </div>
          <div className="field">
            <label>{t("fform.unit")}</label>
            <select className="select" value={v.unit} onChange={(e) => set("unit", e.target.value as "m" | "kg")}>
              <option value="m">{t("unit.m")}</option>
              <option value="kg">{t("unit.kg")}</option>
            </select>
          </div>
          {input(t("fform.gsm"), v.gsm, (s) => set("gsm", numOrNull(s)), { numeric: true })}
          {input(t("fform.width"), v.widthCm, (s) => set("widthCm", numOrNull(s)), { numeric: true })}
          {input(t("fform.compEn"), v.compositionEn, (s) => set("compositionEn", s), { dir: "ltr" })}
          {input(t("fform.compAr"), v.compositionAr, (s) => set("compositionAr", s), { dir: "rtl" })}
          <div className="field">
            <label>{t("fform.compGroup")}</label>
            <select className="select" value={v.compositionKey ?? ""} onChange={(e) => set("compositionKey", e.target.value || null)}>
              <option value="">—</option>
              {compositions.map((c) => <option key={c.key} value={c.key}>{loc(lang, c, "name")}</option>)}
            </select>
          </div>
          {input(t("fform.shrinkage"), v.shrinkagePct, (s) => set("shrinkagePct", numOrNull(s)), { numeric: true })}
          {input(t("fform.moq"), v.moq, (s) => set("moq", Number(s) || 0), { numeric: true })}
          {input(t("fform.roll"), v.rollSize, (s) => set("rollSize", numOrNull(s)), { numeric: true })}
          <div className="field">
            <label>{t("fform.supply")}</label>
            <select className="select" value={v.repeatSupply} onChange={(e) => set("repeatSupply", e.target.value as FabricInput["repeatSupply"])}>
              {(["regular", "limited", "leftover"] as const).map((s) => <option key={s} value={s}>{t(`supply.${s}`)}</option>)}
            </select>
          </div>
        </div>
        <div className="row">
          <label className="check"><input type="checkbox" checked={v.sampleAvailable} onChange={(e) => set("sampleAvailable", e.target.checked)} />{t("fform.sample")}</label>
          <label className="check"><input type="checkbox" checked={v.sanforized} onChange={(e) => set("sanforized", e.target.checked)} />{t("fform.sanforized")}</label>
          <label className="check"><input type="checkbox" checked={v.isActive} onChange={(e) => set("isActive", e.target.checked)} />{t("fform.active")}</label>
        </div>
      </section>

      <section className="panel section">
        <h2>{t("fform.prices")}</h2>
        {tiers.map((tier, i) => (
          <div key={i} className="row">
            <input className="input" style={{ maxWidth: 160 }} inputMode="decimal" required placeholder={t("fform.tierMin")} aria-label={t("fform.tierMin")} value={tier.minQty} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, minQty: e.target.value } : x)))} />
            <span className="muted">{t(v.unit === "kg" ? "unit.kg" : "unit.m")} →</span>
            <input className="input" style={{ maxWidth: 220 }} inputMode="decimal" placeholder={t("fform.tierPrice")} aria-label={t("fform.tierPrice")} value={tier.price} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} />
            <span className="muted">{t("common.egp")}</span>
            {tiers.length > 1 && <button type="button" className="btn ghost small" onClick={() => setTiers(tiers.filter((_, j) => j !== i))}>✕</button>}
          </div>
        ))}
        <div><button type="button" className="btn small" onClick={() => setTiers([...tiers, { minQty: "", price: "" }])}>{t("fform.addTier")}</button></div>
      </section>

      <section className="panel section">
        <h2>{t("fform.colours")}</h2>
        <div className="row">
          {colors.map((c) => (
            <button type="button" key={c.key} className={`chip${v.colorKeys.includes(c.key) ? " on" : ""}`} onClick={() => toggle("colorKeys", c.key)} aria-pressed={v.colorKeys.includes(c.key)}>
              <span className="swatch" style={{ background: c.swatch }} />
              {loc(lang, c, "name")}
            </button>
          ))}
        </div>
        <h2>{t("fform.garments")}</h2>
        <div className="row">
          {garments.map((g) => (
            <button type="button" key={g.key} className={`chip${v.garments.includes(g.key) ? " on" : ""}`} onClick={() => toggle("garments", g.key)} aria-pressed={v.garments.includes(g.key)}>
              {loc(lang, g, "name")}
            </button>
          ))}
        </div>
      </section>

      {category && category.filters.length > 0 && (
        <section className="panel section">
          <h2>{t("fform.details")}</h2>
          <div className="form-grid">
            {category.filters.map((f) => {
              const value = v.attributes[f.key];
              if (f.type === "bool") {
                return (
                  <label key={f.key} className="check">
                    <input type="checkbox" checked={value === true} onChange={(e) => setAttr(f.key, e.target.checked ? true : undefined)} />
                    {f.options[0] ? loc(lang, f.options[0], "label") : loc(lang, f, "label")}
                  </label>
                );
              }
              if (f.type === "yesno") {
                return (
                  <div key={f.key} className="field">
                    <label>{loc(lang, f, "label")}</label>
                    <select className="select" value={value === true ? "yes" : value === false ? "no" : ""} onChange={(e) => setAttr(f.key, e.target.value === "" ? undefined : e.target.value === "yes")}>
                      <option value="">—</option>
                      <option value="yes">{t("common.yes")}</option>
                      <option value="no">{t("common.no")}</option>
                    </select>
                  </div>
                );
              }
              if (f.type === "one") {
                return (
                  <div key={f.key} className="field">
                    <label>{loc(lang, f, "label")}</label>
                    <select className="select" value={typeof value === "string" ? value : ""} onChange={(e) => setAttr(f.key, e.target.value || undefined)}>
                      <option value="">—</option>
                      {f.options.map((o) => <option key={o.value} value={o.value}>{loc(lang, o, "label")}</option>)}
                    </select>
                  </div>
                );
              }
              const picked = Array.isArray(value) ? value : [];
              return (
                <fieldset key={f.key} className="field" style={{ border: 0, padding: 0, margin: 0 }}>
                  <legend className="label">{loc(lang, f, "label")}</legend>
                  {f.options.map((o) => (
                    <label key={o.value} className="check">
                      <input type="checkbox" checked={picked.includes(o.value)} onChange={() => setAttr(f.key, picked.includes(o.value) ? picked.filter((x) => x !== o.value) : [...picked, o.value])} />
                      {loc(lang, o, "label")}
                    </label>
                  ))}
                </fieldset>
              );
            })}
          </div>
        </section>
      )}

      {error && <div className="error-text" role="alert">{error}</div>}
      <div className="row">
        <button className="btn primary" disabled={busy}>{busy ? t("common.saving") : t("common.save")}</button>
        <button type="button" className="btn" onClick={() => router.back()}>{t("common.cancel")}</button>
      </div>
    </form>
  );
}
