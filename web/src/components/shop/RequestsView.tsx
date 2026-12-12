"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { fmt, pick } from "@/lib/brand/engine";
import { publicFlow, type PublicStatus } from "@/lib/request-status";
import type { BrandRequestCard } from "@/server/services/requests";
import { useBodyView, useShop } from "./ShopProvider";

const RTYPE = { sample: "Sample", quote: "Price request", buy: "Ask to buy", reorder: "Reorder" } as const;
const STEP_LABEL: Record<PublicStatus, string> = {
  received: "Sent", accepted: "Accepted", price_ready: "Answered", confirmed: "Supplier replied", shipped: "On the way", delivered: "Received", cancelled: "Cancelled",
};
const TABS = [["all", "All"], ["sample", "Samples"], ["quote", "Price requests"], ["buy", "Ask to buy"]] as const;

export function RequestsView({ requests }: { requests: BrandRequestCard[] }) {
  const { t, lang, idx, openReq, toast } = useShop();
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("all");
  useBodyView("requests");
  const inTab = (r: BrandRequestCard, k: string) => k === "all" || r.type === k || (k === "buy" && r.type === "reorder");
  const list = requests.filter((r) => inTab(r, tab));
  const date = (d: Date | string) => new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "short" }).format(new Date(d));

  const markReceived = async (id: number) => {
    await api(`/api/brand/requests/${id}/received`, { method: "POST" });
    toast(t("Marked as received"));
    router.refresh();
  };

  const card = (r: BrandRequestCard) => {
    const flow = publicFlow(r.type);
    const step = flow.indexOf(r.publicStatus);
    const last = flow.length - 1;
    const sup = pick(lang, r.supplier);
    const u = r.items[0]?.unit ?? "m";
    const [tone, stateLabel] =
      r.publicStatus === "cancelled" ? ["", "Cancelled"]
      : r.publicStatus === "price_ready" ? ["wait", "Price received, your move"]
      : r.publicStatus === "shipped" ? ["prog", "On the way"]
      : step === last ? ["done", "Received"]
      : step === 0 ? ["prog", "Waiting for supplier"]
      : ["prog", "In progress"];
    const detail = r.type === "sample"
      ? `${r.items.length} ${t(r.items.length === 1 ? "fabric" : "fabrics")}${r.sampleSize ? ` · ${t(r.sampleSize)}` : ""}`
      : `${fmt(r.quantity ?? 0)} ${t(u)}${r.items[0]?.color ? ` · ${pick(lang, r.items[0].color)}` : ""}${r.neededBy ? ` · ${t("needed by")} ${date(r.neededBy)}` : ""}`;

    // What the brand sees from the supplier side.
    let msg: React.ReactNode = null;
    const n = r.latestNote;
    if (n?.kind === "message" && n.body) msg = <><b>{sup}:</b> <span data-i18n-skip>{n.body}</span></>;
    else if (n?.kind === "update" && n.details) {
      const d = n.details;
      const parts: string[] = [];
      if (d.quotedPrice != null) parts.push(`${t("EGP")} ${fmt(d.quotedPrice)} ${t(`per ${u}`)}${r.quantity ? ` ${t(`for ${fmt(r.quantity)} ${u}`)}` : ""}.`);
      if (d.quoteValidUntil) parts.push(`${t("Valid until")} ${date(d.quoteValidUntil)}.`);
      if (d.trackingNumber) parts.push(`${t("Tracking")}: ${d.trackingNumber}`);
      if (parts.length) msg = <><b>{sup}:</b> {parts.join(" ")}</>;
    }
    if (!msg && step === 0 && r.publicStatus !== "cancelled") {
      const s = idx.c.suppliers.find((x) => x.slug === r.supplier.slug);
      msg = <>{t("Waiting for")} {sup}. {t("They usually reply in")} ~{s?.reply ?? 24} {t("h")}.</>;
    }

    const acts: React.ReactNode[] = [];
    if (r.type === "sample" && r.publicStatus === "shipped") acts.push(<button key="rcv" className="btn ghost" onClick={() => markReceived(r.id)}>{t("Mark as received")}</button>);
    if (r.type === "quote" && r.publicStatus === "price_ready") acts.push(<button key="buy" className="btn" onClick={() => openReq({ type: "buy", ids: [r.items[0].fabricId], qty: r.quantity ?? undefined, sourceRequestId: r.id, colorId: r.items[0].color?.id, variantId: r.items[0].variantId })}>{t("Ask to buy")}</button>);
    if (r.type === "sample" && r.publicStatus === "delivered") acts.push(<button key="buy1" className="btn ghost" onClick={() => openReq({ type: "buy", ids: [r.items[0].fabricId] })}>{t("Ask to buy one of these")}</button>);

    return (
      <article key={r.id} className="req">
        <div className="rtop">
          <span className="rtype">{t(RTYPE[r.type])}</span>
          <button className="link sup2" onClick={() => router.push(`/brand/fabrics?supplier=${r.supplier.slug}`)}>{sup}</button>
          <span className={`state ${tone}`}>{t(stateLabel)}</span>
          <span className="date">{t("Sent")} {date(r.createdAt)}</span>
        </div>
        <div className="ritems">
          {r.items.map((it) => {
            const f = idx.fabric(it.fabricId);
            return (
              <span key={it.fabricId} className="ritem" role="link" tabIndex={0} style={{ cursor: "pointer" }} onClick={() => router.push(`/brand/fabrics/${it.fabricId}`)}>
                <span className={`sw ${f?.sw ?? ""}`} />{pick(lang, it)}{it.color ? ` · ${pick(lang, it.color)}${it.colorCode ? ` ${it.colorCode}` : ""}` : ""}
                {it.trimOf ? ` · ${fmt(it.quantity ?? 0)} ${t(it.unit)} · ${t("Same colour as the fabric")}` : ""}
              </span>
            );
          })}
        </div>
        <div className="specs" style={{ fontSize: 13, color: "var(--muted)" }}>
          {detail}{r.note && <> · {t("Note:")} “<span data-i18n-skip>{r.note}</span>”</>}
        </div>
        <ol className="steps">
          {flow.map((s, i) => (
            <li key={s} className={r.publicStatus === "cancelled" ? "" : i < step || (i === step && step === last) ? "done" : i === step ? "now" : ""}>
              {t(r.type === "sample" && s === "received" ? "Requested" : s === "shipped" && r.type === "sample" ? "Sent" : STEP_LABEL[s])}
            </li>
          ))}
        </ol>
        {msg && <div className="rmsg">{msg}</div>}
        {acts.length > 0 && <div className="ract">{acts}</div>}
      </article>
    );
  };

  return (
    <div id="view-requests">
      <div className="libhead">
        <div>
          <h1>{t("My requests")}</h1>
          <p className="sub">{t("Samples, price requests and buy requests in one place, instead of WhatsApp threads.")}</p>
        </div>
        <div className="libtabs">
          {TABS.map(([k, l]) => (
            <button key={k} className="tab" aria-pressed={tab === k} onClick={() => setTab(k)}>
              {t(l)}<small>{requests.filter((r) => inTab(r, k)).length}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="reqlist">
        {list.length ? list.map(card) : <div className="empty">{t("No requests here yet. Request a sample or a price from any fabric page.")}</div>}
      </div>
    </div>
  );
}
