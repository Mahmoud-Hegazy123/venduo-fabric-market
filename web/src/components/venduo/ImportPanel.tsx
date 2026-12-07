"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { ImportResult } from "@/server/services/catalog-import";
import { useI18n } from "../I18nProvider";

/** Excel catalog upload: preview first, then save the valid rows. */
export function ImportPanel({ supplierId, embedded = false }: { supplierId: number; embedded?: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function pick(f: File | null) {
    setFile(f);
    setResult(null);
    setError(null);
  }

  async function send(commit: boolean) {
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("file", file);
    try {
      const res = await api<ImportResult>(`/api/venduo/suppliers/${supplierId}/import${commit ? "?commit=1" : ""}`, { form });
      setResult(res);
      if (commit) router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("common.error"));
    } finally {
      setBusy(false);
    }
  }

  const valid = result ? result.created + result.updated : 0;

  return (
    <div className="stack-lg">
      <div className={embedded ? "section" : "panel section"}>
        <div className="between">
          <p className="muted small">{t("import.steps")}</p>
          <a className="btn small" href="/api/venduo/import-template" download>{t("import.template")}</a>
        </div>
        <div
          className={`upload-dropzone${dragging ? " dragging" : ""}${busy ? " disabled" : ""}`}
          onDragOver={(e) => { e.preventDefault(); if (!busy) setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (busy) return;
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) pick(dropped);
          }}
          onClick={() => { if (!busy) inputRef.current?.click(); }}
          role="button"
          tabIndex={busy ? -1 : 0}
          onKeyDown={(e) => { if (!busy && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); inputRef.current?.click(); } }}
        >
          <input
            ref={inputRef}
            id="imp-file"
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            hidden
            disabled={busy}
            onChange={(e) => { pick(e.target.files?.[0] ?? null); e.target.value = ""; }}
          />
          <span className="upload-dropzone-icon" aria-hidden="true">📊</span>
          <strong className="upload-dropzone-title">{dragging ? t("pdf.drop.release") : file ? file.name : t("pdf.drop.excelTitle")}</strong>
          <span className="muted small">{t("import.choose")}</span>
          <span className="btn small">{t("pdf.drop.excelBtn")}</span>
        </div>
        <div className="row">
          <button type="button" className="btn" disabled={!file || busy} onClick={() => send(false)}>{t("import.preview")}</button>
          {result && !result.committed && valid > 0 && (
            <button type="button" className="btn primary" disabled={busy} onClick={() => send(true)}>{t("import.commit", { n: valid })}</button>
          )}
        </div>
        {error && <div className="error-text" role="alert">{error}</div>}
        {result?.committed && <div className="notice ok">{t("import.done", { created: result.created, updated: result.updated })}</div>}
      </div>

      {result && (
        <div className="stack">
          <strong>{t("import.summary", { created: result.created, updated: result.updated, failed: result.failed })}</strong>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t("import.row")}</th><th>{t("fform.ref")}</th><th>{t("common.name")}</th><th /><th /></tr></thead>
              <tbody>
                {result.rows.map((r) => (
                  <tr key={r.row}>
                    <td className="num">{r.row}</td>
                    <td className="ltr">{r.supplierRef}</td>
                    <td>{r.name}</td>
                    <td><span className={`pill ${r.action === "error" ? "wait" : r.action === "create" ? "done" : "progress"}`}>{t(`import.action.${r.action}`)}</span></td>
                    <td className="small ltr" style={{ color: "var(--error)" }}>{r.problems.join(" · ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
