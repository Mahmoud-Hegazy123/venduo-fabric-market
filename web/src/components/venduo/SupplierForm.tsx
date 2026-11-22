"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { SupplierInput } from "@/lib/catalog-input";
import { useI18n } from "../I18nProvider";

const EMPTY: SupplierInput = {
  slug: "", nameEn: "", nameAr: "", type: "mill", areaEn: "", areaAr: "", specialtyEn: "", specialtyAr: "",
  foundedYear: null, replyHours: null, logo: null, managedBy: "venduo", isActive: true,
};

/** Create a supplier (no `supplierId`) or edit its profile. */
export function SupplierForm({ supplierId, initial }: { supplierId?: number; initial?: SupplierInput }) {
  const { t } = useI18n();
  const router = useRouter();
  const [v, setV] = useState<SupplierInput>(initial ?? EMPTY);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const set = <K extends keyof SupplierInput>(k: K, value: SupplierInput[K]) => setV((s) => ({ ...s, [k]: value }));
  const text = (k: "slug" | "nameEn" | "nameAr" | "areaEn" | "areaAr" | "specialtyEn" | "specialtyAr", label: string, required = false, dir?: "ltr" | "rtl") => (
    <div className="field">
      <label htmlFor={`s-${k}`}>{label}</label>
      <input id={`s-${k}`} className="input" dir={dir} required={required} value={v[k]} onChange={(e) => set(k, e.target.value)} />
    </div>
  );
  const intOrNull = (s: string) => (s === "" ? null : Math.round(Number(s)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      if (supplierId) {
        await api(`/api/venduo/suppliers/${supplierId}`, { method: "PATCH", body: v });
        setMessage({ ok: true, text: t("ops.saved") });
        router.refresh();
      } else {
        const { supplier } = await api<{ supplier: { id: number } }>("/api/venduo/suppliers", { body: v });
        router.push(`/venduo/suppliers/${supplier.id}`);
      }
    } catch (err) {
      setMessage({ ok: false, text: err instanceof ApiError ? err.message : t("common.error") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <div className="form-grid">
        {text("nameEn", t("sform.nameEn"), true, "ltr")}
        {text("nameAr", t("sform.nameAr"), true, "rtl")}
        {text("slug", t("sform.slug"), true, "ltr")}
        <div className="field">
          <label htmlFor="s-type">{t("sform.type")}</label>
          <select id="s-type" className="select" value={v.type} onChange={(e) => set("type", e.target.value as SupplierInput["type"])}>
            <option value="mill">{t("supplierType.mill")}</option>
            <option value="trader">{t("supplierType.trader")}</option>
          </select>
        </div>
        {text("areaEn", t("sform.areaEn"), false, "ltr")}
        {text("areaAr", t("sform.areaAr"), false, "rtl")}
        {text("specialtyEn", t("sform.specialtyEn"), false, "ltr")}
        {text("specialtyAr", t("sform.specialtyAr"), false, "rtl")}
        <div className="field">
          <label htmlFor="s-founded">{t("sform.founded")}</label>
          <input id="s-founded" className="input" inputMode="numeric" value={v.foundedYear ?? ""} onChange={(e) => set("foundedYear", intOrNull(e.target.value))} />
        </div>
        <div className="field">
          <label htmlFor="s-reply">{t("sform.reply")}</label>
          <input id="s-reply" className="input" inputMode="numeric" value={v.replyHours ?? ""} onChange={(e) => set("replyHours", intOrNull(e.target.value))} />
        </div>
        <div className="field">
          <label htmlFor="s-logo">{t("sform.logo")}</label>
          <input id="s-logo" className="input" dir="ltr" value={v.logo ?? ""} onChange={(e) => set("logo", e.target.value || null)} />
        </div>
        <div className="field">
          <label htmlFor="s-managed">{t("sform.managedBy")}</label>
          <select id="s-managed" className="select" value={v.managedBy} onChange={(e) => set("managedBy", e.target.value as SupplierInput["managedBy"])}>
            <option value="venduo">{t("suppliers.managedBy.venduo")}</option>
            <option value="supplier">{t("suppliers.managedBy.supplier")}</option>
          </select>
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={v.isActive} onChange={(e) => set("isActive", e.target.checked)} />
        {t("sform.active")}
      </label>
      <div className="row">
        <button className="btn primary" disabled={busy}>{busy ? t("common.saving") : t("common.save")}</button>
        {message && <span className={message.ok ? "notice ok" : "error-text"} role="status">{message.text}</span>}
      </div>
    </form>
  );
}
