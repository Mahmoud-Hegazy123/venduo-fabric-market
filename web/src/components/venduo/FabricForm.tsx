"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { FabricInput } from "@/lib/catalog-input";
import { loc } from "@/lib/i18n";
import type { Source, Warning } from "@/lib/fabric-inference";
import type { FormLists } from "@/server/services/catalog";
import { TRIM_TYPES } from "@/lib/trims";
import { useI18n } from "../I18nProvider";

/** Section filter keys that are fabric fields (set elsewhere in the form), not type details. */
const FIELD_KEYS = new Set(["type", "structure", "finishState", "stretchy", "stretchKind", "widthForm", "opacity", "drape", "patternType", "perf"]);
const SAMPLE_KINDS = ["swatch", "hanger", "metre", "yardage"] as const;

const EMPTY = (fabricTypeKey: string): FabricInput => ({
  supplierRef: "", nameEn: "", nameAr: "", fabricTypeKey, structureKey: null, gsm: null, glm: null, widthCm: null, widthForm: null,
  fibers: [{ fiber: "cotton", pct: 100, recycled: false }], compositionEn: "", compositionAr: "", stretch: null, stretchPct: null,
  finishStateKey: "dyed", patternTypeKey: "solid", patternMethodKey: null, opacity: null, drape: null, originCountry: null, careInstructions: null,
  shrinkagePct: null, sanforized: false, colorKeys: [], colorCodes: {}, limitedColors: [], variants: [], season: null, fieldSources: {}, endUses: [], performance: [], attributes: {}, swatch: null,
  offer: { unit: "m", rollSize: null, rollSizeUnit: null, moq: 0, leadDaysMin: null, leadDaysMax: null, repeatSupply: "regular", customColor: false, customColorMoq: null, stockQty: null, availability: null, prices: [{ minQty: 1, price: null }] },
  samples: ["swatch", "metre", "hanger"], isActive: true,
});

/** Field each form control edits, for its source badge. */
const FIELD_OF: Record<string, string> = {
  "f-name-en": "nameEn", "f-name-ar": "nameAr", "f-ref": "supplierRef", "f-type": "fabricTypeKey", "f-gsm": "gsm", "f-width": "widthCm",
  "f-form": "widthForm", "f-glm": "glm", "f-finish": "finishStateKey", "f-pattern": "patternTypeKey", "f-opacity": "opacity", "f-drape": "drape",
  "f-unit": "unit", "f-season": "season", "f-shrinkage": "shrinkagePct",
};

