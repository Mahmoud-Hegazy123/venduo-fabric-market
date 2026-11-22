import Link from "next/link";
import type { CurrentUser } from "@/server/demo-users";
import { getT } from "@/server/i18n";
import { LangToggle } from "./LangToggle";
import { NavLinks, type NavItem } from "./NavLinks";

export async function AppHeader({ user, nav, home }: { user: CurrentUser; nav: NavItem[]; home: string }) {
  const { t, lang } = await getT();
  const name = lang === "ar"
    ? [user.displayNameAr, user.brandNameAr].filter(Boolean).join(" · ")
    : [user.displayName, user.brandName].filter(Boolean).join(" · ");
  return (
    <header className="top">
      <div className="wrap">
        <Link href={home} className="logo">
          venduo<span>.fabrics</span>
        </Link>
        <NavLinks items={nav} />
        <LangToggle />
        <Link href="/?choose=1" className="who" title={t("role.switch")}>
          <span className="name">{name}</span>
          <span className="avatar">{name[0].toUpperCase()}</span>
        </Link>
      </div>
    </header>
  );
}
