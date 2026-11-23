"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { formatDate } from "@/lib/i18n";
import { useI18n } from "../I18nProvider";

type Key = { id: number; name: string; mode: "test" | "live"; prefix: string; lastUsedAt: Date | null; revokedAt: Date | null; createdAt: Date };

export function ApiKeysPanel({ keys }: { keys: Key[] }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"test" | "live">("test");
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const { key } = await api<{ key: { key: string } }>("/api/venduo/api-keys", { body: { name, mode } });
      setCreated(key.key);
      setCopied(false);
      setName("");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("common.error"));
    }
  }

  return (
    <div className="stack-lg">
      <form className="panel section" onSubmit={create}>
        <h2>{t("keys.new")}</h2>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="k-name">{t("keys.name")}</label>
            <input id="k-name" className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder={t("keys.namePlaceholder")} />
          </div>
          <div className="field">
            <label htmlFor="k-mode">{t("keys.mode")}</label>
            <select id="k-mode" className="select" value={mode} onChange={(e) => setMode(e.target.value as "test" | "live")}>
              <option value="test">{t("keys.test")}</option>
              <option value="live">{t("keys.live")}</option>
            </select>
          </div>
        </div>
        <div><button className="btn primary">{t("keys.create")}</button></div>
        {error && <div className="error-text">{error}</div>}
        {created && (
          <div className="notice warn stack" style={{ gap: 8 }}>
            <strong>{t("keys.copyNow")}</strong>
            <code style={{ direction: "ltr", wordBreak: "break-all", background: "var(--surface)", padding: 8, borderRadius: 6 }}>{created}</code>
            <div>
              <button type="button" className="btn small" onClick={async () => { await navigator.clipboard.writeText(created); setCopied(true); }}>
                {copied ? t("keys.copied") : t("keys.copy")}
              </button>
            </div>
          </div>
        )}
      </form>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>{t("keys.name")}</th><th>{t("keys.mode")}</th><th>{t("keys.key")}</th><th>{t("keys.lastUsed")}</th><th>{t("keys.created")}</th><th /></tr>
          </thead>
          <tbody>
            {keys.length === 0 && <tr><td colSpan={6} className="muted">{t("keys.none")}</td></tr>}
            {keys.map((k) => (
              <tr key={k.id} className={k.revokedAt ? "dim" : ""}>
                <td>{k.name}</td>
                <td><span className={`pill ${k.mode === "live" ? "done" : "progress"}`}>{t(k.mode === "live" ? "keys.live" : "keys.test")}</span></td>
                <td className="ltr"><code>{k.prefix}…</code></td>
                <td className="meta">{k.lastUsedAt ? formatDate(lang, k.lastUsedAt) : "—"}</td>
                <td className="meta">{formatDate(lang, k.createdAt)}</td>
                <td>
                  {k.revokedAt ? <span className="pill">{t("keys.revoked")}</span> : (
                    <button className="btn small" onClick={async () => { if (confirm(t("keys.revokeConfirm"))) { await api(`/api/venduo/api-keys/${k.id}`, { method: "DELETE" }); router.refresh(); } }}>
                      {t("keys.revoke")}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
