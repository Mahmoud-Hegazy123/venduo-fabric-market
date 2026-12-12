"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "../I18nProvider";

type Row = {
  rowNumber: number | null; sectionHeading: string | null; nameAr: string | null; nameEn: string | null; supplierRef: string | null;
  compositionText: string | null; widthCm: number | null; gsm: number | null; weightOz: number | null; metersPerKg: number | null;
  prices: Record<string, number>; isAccessory: boolean;
};
export type PriceList = {
  effectiveDate: string | null; currency: string; unitGuess: "m" | "kg" | null; columns: { key: string; label: string }[]; defaultGradeKey: string | null;
  vatExcluded: boolean | null; vatPct: number | null; creditSurchargePct: number | null;
  colorSurcharges: { label: string; deltaEgp: number; colorHint: string | null }[]; notes: string[]; rows: Row[];
};
export type Match = { kind: "fabric" | "draft"; id: number; name: string; confidence: "exact" | "fuzzy"; score: number; currentPrice: number | null } | null;
type Action = "update_fabric" | "update_draft" | "create_draft" | "skip";
type Result = { updatedFabrics: number[]; updatedDrafts: number[]; createdDrafts: number[]; skipped: number; errors: string[] };

/** A row worth a new draft: a trim (rib, derby, collars and cuffs, sold beside the fabrics), or a fabric with at least some details. */
const hasSpecs = (r: Row) => r.isAccessory || !!(r.compositionText || r.gsm || r.weightOz || r.widthCm);

/**
 * Reviewing a supplier price list: the displayed column, the list's terms, and one row per item with
 * its match (a saved fabric or an open draft), its price and what to do with it. Applying updates the
 * matched fabrics and drafts together; items without a fabric become drafts to review.
 */
