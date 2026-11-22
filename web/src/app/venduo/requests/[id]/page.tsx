import Link from "next/link";
import { notFound } from "next/navigation";
import { RequestItems, UpdateDetails } from "@/components/RequestBits";
import { OpsRequestPanel } from "@/components/venduo/OpsRequestPanel";
import { formatDate, formatNumber, loc } from "@/lib/i18n";
import { allowedStatuses, publicStatus, publicTone } from "@/lib/request-status";
import { NotFoundError } from "@/server/errors";
import { getT } from "@/server/i18n";
import { getRequest } from "@/server/services/requests";

export default async function OpsRequestPage({ params }: PageProps<"/venduo/requests/[id]">) {
  const { t, lang } = await getT();
  const id = Number((await params).id);
  const req = await getRequest(id).catch((e) => {
    if (e instanceof NotFoundError || !Number.isInteger(id)) notFound();
    throw e;
  });
  const unit = t(req.items[0]?.unit === "kg" ? "unit.kg" : "unit.m");

  const facts: [string, React.ReactNode][] = [
    [t("ops.col.brand"), <span key="b" className="ltr">{req.brandExternalId}</span>],
    [t("ops.col.supplier"), <Link key="s" href={`/venduo/suppliers/${req.supplier.id}`}>{loc(lang, req.supplier, "name")}</Link>],
    ["", t("ops.supplierManaged", { who: t(`suppliers.managedBy.${req.supplier.managedBy}`) })],
  ];
  if (req.quantity) facts.push([t("requests.qty"), `${formatNumber(lang, req.quantity)} ${unit}`]);
  if (req.sampleSize) facts.push([t("requests.sampleSize"), req.sampleSize]);
  if (req.neededBy) facts.push([t("requests.neededBy"), formatDate(lang, req.neededBy)]);
  if (req.deliveryAddress) facts.push([t("requests.address"), req.deliveryAddress]);
  if (req.note) facts.push([t("requests.note"), req.note]);
  if (req.sourceRequestId) facts.push(["↩", <Link key="src" href={`/venduo/requests/${req.sourceRequestId}`}>#{req.sourceRequestId}</Link>]);

  return (
    <div className="page">
      <nav className="crumbs"><Link href="/venduo/requests">{t("ops.requests")}</Link>›<span>#{req.id}</span></nav>
      <div className="between">
        <div className="stack" style={{ gap: 4 }}>
          <h1>{t(`requests.type.${req.type}`)} · #{req.id}</h1>
          <span className="meta">{formatDate(lang, req.createdAt)}</span>
        </div>
        <div className="row">
          <span className="pill progress">{t(`status.${req.status}`)}</span>
          <span className="meta">{t("ops.col.brandSees")}:</span>
          <span className={`pill ${publicTone(req.publicStatus)}`}>{t(`pstatus.${req.publicStatus}`)}</span>
        </div>
      </div>

      <div className="two-col">
        <div className="stack-lg">
          <section className="panel section">
            <h2>{t("requests.items")}</h2>
            <RequestItems items={req.items.map((i) => ({ ...i, nameEn: `${i.nameEn} · ${i.supplierRef}`, nameAr: `${i.nameAr} · ${i.supplierRef}` }))} lang={lang} />
            <dl style={{ margin: 0 }}>
              {facts.map(([k, v], i) => <div key={i} className="spec"><dt>{k}</dt><dd>{v}</dd></div>)}
            </dl>
          </section>

          <section className="panel section">
            <h2>{t("ops.history")}</h2>
            <div className="timeline">
              {req.events.map((e) => (
                <div key={e.id} className={`event${e.visibleToBrand ? "" : " internal"}${e.authorRole === "brand" ? " mine" : ""}`}>
                  <div className="event-head">
                    <strong>{e.authorRole === "brand" ? t("ops.col.brand") : t("requests.venduo")}</strong>
                    <span>{formatDate(lang, e.createdAt)}</span>
                    <span className="pill">{e.visibleToBrand ? t("ops.visible") : t("ops.internal")}</span>
                  </div>
                  {e.kind === "created" && <span>{t("event.created")}</span>}
                  {e.kind === "status" && e.status && (
                    <span>
                      {t("event.status", { status: t(`status.${e.status}`) })}
                      {e.visibleToBrand && <span className="meta"> → {t(`pstatus.${publicStatus(req.type, e.status)}`)}</span>}
                    </span>
                  )}
                  {e.kind === "update" && <UpdateDetails details={e.details} lang={lang} unit={unit} />}
                  {e.body && <span>{e.body}</span>}
                </div>
              ))}
            </div>
          </section>
        </div>

        <OpsRequestPanel
          request={{
            id: req.id,
            type: req.type,
            status: req.status,
            quotedPrice: req.quotedPrice,
            quoteValidUntil: req.quoteValidUntil,
            trackingNumber: req.trackingNumber,
          }}
          statuses={allowedStatuses(req.type)}
        />
      </div>
    </div>
  );
}
