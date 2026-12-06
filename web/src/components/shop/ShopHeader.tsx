"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LANG_COOKIE } from "@/lib/i18n";
import { useShop } from "./ShopProvider";

const TABS = [
  { href: "/brand", label: "Discover", icon: "⌂", match: (p: string) => p === "/brand" || p.startsWith("/brand/fabrics") || p.startsWith("/brand/compare") },
  { href: "/brand/assistant", label: "Fabric assistant", icon: "✦", match: (p: string) => p.startsWith("/brand/assistant") },
  { href: "/brand/library", label: "Library", icon: "♡", match: (p: string) => p.startsWith("/brand/library") },
  { href: "/brand/requests", label: "Requests", icon: "✉", match: (p: string) => p.startsWith("/brand/requests") },
];

/** The prototype's header and the mobile tab bar. */
export function ShopHeader({ openRequests, userName }: { openRequests: number; userName: string }) {
  const { t, lang } = useShop();
  const router = useRouter();
  const path = usePathname();
  const switchLang = () => {
    document.cookie = `${LANG_COOKIE}=${lang === "ar" ? "en" : "ar"}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  };
  const badge = openRequests ? openRequests : "";

  return (
    <>
      <header className="top">
        <div className="wrap">
          <button className="logo" id="logo" dir="ltr" aria-label="Venduo Fabrics home" onClick={() => router.push("/brand")}>
            venduo<span>.fabrics</span>
          </button>
          <nav aria-label={t("Main")}>
            {TABS.map((tab) => (
              <button key={tab.href} aria-current={tab.match(path) ? "page" : undefined} onClick={() => router.push(tab.href)}>
                {t(tab.label)}
                {tab.href === "/brand/requests" && <> <span className="badge reqBadge">{badge}</span></>}
              </button>
            ))}
          </nav>
          <button type="button" className="language-toggle" lang={lang === "ar" ? "en" : "ar"} aria-label={lang === "ar" ? "Switch to English" : "التبديل للعربية"} onClick={switchLang}>
            {lang === "ar" ? "English" : "العربية"}
          </button>
          <Link className="who" href="/?choose=1" title={lang === "ar" ? "غيّر الجهة" : "Switch side"} style={{ textDecoration: "none" }}>
            <span>{userName}</span>
            <div className="avatar" aria-hidden="true">{userName[0]}</div>
          </Link>
        </div>
      </header>
      <nav className="tabbar" aria-label={t("Main")}>
        {TABS.map((tab) => (
          <button key={tab.href} aria-current={tab.match(path) ? "page" : undefined} onClick={() => router.push(tab.href)}>
            <span aria-hidden="true">{tab.icon}</span>
            {t(tab.label)}
            {tab.href === "/brand/requests" && <> <i className="badge reqBadge">{badge}</i></>}
          </button>
        ))}
      </nav>
    </>
  );
}
