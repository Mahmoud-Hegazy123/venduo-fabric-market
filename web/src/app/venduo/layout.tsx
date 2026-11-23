import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { getCurrentUser } from "@/server/current-user";
import { getT } from "@/server/i18n";
import { newRequestCount } from "@/server/services/requests";

export default async function VenduoLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (user?.role !== "venduo") redirect("/");
  const { t } = await getT();
  const fresh = await newRequestCount();
  return (
    <div className="ops">
      <AppHeader
        user={user}
        home="/venduo/requests"
        nav={[
          { href: "/venduo/requests", label: t("nav.requests"), badge: fresh },
          { href: "/venduo/suppliers", label: t("nav.suppliers"), match: "/venduo/suppliers" },
          { href: "/venduo/api-keys", label: t("nav.apiKeys") },
        ]}
      />
      <main className="wrap">{children}</main>
    </div>
  );
}
