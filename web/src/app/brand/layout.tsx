import { redirect } from "next/navigation";
import { ShopHeader } from "@/components/shop/ShopHeader";
import { ShopProvider, type Purchase } from "@/components/shop/ShopProvider";
import { Tray } from "@/components/shop/Tray";
import { getCurrentUser } from "@/server/current-user";
import { getLang } from "@/server/i18n";
import { getCatalogSnapshot } from "@/server/services/catalog-snapshot";
import { listCollections, purchaseHistory, savedMap } from "@/server/services/library";
import { brandOpenCount } from "@/server/services/requests";

/** Brand screens: the prototype's catalog experience, backed by the API. */
export default async function BrandLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (user?.role !== "brand" || !user.brandExternalId) redirect("/");
  const lang = await getLang();
  const [catalog, saved, collections, history, open] = await Promise.all([
    getCatalogSnapshot(),
    savedMap(user.brandExternalId),
    listCollections(user.brandExternalId),
    purchaseHistory(user.brandExternalId),
    brandOpenCount(user.brandExternalId),
  ]);
  const bought: Record<number, Purchase> = {};
  for (const [fabricId, p] of history) bought[fabricId] = { requestId: p.requestId, date: p.date.toISOString(), quantity: p.quantity, colorId: p.colorId };
  const userName = lang === "ar" ? `${user.displayNameAr} · ${user.brandNameAr}` : `${user.displayName} · ${user.brandName}`;

  return (
    <ShopProvider lang={lang} catalog={catalog} initialSaved={saved} initialCollections={collections.map(({ id, name }) => ({ id, name }))} bought={bought}>
      <ShopHeader openRequests={open} userName={userName} />
      <main className="wrap">{children}</main>
      <Tray />
    </ShopProvider>
  );
}
