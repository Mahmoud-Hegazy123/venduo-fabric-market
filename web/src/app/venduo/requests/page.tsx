import Link from "next/link";
import { formatDate, loc } from "@/lib/i18n";
import { publicTone, type RequestStatus } from "@/lib/request-status";
import { getT } from "@/server/i18n";
import { listRequests } from "@/server/services/requests";

const VIEWS = ["open", "new", "all"] as const;

export default async function OpsRequestsPage({ searchParams }: PageProps<"/venduo/requests">) {
  const { t, lang } = await getT();
  const { view: requested } = await searchParams;
  const view = VIEWS.find((v) => v === requested) ?? "open";
  const requests = await listRequests(view === "open" ? { open: true } : view === "new" ? { status: "new" } : {});
  const statusTone = (s: RequestStatus) => (s === "new" ? "wait" : s === "delivered" || s === "answered" ? "done" : s === "cancelled" ? "muted" : "progress");

  return (
    <div className="page">
      <div className="between">
        <h1>{t("ops.requests")}</h1>
        <div className="tabs">
          {VIEWS.map((v) => (
            <Link key={v} href={`/venduo/requests?view=${v}`} aria-current={view === v}>{t(`ops.filter.${v}`)}</Link>
          ))}
        </div>
      </div>
      {requests.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t("ops.col.request")}</th>
                <th>{t("requests.items")}</th>
                <th>{t("ops.col.brand")}</th>
                <th>{t("ops.col.supplier")}</th>
                <th>{t("ops.col.status")}</th>
                <th>{t("ops.col.brandSees")}</th>
                <th>{t("ops.col.updated")}</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id}>
                  <td><Link href={`/venduo/requests/${r.id}`}><strong>#{r.id}</strong> {t(`requests.type.${r.type}`)}</Link></td>
                  <td>{r.items.map((i) => loc(lang, i, "name")).join("، ")}</td>
                  <td className="meta ltr">{r.brandExternalId}</td>
                  <td>{loc(lang, r.supplier, "name")}</td>
                  <td><span className={`pill ${statusTone(r.status)}`}>{t(`status.${r.status}`)}</span></td>
                  <td><span className={`pill ${publicTone(r.publicStatus)}`}>{t(`pstatus.${r.publicStatus}`)}</span></td>
                  <td className="meta">{formatDate(lang, r.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="panel muted">{t("ops.empty")}</div>
      )}
    </div>
  );
}
