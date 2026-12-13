"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AVL, CatalogIndex, fmt, isSwatch, KNITS, oz, photosForVariant, pick, priceRange, tierFor } from "@/lib/brand/engine";
import { FabricImg } from "./FabricImg";
import type { CatalogFabric } from "@/lib/catalog-types";
import type { Lang } from "@/lib/i18n";
import { productTitle } from "@/lib/brand/scopes";
import { ResultCard } from "./ResultCard";
import { useBodyView, useShop } from "./ShopProvider";
import { Tip } from "./Tip";

const VIEW_NOTE = { flat: "Flat, full width", drape: "Drape on the body", close: "Close-up of the weave" } as const;

const FACET_KEYS = new Set(["type", "structure", "finishState", "stretchy", "stretchKind", "widthForm", "opacity", "drape", "patternType", "perf"]);
const STRETCH = { none: "No stretch", two_way: "2-way stretch", four_way: "4-way stretch" } as const;
const OPACITY = { sheer: "Sheer", semi_opaque: "Semi-opaque", opaque: "Opaque" } as const;
const DRAPE = { high: "High drape", medium: "Medium drape", low: "Low drape" } as const;

/** Specification rows: the fabric's classification, then its section's type-specific details. */
export function specRows(idx: CatalogIndex, lang: Lang, t: (s: string) => string, f: CatalogFabric): [string, React.ReactNode][] {
  const u = f.unit;
  const sec = f.section ? idx.section(f.section) : null;
  const ref = (list: { key: string; nameEn: string; nameAr: string }[], key: string | null) => { const x = key ? list.find((v) => v.key === key) : undefined; return x ? pick(lang, x) : null; };
  const lbl = (o: { labelEn: string; labelAr: string }) => (lang === "ar" ? o.labelAr || o.labelEn : o.labelEn);
  const type = ref(idx.c.fabricTypes, f.fabricType);
  const structure = ref(idx.c.structures, f.structure);
  const r: [string, React.ReactNode][] = [];
  if (type) r.push(["Fabric type", type]);
  if (structure) r.push(["Weave", structure]);
  r.push(["Composition", lang === "ar" ? f.compAr : f.compEn]);
  r.push(["Weight", t(`${f.gsm} GSM${KNITS.includes(f.section ?? "") ? "" : ` · ${oz(f.gsm)} oz`}`)]);
  r.push(["Width", <>{t(`${f.w} cm`)}{f.widthForm ? ` · ${t(f.widthForm === "open" ? "Open width" : "Tubular")}` : ""}</>]);
  const finish = ref(idx.c.finishStates, f.finish);
  if (finish) r.push(["Finish", finish]);
  if (f.patternType && f.patternType !== "solid") { const p = ref(idx.c.patternTypes, f.patternType); if (p) r.push(["Pattern", p]); }
  r.push(["Stretch", t(STRETCH[f.stretch])]);
  if (f.opacity) r.push(["Opacity", t(OPACITY[f.opacity])]);
  if (f.drape) r.push(["Drape", t(DRAPE[f.drape])]);
  if (f.performance.length) r.push(["Performance", f.performance.map((k) => ref(idx.c.performanceProperties, k) ?? k).join(lang === "ar" ? "، " : ", ")]);
  r.push(["Shrinkage", t(`${f.shr}% after wash${f.sanf ? " · pre-shrunk" : ""}`)]);
  r.push(["Colours", <span key="c" className="colrow">{f.col.map((c) => { const col = idx.color(c); return <i key={c} title={col ? pick(lang, col) : c} style={{ background: col?.swatch }} />; })}</span>]);
  for (const cf of sec?.filters ?? []) {
    if (FACET_KEYS.has(cf.key)) continue;
    const v = f.attrs[cf.key];
    if (v === undefined || v === null) continue;
    if (cf.type === "bool") r.push([lbl(cf.options[0] ?? cf), t(v ? "Yes" : "No")]);
    else if (cf.type === "yesno") r.push([lbl(cf), t(v ? "Yes" : "No")]);
    else if (cf.type === "many") r.push([lbl(cf), (v as string[]).map((o) => { const op = cf.options.find((x) => x.value === o); return op ? lbl(op) : o; }).join(lang === "ar" ? "، " : ", ")]);
    else if (cf.key === "fwash" && v === "no") r.push([lbl(cf), t("Not suitable")]);
    else { const op = cf.options.find((x) => x.value === v); r.push([lbl(cf), op ? lbl(op) : String(v)]); }
  }
  r.push(["Minimum order", f.moq ? t(`${f.moq} ${u}`) : t("No minimum")]);
  if (f.availability) r.push(["Availability", t(AVAILABILITY[f.availability])]);
  if (f.stock !== null) r.push(["In stock now", `${fmt(f.stock)} ${t(u)}`]);
  r.push(["Roll size", t(`About ${f.roll} ${f.rollUnit}`)]);
  r.push(["Sample", t(f.sample ? "Available" : "Not available")]);
  return r;
}