/** Add or edit a fabric: what it is (type, fibres, look) and how it is sold (unit, minimum, prices, samples). */
export function FabricForm({ supplierId, fabricId, initial, lists, notes, onSaved, confirmDraftId, onCancel, prepare, prefilled = [], hideColours = false }: {
  supplierId: number;
  fabricId?: number;
  initial?: FabricInput;
  lists: FormLists;
  /** From a catalog read: what to ask the supplier, what to check, likely types. */
  notes?: { missing: string[]; warnings: Warning[]; typeCandidates: string[]; uses?: { seen: string[]; suggested: string[] } };
  /** Called after saving instead of going back to the supplier page. */
  onSaved?: (id: number) => void | Promise<void>;
  /**
   * Saving a draft read from a catalog: it goes through the draft's confirm route, and the minimum
   * order and availability must be filled in (they are never guessed). Price and stock may stay empty.
   */
  confirmDraftId?: number;
  onCancel?: () => void;
  /** Last changes to what is saved, e.g. the colours chosen in a catalog review. */
  prepare?: (body: FabricInput) => FabricInput;
  /** Field ids filled from the supplier's selling defaults: marked so nobody confirms them unseen. */
  prefilled?: string[];
  /** Hide the form's colour picker when the review screen manages colours separately. */
  hideColours?: boolean;
}) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [v, setV] = useState<FabricInput>(initial ?? EMPTY(lists.fabricTypes[0]?.key ?? ""));
  // Numbers are edited as text so a field can be empty ("ask for price", "not stated").
  const [tiers, setTiers] = useState(v.offer.prices.map((p) => ({ minQty: String(p.minQty), price: p.price?.toString() ?? "" })));
  const [fibers, setFibers] = useState(v.fibers.map((f) => ({ ...f, pct: String(f.pct) })));
  const strict = confirmDraftId !== undefined;
  const [moq, setMoq] = useState(strict && !prefilled.includes("f-moq") ? "" : String(v.offer.moq));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Editing a field that came from a catalog marks it as confirmed by the team.
  const confirm = (sources: FabricInput["fieldSources"], k: string) => (sources[k] ? { ...sources, [k]: "confirmed" as const } : sources);
  const set = <K extends keyof FabricInput>(k: K, value: FabricInput[K]) => setV((s) => ({ ...s, [k]: value, fieldSources: confirm(s.fieldSources, k as string) }));
  const setOffer = <K extends keyof FabricInput["offer"]>(k: K, value: FabricInput["offer"][K]) =>
    setV((s) => ({ ...s, offer: { ...s.offer, [k]: value }, fieldSources: confirm(s.fieldSources, k as string) }));
  const fromDefaults = (id: string) => (prefilled.includes(id) ? <span className="src-badge src-default">{t("fform.fromDefaults")}</span> : null);
  const badge = (field: string | undefined) => {
    const src = field ? (v.fieldSources[field] as Source | undefined) : undefined;
    return src ? <span className={`src-badge src-${src}`}>{t(`src.${src}`)}</span> : null;
  };
  const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));
  const toggle = (k: "colorKeys" | "endUses" | "performance", key: string) => {
    const off = v[k].includes(key);
    set(k, off ? v[k].filter((x) => x !== key) : [...v[k], key]);
    // Unticking one of our colours drops the supplier colours matched to it.
    if (k === "colorKeys" && off) setV((s) => ({ ...s, variants: s.variants.filter((x) => x.colorKey !== key) }));
  };
  const setAttr = (key: string, value: string | boolean | string[] | undefined) => {
    const attrs = { ...v.attributes };
    if (value === undefined || value === "" || (Array.isArray(value) && !value.length)) delete attrs[key];
    else attrs[key] = value;
    set("attributes", attrs);
  };

  const type = lists.fabricTypes.find((x) => x.key === v.fabricTypeKey);
  const knit = type?.construction === "knit";
  const usualStructure = lists.structures.find((x) => x.key === type?.structure);
  const details = (lists.sections.find((x) => x.types.includes(v.fabricTypeKey))?.filters ?? []).filter((f) => !FIELD_KEYS.has(f.key));
  const total = fibers.reduce((sum, f) => sum + (Number(f.pct) || 0), 0);
  // A trim (rib, derby, collars and cuffs) can be saved before its supplier states the composition.
  const trim = TRIM_TYPES.includes(v.fabricTypeKey);
  const unitLabel = v.offer.unit === "roll" ? t("fform.unitRoll") : t(v.offer.unit === "kg" ? "unit.kg" : "unit.m");
  const name = (x: { nameEn: string; nameAr: string }) => loc(lang, x, "name");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const raw: FabricInput = {
      ...v,
      fibers: fibers.filter((f) => f.pct !== "").map((f) => ({ fiber: f.fiber, pct: Number(f.pct), recycled: f.recycled })),
      offer: { ...v.offer, moq: Number(moq) || 0, prices: tiers.filter((tier) => tier.minQty !== "").map((tier) => ({ minQty: Number(tier.minQty), price: numOrNull(tier.price) })) },
    };
    const body = prepare ? prepare(raw) : raw;
    try {
      let savedId = fabricId;
      if (strict) savedId = (await api<{ id: number }>(`/api/venduo/imports/drafts/${confirmDraftId}/confirm`, { body })).id;
      else if (fabricId) await api(`/api/venduo/fabrics/${fabricId}`, { method: "PUT", body });
      else savedId = (await api<{ id: number }>(`/api/venduo/suppliers/${supplierId}/fabrics`, { body })).id;
      if (onSaved) { await onSaved(savedId!); setBusy(false); return; }
      router.push(`/venduo/suppliers/${supplierId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("common.error"));
      setBusy(false);
    }
  }

  const input = (id: string, label: string, value: string | number | null | undefined, onChange: (s: string) => void, opts: { required?: boolean; dir?: "ltr" | "rtl"; numeric?: boolean; hint?: string } = {}) => (
    <div className="field">
      <label htmlFor={id}>{label} {badge(FIELD_OF[id])}{fromDefaults(id)}</label>
      <input id={id} className="input" required={opts.required} dir={opts.dir} inputMode={opts.numeric ? "decimal" : undefined} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
      {opts.hint && <span className="muted small">{opts.hint}</span>}
    </div>
  );
  const select = (id: string, label: string, value: string | null | undefined, onChange: (s: string | null) => void, options: { value: string; label: string }[], empty: string | null = "—") => (
    <div className="field">
      <label htmlFor={id}>{label} {badge(FIELD_OF[id])}{fromDefaults(id)}</label>
      <select id={id} className="select" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        {empty !== null && <option value="">{empty}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
  const named = (list: { key: string; nameEn: string; nameAr: string }[]) => list.map((x) => ({ value: x.key, label: name(x) }));

  const basicsPrimary = (
    <div className="form-grid">
      {input("f-name-ar", t("fform.nameAr"), v.nameAr, (s) => set("nameAr", s), { required: true, dir: "rtl" })}
      {input("f-name-en", t("fform.nameEn"), v.nameEn, (s) => set("nameEn", s), { required: true, dir: "ltr" })}
      {input("f-ref", t("fform.ref"), v.supplierRef, (s) => set("supplierRef", s), { required: true, dir: "ltr" })}
      <div className="field">
        <label htmlFor="f-type">{t("fform.type")} {badge("fabricTypeKey")}</label>
        <select id="f-type" className="select" required value={v.fabricTypeKey} onChange={(e) => setV((s) => ({ ...s, fabricTypeKey: e.target.value, structureKey: null, attributes: {} }))}>
          {lists.constructions.map((c) => {
            const group = lists.fabricTypes.filter((x) => x.construction === c.key);
            return group.length ? (
              <optgroup key={c.key} label={name(c)}>
                {group.map((x) => <option key={x.key} value={x.key}>{name(x)}</option>)}
              </optgroup>
            ) : null;
          })}
        </select>
        <span className="muted small">{t("fform.typeHint")}</span>
      </div>
      {input("f-gsm", t("fform.gsm"), v.gsm, (s) => set("gsm", numOrNull(s)), { numeric: true })}
      {input("f-width", t("fform.width"), v.widthCm, (s) => set("widthCm", numOrNull(s)), { numeric: true })}
    </div>
  );

  const basicsExtra = (
    <>
      <div className="form-grid">
        {select("f-structure", t("fform.structure"), v.structureKey, (s) => set("structureKey", s),
          named(lists.structures.filter((x) => x.construction === type?.construction && x.key !== type?.structure)),
          usualStructure ? t("fform.structureUsual", { name: name(usualStructure) }) : t("fform.structureNone"))}
        {input("f-season", t("fform.season"), v.season, (s) => set("season", s || null))}
        {knit
          ? select("f-form", t("fform.widthForm"), v.widthForm, (s) => set("widthForm", s as FabricInput["widthForm"]), [{ value: "open", label: t("fform.open") }, { value: "tubular", label: t("fform.tubular") }])
          : input("f-glm", t("fform.glm"), v.glm, (s) => set("glm", numOrNull(s)), { numeric: true })}
      </div>
      <div className="row">
        <label className="check"><input type="checkbox" checked={v.isActive} onChange={(e) => set("isActive", e.target.checked)} />{t("fform.active")}</label>
      </div>
    </>
  );

  const compositionSection = (
    <section className="panel section">
      <h2>{t("fform.composition")} {badge("fibers")}</h2>
      {fibers.map((f, i) => (
        <div key={i} className="row">
          <select className="select" style={{ maxWidth: 200 }} aria-label={t("fform.fiber")} value={f.fiber} onChange={(e) => setFibers(fibers.map((x, j) => (j === i ? { ...x, fiber: e.target.value } : x)))}>
            {lists.fibers.map((x) => <option key={x.key} value={x.key}>{name(x)}</option>)}
          </select>
          <input className="input" style={{ maxWidth: 110 }} inputMode="decimal" required aria-label={t("fform.pct")} value={f.pct} onChange={(e) => setFibers(fibers.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))} />
          <span className="muted">%</span>
          <label className="check"><input type="checkbox" checked={f.recycled} onChange={(e) => setFibers(fibers.map((x, j) => (j === i ? { ...x, recycled: e.target.checked } : x)))} />{t("fform.recycled")}</label>
          {fibers.length > 1 && <button type="button" className="btn ghost small" aria-label="✕" onClick={() => setFibers(fibers.filter((_, j) => j !== i))}>✕</button>}
        </div>
      ))}
      <div className="row">
        <button type="button" className="btn small" onClick={() => setFibers([...fibers, { fiber: "elastane", pct: "", recycled: false }])}>{t("fform.addFiber")}</button>
        {trim && !fibers.some((f) => f.pct !== "") ? (
          <span className="muted">{t("fform.trimComposition")}</span>
        ) : (
          <span className={Math.abs(total - 100) <= 0.5 ? "muted" : "error-text"}>{Math.abs(total - 100) <= 0.5 ? t("fform.total", { n: String(+total.toFixed(1)) }) : `${t("fform.total", { n: String(+total.toFixed(1)) })} · ${t("fform.totalOff")}`}</span>
        )}
      </div>
      {strict ? (
        <details className="form-disclosure">
          <summary className="small muted">{t("pdf.customCompText")}</summary>
          <div className="form-grid" style={{ marginTop: 10 }}>
            {input("f-comp-en", `${t("fform.compText")} (EN)`, v.compositionEn, (s) => set("compositionEn", s), { dir: "ltr", hint: t("fform.compTextHint") })}
            {input("f-comp-ar", `${t("fform.compText")} (AR)`, v.compositionAr, (s) => set("compositionAr", s), { dir: "rtl" })}
          </div>
        </details>
      ) : (
        <div className="form-grid">
          {input("f-comp-en", `${t("fform.compText")} (EN)`, v.compositionEn, (s) => set("compositionEn", s), { dir: "ltr", hint: t("fform.compTextHint") })}
          {input("f-comp-ar", `${t("fform.compText")} (AR)`, v.compositionAr, (s) => set("compositionAr", s), { dir: "rtl" })}
        </div>
      )}
    </section>
  );

  const lookFields = (
    <>
      <div className="form-grid">
        {select("f-stretch", t("fform.stretch"), v.stretch, (s) => set("stretch", s as FabricInput["stretch"]),
          [{ value: "none", label: t("fform.stretchNone") }, { value: "two_way", label: t("fform.stretch2") }, { value: "four_way", label: t("fform.stretch4") }], t("fform.stretchUnset"))}
        {v.stretch && v.stretch !== "none" && input("f-stretch-pct", t("fform.stretchPct"), v.stretchPct, (s) => set("stretchPct", numOrNull(s)), { numeric: true })}
        {select("f-finish", t("fform.finish"), v.finishStateKey, (s) => set("finishStateKey", s), named(lists.finishStates))}
        {select("f-pattern", t("fform.pattern"), v.patternTypeKey, (s) => set("patternTypeKey", s), named(lists.patternTypes))}
        {v.patternTypeKey && v.patternTypeKey !== "solid" && select("f-pattern-method", t("fform.patternMethod"), v.patternMethodKey, (s) => set("patternMethodKey", s), named(lists.patternMethods))}
        {select("f-opacity", t("fform.opacity"), v.opacity, (s) => set("opacity", s as FabricInput["opacity"]),
          [{ value: "sheer", label: t("fform.sheer") }, { value: "semi_opaque", label: t("fform.semi") }, { value: "opaque", label: t("fform.opaque") }])}
        {select("f-drape", t("fform.drape"), v.drape, (s) => set("drape", s as FabricInput["drape"]),
          [{ value: "high", label: t("fform.drapeHigh") }, { value: "medium", label: t("fform.drapeMed") }, { value: "low", label: t("fform.drapeLow") }])}
        {input("f-shrinkage", t("fform.shrinkage"), v.shrinkagePct, (s) => set("shrinkagePct", numOrNull(s)), { numeric: true })}
        {select("f-origin", t("fform.origin"), v.originCountry, (s) => set("originCountry", s), named(lists.countries))}
        {input("f-care", t("fform.care"), v.careInstructions, (s) => set("careInstructions", s || null))}
      </div>
      <div className="row">
        <label className="check"><input type="checkbox" checked={v.sanforized} onChange={(e) => set("sanforized", e.target.checked)} />{t("fform.sanforized")}</label>
      </div>
    </>
  );

  const sellingExtra = (
    <div className="stack" style={{ marginTop: 12 }}>
      <div className="form-grid">
        {v.offer.unit !== "roll" && input("f-roll", t("fform.roll"), v.offer.rollSize, (s) => setOffer("rollSize", numOrNull(s)), { numeric: true })}
        {input("f-stock", `${t("fform.stock")} (${unitLabel})`, v.offer.stockQty, (s) => setOffer("stockQty", numOrNull(s)), { numeric: true })}
        {input("f-lead-min", t("fform.leadMin"), v.offer.leadDaysMin, (s) => setOffer("leadDaysMin", numOrNull(s)), { numeric: true })}
        {input("f-lead-max", t("fform.leadMax"), v.offer.leadDaysMax, (s) => setOffer("leadDaysMax", numOrNull(s)), { numeric: true })}
        {v.offer.customColor && input("f-custom-moq", t("fform.customColorMoq"), v.offer.customColorMoq, (s) => setOffer("customColorMoq", numOrNull(s)), { numeric: true })}
      </div>
      <div className="row">
        <label className="check"><input type="checkbox" checked={v.offer.customColor} onChange={(e) => setOffer("customColor", e.target.checked)} />{t("fform.customColor")}</label>
      </div>
      <h3>{t("fform.samples")}</h3>
      <div className="row">
        {SAMPLE_KINDS.map((k) => (
          <label key={k} className="check">
            <input type="checkbox" checked={v.samples.includes(k)} onChange={() => set("samples", v.samples.includes(k) ? v.samples.filter((x) => x !== k) : [...v.samples, k])} />
            {t(`fform.sample.${k}`)}
          </label>
        ))}
      </div>
    </div>
  );

  const sellingSection = (
    <section className="panel section">
      <h2>{t("fform.selling")}</h2>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="f-availability">{t("fform.availability")} {fromDefaults("f-availability")}</label>
          <select id="f-availability" className="select" required={strict} value={v.offer.availability ?? ""} onChange={(e) => setOffer("availability", (e.target.value || null) as FabricInput["offer"]["availability"])}>
            <option value="">—</option>
            {(["in_stock", "made_to_order", "out_of_stock"] as const).map((x) => <option key={x} value={x}>{t(`availability.${x}`)}</option>)}
          </select>
        </div>
        {input("f-moq", `${t("fform.moq")} (${unitLabel})`, moq, (s) => { setMoq(s); setOffer("moq", Number(s) || 0); }, { numeric: true, required: strict, hint: strict ? t("fform.moqHint") : undefined })}
        {select("f-unit", t("fform.unit"), v.offer.unit, (s) => setOffer("unit", (s ?? "m") as FabricInput["offer"]["unit"]),
          [{ value: "m", label: t("unit.m") }, { value: "kg", label: t("unit.kg") }, { value: "roll", label: t("fform.unitRoll") }], null)}
        {select("f-supply", t("fform.supply"), v.offer.repeatSupply, (s) => setOffer("repeatSupply", (s ?? "regular") as FabricInput["offer"]["repeatSupply"]),
          (["regular", "limited", "leftover"] as const).map((x) => ({ value: x, label: t(`supply.${x}`) })), null)}
        {v.offer.unit === "roll" && input("f-roll", t("fform.roll"), v.offer.rollSize, (s) => setOffer("rollSize", numOrNull(s)), { numeric: true, required: true })}
        {v.offer.unit === "roll" && select("f-roll-unit", t("fform.rollUnit"), v.offer.rollSizeUnit, (s) => setOffer("rollSizeUnit", s as "m" | "kg" | null),
          [{ value: "m", label: t("unit.m") }, { value: "kg", label: t("unit.kg") }])}
      </div>
      <h3>{t("fform.prices")}</h3>
      {tiers.map((tier, i) => (
        <div key={i} className="row">
          <input className="input" style={{ maxWidth: 160 }} inputMode="decimal" required placeholder={t("fform.tierMin")} aria-label={t("fform.tierMin")} value={tier.minQty} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, minQty: e.target.value } : x)))} />
          <span className="muted">{unitLabel} →</span>
          <input className="input" style={{ maxWidth: 220 }} inputMode="decimal" placeholder={t("fform.tierPrice")} aria-label={t("fform.tierPrice")} value={tier.price} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} />
          <span className="muted">{t("common.egp")}</span>
          {tiers.length > 1 && <button type="button" className="btn ghost small" aria-label="✕" onClick={() => setTiers(tiers.filter((_, j) => j !== i))}>✕</button>}
        </div>
      ))}
      <div><button type="button" className="btn small" onClick={() => setTiers([...tiers, { minQty: "", price: "" }])}>{t("fform.addTier")}</button></div>
      {strict ? (
        <details className="form-disclosure">
          <summary className="small muted">{t("pdf.moreSelling")}</summary>
          {sellingExtra}
        </details>
      ) : sellingExtra}
    </section>
  );

  const tagsFields = (
    <>
      {!hideColours && (
        <>
          <h3>{t("fform.colours")} {badge("colorKeys")}</h3>
          <div className="row">
            {lists.colors.map((c) => (
              <button type="button" key={c.key} className={`chip${v.colorKeys.includes(c.key) ? " on" : ""}`} onClick={() => toggle("colorKeys", c.key)} aria-pressed={v.colorKeys.includes(c.key)}>
                <span className="swatch" style={{ background: c.swatch }} />
                {name(c)}
                {v.colorKeys.includes(c.key) && v.colorCodes[c.key] && <span className="muted small ltr"> · {v.colorCodes[c.key]}</span>}
                {v.limitedColors.includes(c.key) && <span className="muted small"> · Limited</span>}
              </button>
            ))}
          </div>
        </>
      )}
      <h3>{t("fform.garments")} {badge("endUses")}</h3>
      <div className="row">
        {lists.garments.map((g) => (
          <button type="button" key={g.key} className={`chip${v.endUses.includes(g.key) ? " on" : ""}`} onClick={() => toggle("endUses", g.key)} aria-pressed={v.endUses.includes(g.key)}>
            {name(g)}
          </button>
        ))}
      </div>
      <h3>{t("fform.performance")}</h3>
      <div className="row">
        {lists.performance.map((p) => (
          <button type="button" key={p.key} className={`chip${v.performance.includes(p.key) ? " on" : ""}`} onClick={() => toggle("performance", p.key)} aria-pressed={v.performance.includes(p.key)}>
            {name(p)}
          </button>
        ))}
      </div>
    </>
  );

  const detailsFields = details.length > 0 && (
    <div className="form-grid">
      {details.map((f) => {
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
          return select(`f-d-${f.key}`, loc(lang, f, "label"), value === true ? "yes" : value === false ? "no" : null, (s) => setAttr(f.key, s === null ? undefined : s === "yes"),
            [{ value: "yes", label: t("common.yes") }, { value: "no", label: t("common.no") }]);
        }
        if (f.type === "one") {
          return <div key={f.key}>{select(`f-d-${f.key}`, loc(lang, f, "label"), typeof value === "string" ? value : null, (s) => setAttr(f.key, s ?? undefined), f.options.map((o) => ({ value: o.value, label: loc(lang, o, "label") })))}</div>;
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
  );

  return (
    <form className="stack-lg" onSubmit={submit}>
      {notes && (notes.missing.length > 0 || notes.warnings.length > 0 || notes.typeCandidates.length > 1 || !!notes.uses?.suggested.length) && (
        <section className="panel section draft-notes">
          {notes.typeCandidates.length > 1 && (
            <p><b>{t("pdf.types")}:</b> {notes.typeCandidates.map((k) => { const x = lists.fabricTypes.find((ft) => ft.key === k); return x ? name(x) : k; }).join(" / ")}</p>
          )}
          {notes.uses && notes.uses.suggested.length > 0 && (
            <p>
              <b>{t("fform.garments")}:</b>{" "}
              {notes.uses.seen.length > 0 && <>{t("pdf.usesSeen")}: {notes.uses.seen.map((k) => { const g = lists.garments.find((x) => x.key === k); return g ? name(g) : k; }).join("، ")} · </>}
              {t("pdf.usesSuggested")}: {notes.uses.suggested.map((k) => { const g = lists.garments.find((x) => x.key === k); return g ? name(g) : k; }).join("، ")}
            </p>
          )}
          {notes.missing.length > 0 && <p><b>{t("pdf.missing")}:</b> {notes.missing.map((m) => t(`missing.${m}` as never)).join("، ")}</p>}
          {notes.warnings.length > 0 && (
            <div><b>{t("pdf.warnings")}:</b><ul>{notes.warnings.map((w, i) => <li key={i}>{t(`warn.${w.key}` as never, w.values)}</li>)}</ul></div>
          )}
        </section>
      )}

      <section className="panel section">
        <h2>{t("fform.basics")}</h2>
        {basicsPrimary}
        {!strict && basicsExtra}
      </section>

      {strict ? (
        <>
          {sellingSection}
          {compositionSection}
          <details className="panel">
            <summary className="upload-summary">
              <b>{t("pdf.moreSpecs")}</b>
              <span className="muted small">{t("pdf.moreSpecsHint")}</span>
            </summary>
            <div className="stack-lg" style={{ marginTop: 16 }}>
              <div className="section">{basicsExtra}</div>
              <div className="section"><h3>{t("fform.look")}</h3>{lookFields}</div>
              <div className="section">{tagsFields}</div>
              {detailsFields && <div className="section"><h3>{t("fform.details")}</h3>{detailsFields}</div>}
            </div>
          </details>
        </>
      ) : (
        <>
          {compositionSection}
          <section className="panel section">
            <h2>{t("fform.look")}</h2>
            {lookFields}
          </section>
          {sellingSection}
          <section className="panel section">{tagsFields}</section>
          {detailsFields && (
            <section className="panel section">
              <h2>{t("fform.details")}</h2>
              {detailsFields}
            </section>
          )}
        </>
      )}

      <div className={strict ? "draft-save-bar" : "stack"}>
        {error && <div className="error-text" role="alert">{error}</div>}
        <div className="row">
          <button className="btn primary" disabled={busy}>{busy ? t("common.saving") : t(strict ? "pdf.confirm" : "common.save")}</button>
          <button type="button" className="btn" onClick={() => (onCancel ? onCancel() : router.back())}>{t("common.cancel")}</button>
        </div>
      </div>
    </form>
  );
}
