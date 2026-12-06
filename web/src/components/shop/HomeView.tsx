"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { pick } from "@/lib/brand/engine";
import { ResultCard } from "./ResultCard";
import { SearchForm } from "./SearchForm";
import { useBodyView, useShop } from "./ShopProvider";

export function HomeView() {
  const { t, lang, idx } = useShop();
  const router = useRouter();
  const [stab, setStab] = useState<"mill" | "trader">("mill");
  useBodyView("home");
  // "Change answers" on finder results comes back here with the answers.

  return (
    <div id="view-home">
      <div className="hero">
        <SearchForm id="searchForm" placeholder={t("Try cotton or denim")} />
      </div>
      <section className="block" aria-labelledby="h-cat">
        <div className="head"><h2 id="h-cat">{t("Category")}</h2></div>
        <div className="cats" id="cats">
          {idx.c.sections.map((c) => (
            <button key={c.id} type="button" className="cat" onClick={() => router.push(`/brand/fabrics?section=${c.id}`)}>
              <img className="category-photo" src={c.image ?? ""} width={104} height={104} alt="" loading="lazy" decoding="async" />
              <b>{pick(lang, c)}</b>
            </button>
          ))}
        </div>
      </section>
      <section className="block" aria-labelledby="h-sup">
        <div className="head">
          <h2 id="h-sup">{t("Browse by supplier")}</h2>
          <span className="seg" role="group" aria-label={t("Supplier type")}>
            <button type="button" aria-pressed={stab === "mill"} onClick={() => setStab("mill")}>{t("Mills")}</button>
            <button type="button" aria-pressed={stab === "trader"} onClick={() => setStab("trader")}>{t("Large traders")}</button>
          </span>
        </div>
        <div className="sups" id="sups">
          {idx.c.suppliers.filter((s) => s.type === stab).map((s) => (
            <button key={s.slug} type="button" className="sup-card" onClick={() => router.push(`/brand/fabrics?supplier=${s.slug}`)}>
              <img className="supplier-logo" src={s.logo ?? ""} width={216} height={216} alt="" loading="lazy" decoding="async" />
              <b>{pick(lang, s)}</b>
            </button>
          ))}
        </div>
      </section>
      <section className="block" aria-labelledby="h-popular">
        <div className="head"><h2 id="h-popular">{t("Popular")}</h2></div>
        <div className="row" id="popularRow">
          {idx.c.popular.map((id) => idx.fabric(id)).filter((f) => !!f).map((f) => <ResultCard key={f!.id} f={f!} />)}
        </div>
      </section>
      <section className="assist-banner" aria-labelledby="h-assist">
        <div>
          <h2 id="h-assist">{t("Not sure which fabric?")}</h2>
          <p>{t("Tell our fabric assistant what you're making, or send a photo of the piece, and get fabrics that fit.")}</p>
        </div>
        <button type="button" className="btn" onClick={() => router.push("/brand/assistant")}>{t("Ask the fabric assistant")}</button>
      </section>
    </div>
  );
}
