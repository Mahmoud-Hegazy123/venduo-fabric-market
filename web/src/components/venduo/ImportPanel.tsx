"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { ImportResult } from "@/server/services/catalog-import";
import { useI18n } from "../I18nProvider";

/** Excel catalog upload: preview first, then save the valid rows. */
export function ImportPanel({ supplierId }: { supplierId: number }) {
  const { t } = useI18n();
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      <div className="panel section">
        <p className="muted">{t("import.steps")}</p>
        <div><a className="btn" href="/api/venduo/import-template" download>{t("import.template")}</a></div>
        <div className="field">
          <label htmlFor="imp-file">{t("import.choose")}</label>
          <input id="imp-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); }} />
        </div>
        <div className="row">
          <button className="btn" disabled={!file || busy} onClick={() => send(false)}>{t("import.preview")}</button>
          {result && !result.committed && valid > 0 && (
            <button className="btn primary" disabled={busy} onClick={() => send(true)}>{t("import.commit", { n: valid })}</button>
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
