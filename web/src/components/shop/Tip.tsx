"use client";

import { useEffect, useState } from "react";
import GLOSS from "@/lib/glossary.json";
import { useShop } from "./ShopProvider";

const glossary = GLOSS as Record<string, { en: string; ar: string }>;

/** The (i) button next to trade terms. Shows a plain-language explanation. */
export function Tip({ k }: { k: string }) {
  const { t } = useShop();
  if (!glossary[k]) return null;
  return (
    <button type="button" className="tip" data-tip={k} aria-label={`${t("What does")} ${t(k)} ${t("mean?")}`}>
      i
    </button>
  );
}

/** One shared popover for all tips, positioned under the button that opened it. */
export function TipLayer() {
  const { lang } = useShop();
  const [tip, setTip] = useState<{ k: string; left: number; top: number } | null>(null);

  useEffect(() => {
    const click = (e: MouseEvent) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-tip]");
      if (btn) {
        e.preventDefault();
        e.stopPropagation();
        const k = btn.dataset.tip!;
        setTip((cur) => {
          if (cur?.k === k) return null;
          const r = btn.getBoundingClientRect();
          const w = Math.min(280, window.innerWidth - 24);
          const left = Math.max(12, Math.min(r.left - 20, window.innerWidth - w - 12));
          const top = r.bottom + 8 + 120 > window.innerHeight - 80 ? r.top - 128 : r.bottom + 8;
          return { k, left, top };
        });
        return;
      }
      if (!(e.target as HTMLElement).closest("#tipPop")) setTip(null);
    };
    const hide = () => setTip(null);
    document.addEventListener("click", click, true);
    window.addEventListener("scroll", hide, { passive: true });
    return () => {
      document.removeEventListener("click", click, true);
      window.removeEventListener("scroll", hide);
    };
  }, []);

  return (
    <div className="tippop" id="tipPop" role="tooltip" hidden={!tip} style={tip ? { left: tip.left, top: tip.top } : undefined}>
      {tip ? glossary[tip.k]?.[lang] : ""}
    </div>
  );
}
