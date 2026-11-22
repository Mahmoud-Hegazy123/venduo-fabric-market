"use client";

import { usePathname, useRouter } from "next/navigation";
import { pick } from "@/lib/brand/engine";
import { useShop } from "./ShopProvider";

/** Floating comparison tray. */
export function Tray() {
  const { t, lang, idx, cmp, comparePicking, toggleCmp, clearCmp } = useShop();
  const router = useRouter();
  const path = usePathname();
  if (!cmp.length || path.startsWith("/brand/compare")) return null;
  return (
    <div className="tray" aria-live="polite">
      <div className="ti">
        {cmp.map((id) => {
          const f = idx.fabric(id);
          if (!f) return null;
          return (
            <span key={id} className="tc">
              <span className={`sw ${f.sw}`} />
              <span>{pick(lang, f)}</span>
              <button aria-label={`${t("Remove")} ${pick(lang, f)}`} onClick={() => toggleCmp(id)}>×</button>
            </span>
          );
        })}
        {cmp.length < 2 && <span className="empty2">{t(comparePicking ? "Click another fabric to compare" : "Pick 1 more fabric")}</span>}
      </div>
      <button className="link" onClick={clearCmp}>{t("Clear")}</button>
      <button className="btn" disabled={cmp.length < 2} onClick={() => router.push("/brand/compare")}>{t(`Compare ${cmp.length}`)}</button>
    </div>
  );
}
