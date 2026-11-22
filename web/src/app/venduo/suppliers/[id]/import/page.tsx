import Link from "next/link";
import { ImportPanel } from "@/components/venduo/ImportPanel";
import { loc } from "@/lib/i18n";
import { getT } from "@/server/i18n";
import { getSupplier } from "@/server/services/catalog";

export default async function ImportPage({ params }: PageProps<"/venduo/suppliers/[id]/import">) {
  const { t, lang } = await getT();
  const supplier = await getSupplier(Number((await params).id));
  return (
    <div className="page">
      <nav className="crumbs">
        <Link href="/venduo/suppliers">{t("suppliers.title")}</Link>›
        <Link href={`/venduo/suppliers/${supplier.id}`}>{loc(lang, supplier, "name")}</Link>›
        <span>{t("suppliers.import")}</span>
      </nav>
      <h1>{t("import.title")} · {loc(lang, supplier, "name")}</h1>
      <ImportPanel supplierId={supplier.id} />
    </div>
  );
}