const AVAILABILITY = { in_stock: "In stock", made_to_order: "Made to order", out_of_stock: "Out of stock" } as const;

function availText(av: CatalogFabric["av"]) {
  if (av === "regular") return "The supplier regularly restocks this fabric. Confirm current availability and quantity with them.";
  if (av === "limited") return "Repeat supply is not confirmed. Ask the supplier whether this fabric will be available again.";
  return "This is a one-off batch and will not be repeated. Ask the supplier to confirm the quantity available.";
}

/** Tier labels in rolls, e.g. "1–4 rolls (50–200 m)". */
function tierLabel(f: CatalogFabric, i: number) {
  const next = f.p[i + 1];
  if (f.unit === "roll") {
    // Priced per roll already: tier quantities are rolls; show what they hold.
    const from = Math.max(1, f.p[i].minQty);
    const holds = (rolls: number) => `${rolls * f.roll} ${f.rollUnit}`;
    if (next) {
      const to = Math.max(from, next.minQty - 1);
      return { main: `${from}–${to} rolls`, small: `(${holds(from)}–${holds(to)})` };
    }
    return { main: `${from}+ rolls`, small: `(${holds(from)}+)` };
  }
  const R = f.roll;
  const from = Math.max(1, Math.round(f.p[i].minQty / R));
  if (next) {
    const to = Math.max(from, Math.round(next.minQty / R) - 1);
    return { main: `${from}–${to} rolls`, small: i === 0 ? `(${f.p[i].minQty}–${to * R} ${f.unit})` : `(${f.p[i].minQty}+ ${f.unit})` };
  }
  return { main: `${from}+ rolls`, small: `(${f.p[i].minQty}+ ${f.unit})` };
}

