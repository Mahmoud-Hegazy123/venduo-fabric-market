"use client";

import { useEffect, useRef, useState } from "react";
import { AVL, fmt, oz, pick, priceRange, unitPrice, photoOf } from "@/lib/brand/engine";
import type { CatalogFabric } from "@/lib/catalog-types";
import { useShop } from "./ShopProvider";

/** Price block used on cards: a range, or the price at the quantity the brand needs. */
export function CardPrice({ f }: { f: CatalogFabric }) {
  const { qty, t } = useShop();
  const q = +qty;
  const range = priceRange(f);
  const at = q > 0 ? unitPrice(f, q) : null;
  const amount = q > 0 ? (at == null ? "—" : fmt(at)) : !range ? "—" : range.lo === range.hi ? fmt(range.lo) : `${fmt(range.lo)}–${fmt(range.hi)}`;
  return (
    <span className="price">
      <span className="price-main">
        <span className="price-currency">{t("EGP")}</span>{" "}
        <span className="price-with-unit">{amount}<small>/{t(f.unit)}</small></span>
      </span>
      {q > 0 && at != null && <span className="est">{t(`≈ EGP ${fmt(at * q)} total`)}</span>}
    </span>
  );
}

/** The one fabric card, as in the prototype: results, home, library and related fabrics. */
export function ResultCard({
  f,
  note,
  extra,
  showSupplier = true,
  libraryContext = false,
  colors = [],
  compact = false,
}: {
  f: CatalogFabric;
  note?: string;
  extra?: React.ReactNode;
  showSupplier?: boolean;
  libraryContext?: boolean;
  /** Colours being filtered on: the card shows one of their photos when it has one. */
  colors?: string[];
  /** A small card (photo, name, supplier, price) for rows of related fabrics. */
  compact?: boolean;
}) {
  const { t, lang, idx, saved, cmp, toggleCmp, openSave, chooseFabricCard, collectionName, bought } = useShop();
  const name = pick(lang, f);
  const sup = idx.supplier(f.sup);
  const isSaved = f.id in saved;
  const comparing = cmp.includes(f.id);
  const photo = photoOf(idx, f, colors);

  const onCardClick = (e: React.MouseEvent) => {
    const el = e.target as HTMLElement;
    if (el.closest("button, select, input, a, .result-more-specs")) return;
    chooseFabricCard(f.id);
  };

  return (
    <div
      className={`card result-card${compact ? " compact" : ""}`}
      role="link"
      tabIndex={0}
      data-comparing={comparing}
      data-fabric={f.id}
      aria-label={name}
      onClick={onCardClick}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); chooseFabricCard(f.id); }
      }}
    >
      <div className="result-photo-wrap">
        <img className="result-fabric-photo" src={photo} width={320} height={320} alt="" loading="lazy" decoding="async" />
        {f.previews.includes(photo) && <span className="gnote">{t("Colour preview")}</span>}
        {Object.values(f.chips).includes(photo) && <span className="gnote">{t("Colour chip from the catalogue")}</span>}
        <button className="heart" aria-pressed={isSaved} aria-label={isSaved ? `${t("Saved to")} ${collectionName(f.id)}` : `${t("Save")} ${name}`} onClick={() => openSave(f.id)}>
          {isSaved ? "♥" : "♡"}
        </button>
        <span className="result-colours">
          <span className="result-colour-dots" aria-hidden="true">
            {f.col.slice(0, 4).map((c) => { const col = idx.color(c); return <i key={c} style={{ background: col?.swatch }} title={col ? pick(lang, col) : c} />; })}
          </span>
          <span>{f.col.length} {t(f.col.length === 1 ? "colour" : "colours")}</span>
        </span>
      </div>
      <div className="body">
        {note && <span className="lib-note">{note}</span>}
        <div className="result-identity">
          <span className="name" title={name}>{name}</span>
          {showSupplier && <span className="sup" title={pick(lang, sup)}>{pick(lang, sup)}</span>}
        </div>
        <div className="result-price">
          <CardPrice f={f} />
          {!compact && <span className="result-minimum">
            {f.moq ? <><span className="minimum-label">{t("Min. order")}</span> <span className="minimum-value">{t(`${f.moq} ${f.unit}`)}</span></> : t("No minimum order")}
          </span>}
        </div>
        {!compact && <>
        <dl className="result-specs">
          <div className="result-spec-weight">
            <dt>{t("Weight")}</dt>
            <dd>{f.fabricType === "denim" ? <><span className="weight-primary">{t(`${oz(f.gsm)} oz`)}</span><span className="weight-secondary">{t(`${f.gsm} GSM`)}</span></> : t(`${f.gsm} GSM`)}</dd>
          </div>
          <div className="result-spec-width"><dt>{t("Roll width")}</dt><dd>{t(`${f.w} cm`)}</dd></div>
        </dl>
        {(libraryContext || f.av !== "regular") && <span className={`result-stock ${f.av}`}>{t(AVL[f.av])}</span>}
        <div className="result-card-bottom">
          <SpecsPopover>
            <span>{t("Composition")}</span>
            <p>{lang === "ar" ? f.compAr : f.compEn}</p>
            {libraryContext && isSaved && <><span>{t("Collection")}</span><p data-i18n-skip>{collectionName(f.id)}</p></>}
            {libraryContext && bought[f.id] && (
              <><span>{t("Bought")}</span><p>{new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { month: "short", year: "numeric" }).format(new Date(bought[f.id].date))}</p></>
            )}
            {f.fabricType === "denim" && <><span>{t("Weight")}</span><p>{t(`${oz(f.gsm)} oz · ${f.gsm} GSM`)}</p></>}
          </SpecsPopover>
          <button className="result-compare" aria-pressed={comparing} onClick={() => toggleCmp(f.id)}>
            {comparing ? `✓ ${t("Comparing")}` : t("Compare")}
          </button>
        </div>
        </>}
        {extra && <div className="result-library-actions">{extra}</div>}
      </div>
    </div>
  );
}

/** "Specifications": opens on hover and keyboard focus, taps still toggle it. */
function SpecsPopover({ children }: { children: React.ReactNode }) {
  const { t } = useShop();
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const hover = useRef(false);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) { hover.current = false; setOpen(false); } };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  return (
    <details
      ref={ref}
      className="result-more-specs"
      open={open}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      onPointerEnter={(e) => { if (e.pointerType !== "touch") { hover.current = true; setOpen(true); } }}
      onPointerLeave={(e) => {
        if (e.pointerType === "touch") return;
        hover.current = false;
        if (!ref.current?.contains(document.activeElement)) setOpen(false);
      }}
      onFocus={(e) => { if ((e.target as HTMLElement).matches(":focus-visible")) setOpen(true); }}
      onBlur={(e) => { if (!ref.current?.contains(e.relatedTarget as Node) && !hover.current) setOpen(false); }}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); hover.current = false; setOpen(false); } }}
    >
      <summary>{t("Specifications")}</summary>
      <div>
        <button type="button" className="spec-close" aria-label={t("Close")} onClick={(e) => { e.preventDefault(); hover.current = false; setOpen(false); }}>×</button>
        {children}
      </div>
    </details>
  );
}
