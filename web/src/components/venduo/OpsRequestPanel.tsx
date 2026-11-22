"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { publicStatus, type RequestStatus, type RequestType } from "@/lib/request-status";
import { useI18n } from "../I18nProvider";

type Req = {
  id: number;
  type: RequestType;
  status: RequestStatus;
  quotedPrice: number | null;
  quoteValidUntil: string | null;
  trackingNumber: string | null;
};

/** Venduo team controls for one request: status, price, tracking, and notes. */
export function OpsRequestPanel({ request, statuses }: { request: Req; statuses: RequestStatus[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [status, setStatus] = useState(request.status);
  const [price, setPrice] = useState(request.quotedPrice?.toString() ?? "");
  const [validUntil, setValidUntil] = useState(request.quoteValidUntil ?? "");
  const [tracking, setTracking] = useState(request.trackingNumber ?? "");
  const [note, setNote] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      setMessage({ ok: true, text: t("ops.saved") });
      router.refresh();
    } catch (err) {
      setMessage({ ok: false, text: err instanceof ApiError ? err.message : t("common.error") });
    } finally {
      setBusy(false);
    }
  };

  const showsPrice = request.type !== "sample";
  const showsTracking = request.type !== "quote";

  return (
    <div className="stack-lg">
      <form
        className="panel section"
        onSubmit={(e) => {
          e.preventDefault();
          run(() =>
            api(`/api/venduo/requests/${request.id}`, {
              method: "PATCH",
              body: {
                status,
                ...(showsPrice ? { quotedPrice: price ? Number(price) : null, quoteValidUntil: validUntil || null } : {}),
                ...(showsTracking ? { trackingNumber: tracking || null } : {}),
              },
            }),
          );
        }}
      >
        <h2>{t("ops.manage")}</h2>
        <div className="field">
          <label htmlFor="ops-status">{t("ops.status")}</label>
          <select id="ops-status" className="select" value={status} onChange={(e) => setStatus(e.target.value as RequestStatus)}>
            {statuses.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
          </select>
          <span className="meta">{t("ops.col.brandSees")}: {t(`pstatus.${publicStatus(request.type, status)}`)}</span>
        </div>
        {showsPrice && (
          <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <div className="field">
              <label htmlFor="ops-price">{t("ops.quotedPrice")}</label>
              <input id="ops-price" className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))} />
            </div>
            <div className="field">
              <label htmlFor="ops-valid">{t("ops.validUntil")}</label>
              <input id="ops-valid" type="date" className="input" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </div>
          </div>
        )}
        {showsTracking && (
          <div className="field">
            <label htmlFor="ops-track">{t("ops.tracking")}</label>
            <input id="ops-track" className="input" value={tracking} onChange={(e) => setTracking(e.target.value)} />
          </div>
        )}
        <button className="btn primary" disabled={busy}>{busy ? t("common.saving") : t("ops.saveChanges")}</button>
        {message && <div className={message.ok ? "notice ok" : "error-text"} role="status">{message.text}</div>}
      </form>

      <form
        className="panel section"
        onSubmit={(e) => {
          e.preventDefault();
          if (!note.trim()) return;
          run(async () => {
            await api(`/api/venduo/requests/${request.id}/messages`, { body: { body: note, visibleToBrand: visible } });
            setNote("");
          });
        }}
      >
        <h2>{t("ops.note")}</h2>
        <textarea className="textarea" rows={3} value={note} onChange={(e) => setNote(e.target.value)} aria-label={t("ops.note")} />
        <label className="check">
          <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
          {t("ops.visibleToBrand")}
        </label>
        <button className="btn" disabled={busy || !note.trim()}>{t("ops.addNote")}</button>
      </form>
    </div>
  );
}
