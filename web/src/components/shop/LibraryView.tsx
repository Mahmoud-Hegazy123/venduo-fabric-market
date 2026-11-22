"use client";

import { useState } from "react";
import { useBodyView, useShop } from "./ShopProvider";
import { ResultCard } from "./ResultCard";

type Tab = "all" | "bought" | number;

export function LibraryView() {
  const { t, idx, saved, collections, bought, openReq } = useShop();
  const [tab, setTab] = useState<Tab>("all");
  useBodyView("library");

  const ids = [...new Set([...Object.keys(saved).map(Number), ...Object.keys(bought).map(Number)])].filter((id) => idx.fabric(id));
  const savedIds = ids.filter((i) => i in saved);
  const tabs: [Tab, string, number][] = [
    ["all", t("All"), ids.length],
    ["bought", t("Bought before"), ids.filter((i) => bought[i]).length],
    ...collections.map((c) => [c.id, c.name, savedIds.filter((i) => saved[i] === c.id).length] as [Tab, string, number]),
  ];
  const list = ids
    .filter((i) => tab === "all" || (tab === "bought" ? bought[i] : saved[i] === tab))
    .sort((a, b) => (bought[b] ? 1 : 0) - (bought[a] ? 1 : 0));

  return (
    <div id="view-library">
      <div className="libhead">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end", justifyContent: "space-between" }}>
          <div><h1>{t("Your library")}</h1><p className="sub">{savedIds.length} {t("saved fabrics")}</p></div>
          <button className="btn" onClick={() => openReq({ type: "sample", ids: list, multi: true })} disabled={!list.length}>{t("Get samples")}</button>
        </div>
        <div className="libtabs">
          {tabs.map(([k, l, n]) => (
            <button key={String(k)} className="tab" aria-pressed={tab === k} onClick={() => setTab(k)}>
              <span data-i18n-skip>{l}</span><small>{n}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="grid">
        {list.length ? list.map((i) => {
          const f = idx.fabric(i)!;
          const b = bought[i];
          return (
            <ResultCard
              key={i}
              f={f}
              libraryContext
              extra={b && (
                <button className="btn ghost reorder" onClick={() => openReq({ type: "reorder", ids: [i], sourceRequestId: b.requestId, qty: b.quantity ?? undefined, colorId: b.colorId })}>
                  {t("Order the same again")}
                </button>
              )}
            />
          );
        }) : <div className="empty">{t("Nothing in this collection yet. Use ♡ on any fabric to add it.")}</div>}
      </div>
    </div>
  );
}