export function FabricView({ id }: { id: number }) {
  const { t, lang, idx, qty, setQty, saved, cmp, toggleCmp, openSave, openReq, collectionName, toast } = useShop();
  const router = useRouter();
  const [gview, setGview] = useState<"flat" | "drape" | "close">("flat");
  const [photoAt, setPhotoAt] = useState(0);
  // The supplier colour the brand picked (a variant): the gallery shows its photos, and requests use it.
  const [pickedVariant, setPickedVariant] = useState<number | null>(null);
  useBodyView("fabric");
  const f = idx.fabric(id);
  if (!f) return <div className="empty">{t("This fabric is no longer listed.")}</div>;
  const picked = f.variants.find((v) => v.id === pickedVariant) ?? null;

  const s = idx.supplier(f.sup);
  const u = f.unit;
  const c = f.section ? idx.section(f.section) : null;
  const q = +qty;
  const all = idx.c.fabrics;
  // Trims sold with this fabric in its colour (rib, derby, collars and cuffs), or on a trim's page the
  // fabrics it goes with. Without such links (older data), rib from the same supplier sharing a colour.
  const trims = f.trims.map((id) => idx.fabric(id)).filter((x): x is NonNullable<typeof x> => !!x);
  const goesWith = all.filter((b) => b.trims.includes(f.id));
  const matches = trims.length || goesWith.length ? [] : f.section === "rib"
    ? all.filter((b) => (b.section === "tees" || b.section === "fleece") && b.sup === f.sup && b.col.some((x) => f.col.includes(x)))
    : ["fleece", "tees", "sport"].includes(f.section ?? "") ? all.filter((r) => r.section === "rib" && r.sup === f.sup && r.col.some((x) => f.col.includes(x))) : [];
  const similar = all.filter((x) => x.section === f.section && x.id !== f.id).sort((a, b) => Math.abs(a.gsm - f.gsm) - Math.abs(b.gsm - f.gsm)).slice(0, 4);
  const more = all.filter((x) => x.sup === f.sup && x.id !== f.id).slice(0, 4);
  const pr = q > 0 ? f.p[tierFor(f, q)]?.price ?? null : null;
  const on = q > 0 ? tierFor(f, q) : -1;
  const isSaved = f.id in saved;
  const range = priceRange(f);
  const hasAsk = f.p.some((x) => x.price == null);
  const supName = pick(lang, s);
  const req = (type: "sample" | "quote" | "buy") => openReq({ type, ids: [f.id], colorId: picked ? idx.color(picked.key)?.id ?? null : undefined, variantId: picked?.id });
  const gallery = photosForVariant(f, pickedVariant, c?.image);
  const pickColor = (id: number) => { setPickedVariant(pickedVariant === id ? null : id); setPhotoAt(0); };
  // "Burgundy · 3716": our colour's name with the supplier's code (and its own name when it has one).
  const variantName = (v: CatalogFabric["variants"][number]) => {
    const col = idx.color(v.key);
    return [col ? pick(lang, col) : v.key, v.code, v.name].filter(Boolean).join(" · ");
  };

  return (
    <div id="view-fabric">
      <nav className="crumbs" aria-label="Breadcrumb">
        <button onClick={() => router.push("/brand")}>{t("Discover")}</button><span>›</span>
        {c && <><button onClick={() => router.push(`/brand/fabrics?section=${c.id}`)}>{pick(lang, c)}</button><span>›</span></>}
        <span>{pick(lang, f)}</span>
      </nav>
      <div className="fab">
        {gallery.length ? (
          // Real photos from the supplier's catalog.
          <div className="gallery">
            <div className="gmain gphoto">
              <FabricImg src={gallery[Math.min(photoAt, gallery.length - 1)]} alt={pick(lang, f)} />
              {f.previews.includes(gallery[Math.min(photoAt, gallery.length - 1)]) && <span className="gnote">{t("Colour preview made from another colour's photo, not a photo of this colour")}</span>}
              {isSwatch(gallery[Math.min(photoAt, gallery.length - 1)]) && <span className="gnote">{t("Approximate colour, from the supplier's colour chip")}</span>}
            </div>
            {gallery.length > 1 && (
              <div className="thumbs" role="group" aria-label={t("Views")}>
                {gallery.map((url, i) => (
                  <button key={url} type="button" className="gthumb" aria-pressed={photoAt === i} aria-label={`${t("Photo")} ${i + 1}`} onClick={() => setPhotoAt(i)}>
                    <FabricImg src={url} alt="" />
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="gallery">
            <div className={`gmain ${f.sw} v-${gview}`} role="img" aria-label={`${pick(lang, f)}, ${t(gview)}`}>
              <span className="gnote">{t(VIEW_NOTE[gview])}</span>
            </div>
            <div className="thumbs" role="group" aria-label={t("Views")}>
              {(["flat", "drape", "close"] as const).map((v) => (
                <button key={v} type="button" className={`${f.sw} v-${v}`} aria-pressed={gview === v} aria-label={t(`${v} view`)} onClick={() => setGview(v)} />
              ))}
              <button type="button" className="vid" onClick={() => toast(t("Drape video plays here in the real product"))}>▶ {t("Video")}</button>
            </div>
          </div>
        )}
        <div className="panel">
          <div>
            <h1>{pick(lang, f)}</h1>
            <div className="supline" style={{ marginTop: 6 }}>
              <button onClick={() => router.push(`/brand/fabrics?supplier=${s.slug}`)}>{supName}</button>
              <span>{t(s.type === "mill" ? "Mill" : "Large trader")} · {lang === "ar" ? s.areaAr : s.areaEn}</span>
              {s.verified && <span className="verified">✓ {t("Verified")}</span>}
              {s.reply != null && <span>{t(`Replies in ~${s.reply} h`)}</span>}
            </div>
          </div>
          {f.variants.length > 0 && (
            <div className="colour-pick">
              <span className="colour-pick-label">
                {t("Colour")}: <b>{picked ? variantName(picked) : t("Pick a colour")}</b>
                {picked?.limited && <span className="muted"> · {t("Limited edition")}</span>}
              </span>
              <div className="colour-pick-row" role="group" aria-label={t("Colour")}>
                {f.variants.map((v) => {
                  const name = variantName(v);
                  return (
                    <button key={v.id} type="button" className="colour-dot" aria-pressed={pickedVariant === v.id} aria-label={name} title={name} onClick={() => pickColor(v.id)}>
                      <i style={{ background: v.hex ?? idx.color(v.key)?.swatch }} />
                      {f.variantPhotos[v.id]?.length ? <span className="has-photo" aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="avail">
            <div>
              <span className={`pill ${f.av}`}>{t(AVL[f.av])}</span>{" "}
              <span className="specs" style={{ color: "var(--muted)", fontSize: 13, marginInlineStart: 6 }}>
                {t("Catalog updated")} {t(f.upd === 1 ? "yesterday" : `${f.upd} days ago`)}
              </span>
            </div>
            <p>{t(availText(f.av))}</p>
          </div>
          <table className="tiers">
            <thead><tr><th>{t("Quantity")}</th><th>{t(`Price per ${u}`)}</th></tr></thead>
            <tbody>
              {f.p.map((tier, i) => {
                const l = tierLabel(f, i);
                return (
                  <tr key={tier.minQty} className={i === on ? "on" : ""}>
                    <td>{t(l.main)} <small>{t(l.small)}</small></td>
                    {tier.price == null ? <td className="empty">{t("Ask for price")}</td> : <td>{t("EGP")} {fmt(tier.price)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="qline">
            <label htmlFor="fq">{t("I need")}</label>
            <input id="fq" type="number" min={0} step={10} value={qty} placeholder="300" onChange={(e) => setQty(e.target.value)} />
            <span>{t(u)}</span>
            {pr != null ? (
              <span>{t("→")} <b>{t("EGP")} {fmt(pr)}/{t(u)}</b> · {t("about")} <b>{t("EGP")} {fmt(pr * q)}</b></span>
            ) : q > 0 ? <span>{t("→ ask the supplier for this quantity")}</span> : null}
          </div>
          <div className="meta2">
            <span>{t("Minimum order")} <b>{f.moq ? t(`${f.moq} ${u}`) : t("none")}</b></span>
            <span>{t("Roll")} <b>{t(`~${f.roll} ${u}`)}</b></span>
            <span>{t("Shrinkage")} <b>{f.shr}%</b></span>
          </div>
          <div className="acts">
            <button className={`btn${isSaved ? "" : " ghost"}`} aria-pressed={isSaved} onClick={() => openSave(f.id)}>
              {isSaved ? <>♥ {t("Saved")} · <span data-i18n-skip>{collectionName(f.id)}</span></> : `♡ ${t("Save to library")}`}
            </button>
            <button className="btn ghost" aria-pressed={cmp.includes(f.id)} onClick={() => toggleCmp(f.id)}>{cmp.includes(f.id) ? `✓ ${t("In comparison")}` : t("Compare")}</button>
            {f.sample && <button className="btn ghost" onClick={() => req("sample")}>{t("Get a sample")}</button>}
            {hasAsk && <button className="btn ghost" onClick={() => req("quote")}>{t("Ask for price")}</button>}
            <button className="btn" onClick={() => req("buy")}>{t("Ask to buy")}</button>
          </div>
        </div>
      </div>
      <section className="fsec">
        <h2>{t("Specifications")}</h2>
        <dl className="specs2">
          {specRows(idx, lang, t, f).map(([k, v]) => <div key={k}><dt>{t(k)}<Tip k={k} /></dt><dd>{v}</dd></div>)}
        </dl>
      </section>
      <section className="fsec">
        <h2>{t("Works for")}</h2>
        <div className="chips">
          {f.prod.map((p) => { const g = idx.garment(p); return <button key={p} className="chip" onClick={() => router.push(`/brand/fabrics?product=${p}`)}>{g ? pick(lang, g) : productTitle(idx, lang, p)}</button>; })}
        </div>
      </section>
      {trims.length > 0 && (
        <section className="fsec">
          <div className="head">
            <h2>{lang === "ar" ? `إكسسوارات بنفس اللون من ${supName}` : `Matching trims from ${supName}`}</h2>
            <span className="more">{t("Dyed in this fabric's colour. Add them to your request.")}</span>
          </div>
          <div className="row compact-row">{trims.map((m) => <ResultCard key={m.id} f={m} compact />)}</div>
        </section>
      )}
      {goesWith.length > 0 && (
        <section className="fsec">
          <div className="head">
            <h2>{lang === "ar" ? `القماش اللي بييجي معاه من ${supName}` : `Goes with these fabrics from ${supName}`}</h2>
            <span className="more">{t("Comes in the colour of the fabric you order")}</span>
          </div>
          <div className="row compact-row">{goesWith.map((m) => <ResultCard key={m.id} f={m} compact />)}</div>
        </section>
      )}
      {matches.length > 0 && (
        <section className="fsec">
          <div className="head">
            <h2>{lang === "ar" ? `${t(f.section === "rib" ? "Matching body fabric" : "Matching rib")} من ${supName}` : `${f.section === "rib" ? "Matching body fabric" : "Matching rib"} from ${supName}`}</h2>
            <span className="more">{t("Shares a colour with this fabric")}</span>
          </div>
          <div className="row compact-row">{matches.map((m) => <ResultCard key={m.id} f={m} compact />)}</div>
        </section>
      )}
      <section className="fsec">
        <div className="head"><h2>{t("Similar fabrics")}</h2><span className="more">{t("Same category, closest weight")}</span></div>
        <div className="row compact-row">{similar.map((m) => <ResultCard key={m.id} f={m} compact />)}</div>
      </section>
      <div className="actbar">
        <div className="ap">
          {pr != null ? (
            <><b>{t("EGP")} {fmt(pr)}</b>/{t(u)}<small>{t(`for ${fmt(q)} ${u}`)}</small></>
          ) : (
            <><b>{range ? `${t("EGP")} ${fmt(range.lo)}–${fmt(range.hi)}` : t("Ask for price")}</b>/{t(u)}<small>{t(AVL[f.av])}</small></>
          )}
        </div>
        <button className="hbtn" aria-pressed={isSaved} aria-label={t(isSaved ? "Saved" : "Save")} onClick={() => openSave(f.id)}>{isSaved ? "♥" : "♡"}</button>
        {f.sample && <button className="btn ghost" onClick={() => req("sample")}>{t("Get a sample")}</button>}
        <button className="btn" onClick={() => req("buy")}>{t("Ask to buy")}</button>
      </div>
      {more.length > 0 && (
        <section className="fsec">
          <div className="head">
            <h2>{lang === "ar" ? `${t("More from")} ${supName}` : `More from ${supName}`}</h2>
            <button className="link" onClick={() => router.push(`/brand/fabrics?supplier=${s.slug}`)}>{t("See all")}</button>
          </div>
          <div className="row compact-row">{more.map((m) => <ResultCard key={m.id} f={m} compact />)}</div>
        </section>
      )}
    </div>
  );
}
