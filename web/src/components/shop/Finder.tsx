"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { pick } from "@/lib/brand/engine";
import { finderSteps, ONE, Q, WIZ, type FinderState } from "@/lib/brand/finder";
import { encodeFinder } from "@/lib/brand/scopes";
import { useShop } from "./ShopProvider";

/** "Need help choosing fabric?": product → fabric → questions → results. */
export function Finder({ resume }: { resume?: FinderState | null }) {
  const { t, lang, idx } = useShop();
  const router = useRouter();
  const [z, setZ] = useState<FinderState | null>(resume ?? null);
  const boxRef = useRef<HTMLElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resume) boxRef.current?.scrollIntoView({ block: "start" });
  }, [resume]);
  useEffect(() => { qtyRef.current?.focus(); }, [z?.i]);

  const finish = (state: FinderState) => router.push(`/brand/fabrics?finder=${encodeFinder(state)}`);
  const next = (state: FinderState) => {
    const s = { ...state, i: state.i + 1 };
    if (s.i >= finderSteps(s).length) finish(s);
    else setZ(s);
  };
  const products = idx.c.garments.filter((g) => WIZ[g.key]);

  if (!z) {
    return (
      <section className="wiz" id="wiz" aria-label={t("Fabric finder")} ref={boxRef}>
        <div className="wzhead"><div><h2>{t("Need help choosing fabric?")}</h2></div></div>
        <p className="finder-label">{t("What are you making?")}</p>
        <div className="wzprods">
          {products.map((g) => (
            <button key={g.key} className="wzopt" onClick={() => setZ({ prod: g.key, fab: WIZ[g.key].fabs.length === 1 ? WIZ[g.key].fabs[0].id : null, ans: {}, i: 1 })}>
              {pick(lang, g)}
            </button>
          ))}
        </div>
        <details className="wzfeel">
          <summary>{t("Prefer to browse by feel?")}</summary>
          <div className="chips">
            {idx.c.feels.map((f) => <button key={f.key} className="chip" onClick={() => router.push(`/brand/fabrics?feel=${f.key}`)}>{pick(lang, f)}</button>)}
          </div>
        </details>
      </section>
    );
  }

  const steps = finderSteps(z);
  const key = steps[z.i];
  const p = WIZ[z.prod];
  const fab = z.fab ? p.fabs.find((f) => f.id === z.fab) : null;
  const total = steps.length - 1;
  const g = idx.garment(z.prod);
  const prodName = g ? pick(lang, g) : z.prod;
  let body: React.ReactNode;

  if (key === "fabric") {
    body = (
      <>
        <h3>{lang === "ar" ? `نوع القماش المناسب لـ${t(ONE[z.prod])} إيه؟` : `Which fabric for your ${ONE[z.prod]}?`}</h3>
        <div className="wzopts">
          {p.fabs.map((f) => (
            <button key={f.id} className={`wzopt big${z.fab === f.id ? " on" : ""}`} onClick={() => next({ ...z, fab: f.id, ans: {} })}>
              <b>{t(f.label)}</b>{f.desc && <small>{t(f.desc)}</small>}
            </button>
          ))}
          <button className="wzopt big ghost" onClick={() => { const s = { ...z, fab: null, ans: {} }; setZ({ ...s, i: finderSteps(s).length - 1 }); }}>
            <b>{t("Not sure")}</b><small>{t("Show me all of them")}</small>
          </button>
        </div>
        <button className="link" onClick={() => router.push(`/brand/fabrics?product=${z.prod}`)}>
          {lang === "ar" ? `تخطي الأسئلة وعرض كل أقمشة ${prodName}` : `Skip the questions and show all ${prodName.toLowerCase()} fabrics`}
        </button>
      </>
    );
  } else if (key === "qty") {
    const u = ["jersey", "fleece", "rib", "sport"].includes(fab ? fab.cat : "") ? "kg" : "m";
    const go = () => { const v = Number(qtyRef.current?.value); finish({ ...z, qty: v > 0 ? v : null }); };
    body = (
      <>
        <h3>{t("How much do you need?")}</h3>
        <p className="sub">{t("Optional. We'll estimate the price for this amount. Confirm availability with the supplier.")}</p>
        <div className="wzqty">
          <label htmlFor="wzq" hidden>{t("Quantity")}</label>
          <input id="wzq" ref={qtyRef} type="number" min={1} step={10} placeholder={t("e.g. 300")} defaultValue={z.qty ?? ""} inputMode="numeric" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); go(); } }} />
          <span>{t(u)}</span>
        </div>
        <div className="wznav2">
          <button className="btn" onClick={go}>{t("Show my fabrics")}</button>
          <button className="link" onClick={() => finish({ ...z, qty: null })}>{t("Skip")}</button>
        </div>
      </>
    );
  } else {
    const qd = Q[key];
    body = (
      <>
        <h3>{t(qd.q)}</h3>
        <div className="wzopts">
          {qd.opts.map((o, k) => (
            <button key={k} className={`wzopt big${z.ans[key] === k ? " on" : ""}`} onClick={() => next({ ...z, ans: { ...z.ans, [key]: k } })}>
              <b>{t(o.label)}</b>{o.desc && <small>{t(o.desc)}</small>}
            </button>
          ))}
          <button className="wzopt big ghost" onClick={() => next({ ...z, ans: { ...z.ans, [key]: -1 } })}>
            <b>{t("Not sure")}</b>{!p.simple && <small>{t("Skip this question")}</small>}
          </button>
        </div>
      </>
    );
  }

  const back = () => {
    if (z.i <= 1) { setZ(null); return; }
    let i = z.i - 1;
    if (!z.fab && steps[i] === "?") i = steps.indexOf("fabric");
    setZ({ ...z, i });
  };

  return (
    <section className="wiz open" id="wiz" aria-label={t("Fabric finder")} ref={boxRef}>
      <div className="wztop">
        <button className="link" onClick={back}>{t(z.i > 1 ? "← Back" : "← Change product")}</button>
        <span className="wzstep">{prodName} · {t(`Step ${z.i} of ${fab ? total : "about " + total}`)}</span>
        <button className="wzx" aria-label={t("Close")} onClick={() => setZ(null)}>×</button>
      </div>
      <div className="wzbar"><i style={{ width: `${Math.round((z.i / total) * 100)}%` }} /></div>
      {body}
    </section>
  );
}
