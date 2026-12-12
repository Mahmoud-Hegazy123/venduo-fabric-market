"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { AVL, fmt, pick, tierFor } from "@/lib/brand/engine";
import type { RequestType } from "@/lib/request-status";
import { useShop } from "./ShopProvider";

const SIZES = ["A4 swatch", "1 metre", "Hanger card"];

/** Sample, price, purchase or reorder request, as in the prototype. Sends one request per supplier. */
export function RequestModal({
  ctx,
  onClose,
}: {
  ctx: { type: RequestType; ids: number[]; multi?: boolean; sourceRequestId?: number; qty?: number; colorId?: number | null; variantId?: number | null };
  onClose: () => void;
}) {
  const { t, lang, idx, qty: sharedQty, bought, toast } = useShop();
  const router = useRouter();
  const sheetRef = useRef<HTMLDivElement>(null);
  const { type, ids, multi } = ctx;
  const fabrics = ids.map((id) => idx.fabric(id)!).filter(Boolean);
  const f = fabrics[0];
  const colorId = (key: string) => idx.color(key)?.id ?? null;
  const last = type === "reorder" ? bought[f.id] : undefined;

  const list = fabrics.filter((x) => x.sample);
  const off = fabrics.filter((x) => !x.sample);
  const [picked, setPicked] = useState<Record<number, boolean>>(Object.fromEntries(list.map((x) => [x.id, !multi || list.length <= 3])));
  // The supplier colour (variant) asked for, per fabric: the one picked on the fabric page, else one in
  // the colour asked before, else the first.
  const startVariant = (x: (typeof fabrics)[number]) => {
    const wantColour = ctx.colorId ?? last?.colorId ?? null;
    return (ctx.variantId && x.variants.some((v) => v.id === ctx.variantId) ? ctx.variantId : null)
      ?? x.variants.find((v) => wantColour !== null && colorId(v.key) === wantColour)?.id
      ?? x.variants[0]?.id ?? null;
  };
  const [colours, setColours] = useState<Record<number, number | null>>(Object.fromEntries(fabrics.map((x) => [x.id, startVariant(x)])));
  const itemOf = (x: (typeof fabrics)[number]) => {
    const v = x.variants.find((y) => y.id === colours[x.id]);
    return { fabricId: x.id, colorId: v ? colorId(v.key) : null, variantId: v?.id ?? null };
  };
  // Trims sold with the fabric in its colour (rib, derby, collars and cuffs): ticked ones go in the same
  // request, in the colour picked for the fabric, each with its own quantity.
  const trims = type === "sample" ? [] : f.trims.map((id) => idx.fabric(id)).filter((x): x is NonNullable<typeof x> => !!x);
  const [trimQty, setTrimQty] = useState<Record<number, string>>({});
  const [trimOn, setTrimOn] = useState<Record<number, boolean>>({});
  const [size, setSize] = useState(SIZES[0]);
  const [addr, setAddr] = useState(t("Nour Studio, Nasr City, Cairo"));
  const [qty, setQty] = useState(String(ctx.qty ?? (sharedQty || last?.quantity || "")));
  const [need, setNeed] = useState(() => new Date(Date.now() + 8 * 86_400_000).toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    sheetRef.current?.querySelector<HTMLElement>("input,select")?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const title = { sample: multi ? "Get samples" : "Get a sample", quote: "Ask for price", buy: "Ask to buy", reorder: "Order the same again" }[type];
  const u = f.unit;
  const sup = idx.supplier(f.sup);
  const q = +qty;

  const estimate = () => {
    if (!(q > 0)) return <>{t("Enter a quantity to see the price tier.")}</>;
    const pr = f.p[tierFor(f, q)]?.price;
    return (
      <>
        {f.moq > 0 && q < f.moq && <b style={{ color: "var(--warning-ink)" }}>{t(`Below the minimum order of ${f.moq} ${u}.`)} </b>}
        {pr != null && type !== "quote" ? (
          <>
            {t(`Listed price for ${fmt(q)} ${u}:`)} <b>{t("EGP")} {fmt(pr)}/{t(u)}</b>{lang === "ar" ? "،" : ","} {t("about")} <b>{t("EGP")} {fmt(pr * q)}</b>.{" "}
            {t("The supplier confirms the final price and available quantity.")}
          </>
        ) : (
          t(`The supplier will reply with a price for ${fmt(q)} ${u}, usually within ~${sup.reply ?? 24} h.`)
        )}
      </>
    );
  };

  async function send() {
    let body: Record<string, unknown>;
    if (type === "sample") {
      const items = list.filter((x) => picked[x.id]).map(itemOf);
      if (!items.length) { toast(t("Pick at least one fabric")); return; }
      body = { type, items, sampleSize: size, deliveryAddress: addr, note };
    } else {
      if (!(q > 0)) { toast(t("Enter a quantity")); return; }
      const main = itemOf(f);
      const extra = trims.filter((x) => trimOn[x.id]).map((x) => ({ fabricId: x.id, variantId: main.variantId, colorId: main.colorId, quantity: +trimQty[x.id] > 0 ? +trimQty[x.id] : null, trimOf: f.id }));
      if (extra.some((x) => x.quantity === null)) { toast(t("Enter a quantity")); return; }
      body = { type, items: [main, ...extra], quantity: q, neededBy: type === "quote" ? null : need || null, note, sourceRequestId: ctx.sourceRequestId ?? null };
    }
    setBusy(true);
    try {
      const { requestIds } = await api<{ requestIds: number[] }>("/api/brand/requests", { body });
      onClose();
      toast(requestIds.length > 1 ? t(`${requestIds.length} sample requests sent, one per supplier`) : `${t("Sent to")} ${pick(lang, sup)}`);
      router.push("/brand/requests");
      router.refresh();
    } catch (err) {
      setBusy(false);
      toast(err instanceof ApiError ? err.message : t("Something went wrong"));
    }
  }

  const colourSelect = (x: (typeof fabrics)[number], props: { id?: string; label?: string }) => (
    <select id={props.id} aria-label={props.label} value={colours[x.id] ?? ""} onChange={(e) => setColours({ ...colours, [x.id]: Number(e.target.value) })}>
      {x.variants.map((v) => { const col = idx.color(v.key); return <option key={v.id} value={v.id}>{[col ? pick(lang, col) : v.key, v.code, v.name].filter(Boolean).join(" · ")}</option>; })}
    </select>
  );

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="reqTitle" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet wide" id="reqSheet" ref={sheetRef}>
        <h2 id="reqTitle">{t(title)}</h2>
        {type === "sample" ? (
          <>
            <p className="sub">{t(multi ? "Pick fabrics and a colour for each. One request goes to each supplier." : "Choose the colour you want to see.")}</p>
            <div className="pick">
              {list.length ? list.map((x) => (
                <label key={x.id} className="pickrow">
                  <input type="checkbox" checked={!!picked[x.id]} onChange={(e) => setPicked({ ...picked, [x.id]: e.target.checked })} />
                  <span className={`sw ${x.sw}`} />
                  <span>{pick(lang, x)}<small>{pick(lang, idx.supplier(x.sup))}</small></span>
                  {colourSelect(x, { label: `${t("Colour")} · ${pick(lang, x)}` })}
                </label>
              )) : <p className="sub">{t("None of these fabrics offer samples.")}</p>}
            </div>
            {off.length > 0 && <p className="sub" style={{ fontSize: 13 }}>{t(`${off.length} saved ${off.length === 1 ? "fabric doesn't" : "fabrics don't"} offer samples.`)}</p>}
            <div className="frow">
              <div className="field">
                <label htmlFor="rSize">{t("Sample size")}</label>
                <select id="rSize" value={size} onChange={(e) => setSize(e.target.value)}>
                  {SIZES.map((s) => <option key={s} value={s}>{t(s)}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="rAddr">{t("Deliver to")}</label>
                <input id="rAddr" value={addr} onChange={(e) => setAddr(e.target.value)} />
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="pickrow" style={{ border: "1px solid var(--line)", borderRadius: 8, padding: 8 }}>
              <span />
              <span className={`sw ${f.sw}`} />
              <span>{pick(lang, f)}<small>{pick(lang, sup)} · {t(AVL[f.av])}</small></span>
              <span />
            </div>
            {last && (
              <div className="sumbox">
                {t("Last order:")} <b>{fmt(last.quantity ?? 0)} {u}</b>
                {last.colorId != null && <> {t("in")} <b>{pick(lang, idx.c.colors.find((c) => c.id === last.colorId) ?? { nameEn: "", nameAr: "" })}</b></>},{" "}
                {new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { month: "short", year: "numeric" }).format(new Date(last.date))}. {t(AVL[f.av])}.
              </div>
            )}
            <div className="frow">
              <div className="field">
                <label htmlFor="rQty">{t("Quantity")} ({t(u)})</label>
                <input id="rQty" type="number" min={1} value={qty} placeholder={t("e.g. 300")} onChange={(e) => setQty(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="rCol">{t("Colour")}</label>
                {colourSelect(f, { id: "rCol" })}
              </div>
            </div>
            {trims.length > 0 && (
              <div className="field">
                <label>{t("Matching trims, same colour")}</label>
                <div className="pick">
                  {trims.map((x) => {
                    const price = x.p[0]?.price;
                    return (
                      <label key={x.id} className="pickrow">
                        <input type="checkbox" checked={!!trimOn[x.id]} onChange={(e) => setTrimOn({ ...trimOn, [x.id]: e.target.checked })} />
                        <span className={`sw ${x.sw}`} />
                        <span>{pick(lang, x)}<small>{t("Same colour as the fabric")}{price != null ? ` · ${t("EGP")} ${fmt(price)}/${t(x.unit)}` : ""}</small></span>
                        <input type="number" min={1} aria-label={`${t("Quantity of this trim")} · ${pick(lang, x)}`} placeholder={t(x.unit)} disabled={!trimOn[x.id]} value={trimQty[x.id] ?? ""} onChange={(e) => setTrimQty({ ...trimQty, [x.id]: e.target.value })} style={{ width: 90 }} />
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
            {type !== "quote" && (
              <div className="field">
                <label htmlFor="rNeed">{t("Needed by")}</label>
                <input id="rNeed" type="date" value={need} onChange={(e) => setNeed(e.target.value)} />
              </div>
            )}
            <div className="sumbox" id="rEst">{estimate()}</div>
          </>
        )}
        <div className="field">
          <label htmlFor="rNote">{t("Note to supplier (optional)")}</label>
          <textarea id="rNote" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t(type === "sample" ? "e.g. Please include the shrinkage test result" : "e.g. Can you hold this for a week?")} />
        </div>
        <div className="mact">
          <span style={{ flex: 1 }} />
          <button className="btn ghost" type="button" onClick={onClose}>{t("Cancel")}</button>
          <button className="btn" type="button" disabled={busy} onClick={send}>
            {t(type === "sample" ? "Send sample request" : type === "quote" ? "Send price request" : "Send to supplier")}
          </button>
        </div>
      </div>
    </div>
  );
}
