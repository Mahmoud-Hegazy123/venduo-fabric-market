"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "../I18nProvider";

const SAMPLE_KINDS = ["swatch", "hanger", "metre", "yardage"] as const;
type SampleKind = (typeof SAMPLE_KINDS)[number];

/**
 * Sales terms a supplier states for its whole range (minimum order, roll size, samples), set on all its
 * fabrics at once. Only the ticked parts change; prices and colours stay as they are.
 */
export function SupplierTerms({ supplierId, count, unitLabel }: { supplierId: number; count: number; unitLabel: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [moqOn, setMoqOn] = useState(false);
  const [moq, setMoq] = useState("");
  const [rollOn, setRollOn] = useState(false);
  const [roll, setRoll] = useState("");
  const [samplesOn, setSamplesOn] = useState(false);
  const [samples, setSamples] = useState<SampleKind[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function apply() {
    const body: { moq?: number; rollSize?: number | null; samples?: SampleKind[] } = {};
    if (moqOn) {
      if (moq.trim() === "" || !(Number(moq) >= 0)) { setMessage({ ok: false, text: t("terms.moqMissing") }); return; }
      body.moq = Number(moq);
    }
    if (rollOn) body.rollSize = roll.trim() === "" ? null : Number(roll);
    if (samplesOn) body.samples = samples;
    if (!Object.keys(body).length) { setMessage({ ok: false, text: t("terms.nothing") }); return; }
    if (!window.confirm(t("terms.confirm", { n: String(count) }))) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api<{ fabrics: number }>(`/api/venduo/suppliers/${supplierId}/terms`, { body });
      setMessage({ ok: true, text: t("terms.done", { n: String(res.fabrics) }) });
      router.refresh();
    } catch (err) {
      setMessage({ ok: false, text: err instanceof ApiError ? err.message : t("common.error") });
    }
    setBusy(false);
  }

  return (
    <section className="section stack">
      <h2>{t("terms.title")}</h2>
      <p className="muted small">{t("terms.hint")}</p>
      <div className="form-grid">
        <div className="field">
          <label className="check"><input type="checkbox" checked={moqOn} onChange={(e) => setMoqOn(e.target.checked)} />{t("terms.moq")} ({unitLabel})</label>
          <input className="input" inputMode="decimal" disabled={!moqOn} value={moq} placeholder="25" onChange={(e) => setMoq(e.target.value)} />
        </div>
        <div className="field">
          <label className="check"><input type="checkbox" checked={rollOn} onChange={(e) => setRollOn(e.target.checked)} />{t("terms.roll")} ({unitLabel})</label>
          <input className="input" inputMode="decimal" disabled={!rollOn} value={roll} placeholder="25" onChange={(e) => setRoll(e.target.value)} />
        </div>
      </div>
      <div className="field">
        <label className="check"><input type="checkbox" checked={samplesOn} onChange={(e) => setSamplesOn(e.target.checked)} />{t("terms.samples")}</label>
        <div className="row">
          {SAMPLE_KINDS.map((k) => (
            <label key={k} className="check">
              <input type="checkbox" disabled={!samplesOn} checked={samples.includes(k)} onChange={() => setSamples(samples.includes(k) ? samples.filter((x) => x !== k) : [...samples, k])} />
              {t(`fform.sample.${k}`)}
            </label>
          ))}
        </div>
        {samplesOn && !samples.length && <span className="muted small">{t("terms.noSamples")}</span>}
      </div>
      <div className="row">
        <button type="button" className="btn primary" disabled={busy || !count} onClick={apply}>{busy ? t("common.saving") : t("terms.apply", { n: String(count) })}</button>
        {message && <span className={message.ok ? "notice ok" : "error-text"} role="status">{message.text}</span>}
      </div>
    </section>
  );
}
