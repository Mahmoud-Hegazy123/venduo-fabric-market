import type { RequestEventDetails } from "@/db/schema";
import { formatDate, formatNumber, loc, translate, type Lang } from "@/lib/i18n";
import { publicFlow, publicTone, type PublicStatus, type RequestType } from "@/lib/request-status";

/** Progress bar of the steps the brand sees. */
export function PublicSteps({ type, status }: { type: RequestType; status: PublicStatus }) {
  const flow = publicFlow(type);
  const at = flow.indexOf(status);
  return (
    <div className="steps" aria-hidden>
      {flow.map((s, i) => (
        <span key={s} className={status === "cancelled" ? "" : i < at || status === "delivered" || (i === at && publicTone(status) === "done") ? "done" : i === at ? "on" : ""} />
      ))}
    </div>
  );
}

type Item = {
  fabricId: number; nameEn: string; nameAr: string; image: string | null; color: { nameEn: string; nameAr: string; swatch: string } | null; colorCode?: string | null;
  /** A trim line: its own quantity and unit, and the fabric whose colour it takes. */
  quantity?: number | null; unit?: string; trimOf?: number | null;
};

export function RequestItems({ items, lang, linkBase }: { items: Item[]; lang: Lang; linkBase?: string }) {
  return (
    <div className="items">
      {items.map((i) => (
        <div key={i.fabricId} className="item">
          {i.image && <img src={i.image} alt="" />}
          <div>
            {linkBase ? <a href={`${linkBase}${i.fabricId}`}>{loc(lang, i, "name")}</a> : <strong>{loc(lang, i, "name")}</strong>}
            {i.color && (
              <div className="row meta">
                <span className="swatch" style={{ background: i.color.swatch }} />
                {loc(lang, i.color, "name")}
                {i.colorCode && <span className="ltr"> · {i.colorCode}</span>}
              </div>
            )}
            {i.trimOf && (
              <div className="row meta">
                {translate(lang, "requests.trimLine")
                  .replace("{name}", loc(lang, items.find((b) => b.fabricId === i.trimOf) ?? { nameEn: "", nameAr: "" }, "name"))
                  .replace("{qty}", i.quantity ? `${formatNumber(lang, i.quantity)} ${translate(lang, i.unit === "kg" ? "unit.kg" : "unit.m")}` : "")}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Price or tracking changes on a request, in the reader's language. */
export function UpdateDetails({ details, lang, unit }: { details: RequestEventDetails | null; lang: Lang; unit: string }) {
  if (!details) return null;
  const lines: string[] = [];
  if (details.quotedPrice != null) lines.push(`${translate(lang, "requests.price")}: ${translate(lang, "requests.priceValue", { price: formatNumber(lang, details.quotedPrice), unit })}`);
  if (details.quoteValidUntil) lines.push(translate(lang, "requests.validUntil", { date: formatDate(lang, details.quoteValidUntil) }));
  if (details.trackingNumber) lines.push(`${translate(lang, "requests.tracking")}: ${details.trackingNumber}`);
  return <>{lines.map((l) => <span key={l}>{l}</span>)}</>;
}
