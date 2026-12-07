"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { slugify, type SupplierInput } from "@/lib/catalog-input";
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
  const set = <K extends keyof SupplierInput>(k: K, value: SupplierInput[K]) => setV((s) => ({
    ...s,
    [k]: value,
    // A new supplier's link follows its English name until the link is typed by hand.
    ...(k === "nameEn" && !supplierId && s.slug === slugify(s.nameEn) ? { slug: slugify(String(value)) } : {}),
  }));
  const text = (k: "slug" | "nameEn" | "nameAr" | "areaEn" | "areaAr" | "specialtyEn" | "specialtyAr", label: string, required = false, dir?: "ltr" | "rtl") => (
    <div className="field">
      <label htmlFor={`s-${k}`}>{label}</label>
      <input id={`s-${k}`} className="input" dir={dir} required={required} value={v[k]} onChange={(e) => set(k, e.target.value)} />
    </div>
  );
  const intOrNull = (s: string) => {
    const n = Number(s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).trim());
    return s.trim() === "" || !Number.isFinite(n) ? null : Math.round(n);
  };
  const labels: Record<string, string> = {
    slug: t("sform.slug"), nameEn: t("sform.nameEn"), nameAr: t("sform.nameAr"), type: t("sform.type"), foundedYear: t("sform.founded"),
    replyHours: t("sform.reply"), logo: t("sform.logo"),
  };
  /** The server's message, naming the fields it refused. */
  const errorText = (err: unknown) => {
    if (!(err instanceof ApiError)) return t("common.error");
    const fields = (err.details as { fieldErrors?: Record<string, string[]> } | undefined)?.fieldErrors ?? {};
    const parts = Object.entries(fields).map(([k, msgs]) => `${labels[k] ?? k}: ${msgs[0]}`);
    return parts.length ? parts.join(" · ") : err.message;
  };
  const [logoBusy, setLogoBusy] = useState(false);
  /** A logo picked from the computer: made square-ish and small (512 px), stored, and its address kept. */
  async function uploadLogo(file: File) {
    setLogoBusy(true);
    setMessage(null);
    try {
      const img = new Image();
      img.src = URL.createObjectURL(file);
      await img.decode();
      const scale = Math.min(1, 512 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(img.src);
      // PNG keeps a transparent background, which logos often have.
      const url = canvas.toDataURL("image/png");
      const res = await api<{ url: string }>("/api/venduo/uploads/logo", { body: { data: url.slice(url.indexOf(",") + 1), mime: "image/png" } });
      set("logo", res.url);
    } catch (err) {
      setMessage({ ok: false, text: err instanceof ApiError ? err.message : t("common.error") });
    }
    setLogoBusy(false);
  }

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
      setMessage({ ok: false, text: errorText(err) });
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
          {v.logo && (
            <div className="row">
              <img src={v.logo} alt="" width={64} height={64} style={{ objectFit: "contain", border: "1px solid var(--line, #ddd)", borderRadius: 8, background: "#fff" }} />
              <button type="button" className="btn ghost small" onClick={() => set("logo", null)}>{t("photos.remove")}</button>
            </div>
          )}
          <input id="s-logo" type="file" accept="image/jpeg,image/png,image/webp" disabled={logoBusy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) uploadLogo(f); }} />
          {logoBusy && <span className="muted small">{t("common.saving")}</span>}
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