export function PriceListReview({ importId, list, matches, onApplied }: { importId: number; list: PriceList; matches: Match[]; onApplied: (r: Result) => void | Promise<void> }) {
  const { t } = useI18n();
  const [grade, setGrade] = useState(list.defaultGradeKey ?? list.columns[0]?.key ?? "regular");
  const actionOf = (i: number): Action => (matches[i]?.kind === "fabric" ? "update_fabric" : matches[i]?.kind === "draft" ? "update_draft" : hasSpecs(list.rows[i]) ? "create_draft" : "skip");
  const [rows, setRows] = useState<{ on: boolean; action: Action; price: number | null }[]>(() => list.rows.map((r, i) => ({
    on: actionOf(i) !== "skip",
    action: actionOf(i),
    price: r.prices[grade] ?? Object.values(r.prices)[0] ?? null,
  })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const changeGrade = (g: string) => {
    setGrade(g);
    // The displayed price follows the column, unless the row has no price in it.
    setRows((all) => all.map((x, i) => ({ ...x, price: list.rows[i].prices[g] ?? x.price })));
  };
  const set = (i: number, change: Partial<(typeof rows)[number]>) => setRows((all) => all.map((x, j) => (j === i ? { ...x, ...change } : x)));
  const picked = rows.filter((r) => r.on && r.action !== "skip").length;

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<Result>(`/api/venduo/imports/${importId}/apply-prices`, {
        body: {
          activeGradeKey: grade,
          actions: rows.map((r, i) => ({ rowIndex: i, action: r.on ? r.action : "skip", targetId: r.action === "update_fabric" || r.action === "update_draft" ? matches[i]?.id ?? null : null, activePrice: r.price })),
        },
      });
      setResult(res);
      await onApplied(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err));
    }
    setBusy(false);
  }

  const label = (key: string) => list.columns.find((c) => c.key === key)?.label ?? key;

  return (
    <section className="panel section stack">
      <h2>{t("prices.title")}</h2>
      <div className="price-summary">
        <div className="field">
          <label htmlFor="price-grade" className="small">{t("prices.displayed")}</label>
          <select id="price-grade" className="select" value={grade} onChange={(e) => changeGrade(e.target.value)}>
            {list.columns.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
          {list.columns.length > 1 && <span className="muted small">{t("prices.othersKept")}</span>}
        </div>
        <div className="small">
          {list.effectiveDate && <div>{t("prices.from")}: <b className="ltr">{list.effectiveDate}</b></div>}
          {list.unitGuess && <div>{t("prices.unit")}: <b>{t(list.unitGuess === "kg" ? "unit.kg" : "unit.m")}</b></div>}
          {list.vatExcluded && <div>{t("prices.vat").replace("{pct}", String(list.vatPct ?? "?"))}</div>}
          {list.creditSurchargePct !== null && <div>{t("prices.credit").replace("{pct}", String(list.creditSurchargePct))}</div>}
        </div>
        {list.colorSurcharges.length > 0 && (
          <div className="small">
            <b>{t("prices.surcharges")}</b>
            <div className="chips">{list.colorSurcharges.map((c, i) => <span key={i} className="chip-tag">{c.label} <b>+{c.deltaEgp}</b></span>)}</div>
          </div>
        )}
        {list.notes.length > 0 && (
          <details className="small"><summary>{t("prices.notes")} ({list.notes.length})</summary><ul>{list.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></details>
        )}
      </div>

      <div className="price-table" role="table">
        {list.rows.map((r, i) => {
          const m = matches[i];
          const x = rows[i];
          // A section heading over the first row under it.
          const section = r.sectionHeading && r.sectionHeading !== list.rows[i - 1]?.sectionHeading ? r.sectionHeading : null;
          const others = Object.entries(r.prices).filter(([k]) => k !== grade);
          return (
            <div key={i} className="price-block">
              {section && <div className="price-section">{section}</div>}
              <div className={`price-row${x.on ? "" : " off"}`} role="row">
                <input type="checkbox" aria-label={t("prices.include")} checked={x.on} onChange={(e) => set(i, { on: e.target.checked })} />
                <div className="price-name">
                  <b>{r.rowNumber ? `${r.rowNumber}. ` : ""}{r.nameAr || r.nameEn}</b>
                  {r.nameAr && r.nameEn && <span className="muted small ltr"> {r.nameEn}</span>}
                  <div className="muted small">
                    {[r.compositionText,
                      r.weightOz ? `${r.weightOz} oz → ${Math.round(r.weightOz * 33.906)} ${t("prices.gsm")}` : r.gsm ? `${r.gsm} ${t("prices.gsm")}` : null,
                      r.widthCm ? `${r.widthCm} ${t("prices.cm")}` : null,
                      r.metersPerKg ? `${r.metersPerKg} ${t("prices.mPerKg")}` : null,
                      r.isAccessory ? t("prices.accessory") : null].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div className="price-value">
                  <input className="input" inputMode="decimal" aria-label={t("prices.price")} value={x.price ?? ""} onChange={(e) => set(i, { price: e.target.value.trim() === "" ? null : Number(e.target.value) })} />
                  {others.length > 0 && <div className="muted small">{others.map(([k, v]) => `${label(k)}: ${v}`).join(" · ")}</div>}
                  {m?.kind === "fabric" && m.currentPrice !== null && <div className="small">{t("prices.was")} <b>{m.currentPrice}</b></div>}
                </div>
                <div className="field">
                  <select className="select" aria-label={t("prices.action")} value={x.action} onChange={(e) => set(i, { action: e.target.value as Action, on: e.target.value !== "skip" })}>
                    {m?.kind === "fabric" && <option value="update_fabric">{t("prices.updateFabric").replace("{name}", m.name)}</option>}
                    {m?.kind === "draft" && <option value="update_draft">{t("prices.updateDraft").replace("{name}", m.name)}</option>}
                    <option value="create_draft">{t("prices.createDraft")}</option>
                    <option value="skip">{t("prices.skip")}</option>
                  </select>
                  {m && <span className={`match-tag ${m.confidence}`}>{t(m.confidence === "exact" ? "prices.exact" : "prices.fuzzy")}</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {error && <div className="error-text" role="alert">{error}</div>}
      {result && (
        <div className="pdf-notice" role="status">
          ✓ {t("prices.applied").replace("{f}", String(result.updatedFabrics.length)).replace("{d}", String(result.updatedDrafts.length)).replace("{n}", String(result.createdDrafts.length))}
          {result.errors.length > 0 && <ul className="error-text">{result.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
        </div>
      )}
      <div className="row">
        <button type="button" className="btn primary" disabled={busy || !picked} onClick={apply}>{busy ? t("common.saving") : t("prices.apply").replace("{n}", String(picked))}</button>
      </div>
    </section>
  );
}
