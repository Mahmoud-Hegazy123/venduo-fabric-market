import Link from "next/link";
import { CatalogPdfImport } from "@/components/venduo/CatalogPdfImport";
import { ImportPanel } from "@/components/venduo/ImportPanel";
import { loc } from "@/lib/i18n";
import { getT } from "@/server/i18n";
import { formLists, getSupplier } from "@/server/services/catalog";
import { geminiConfigured } from "@/server/services/catalog-pdf";

export default async function ImportPage({ params }: PageProps<"/venduo/suppliers/[id]/import">) {
  const { t, lang } = await getT();
  const [supplier, lists] = await Promise.all([getSupplier(Number((await params).id)), formLists()]);
  return (
    <div className="page">
      <nav className="crumbs">
        <Link href="/venduo/suppliers">{t("suppliers.title")}</Link>›
        <Link href={`/venduo/suppliers/${supplier.id}`}>{loc(lang, supplier, "name")}</Link>›
        <span>{t("suppliers.import")}</span>
      </nav>
      <h1>{t("import.title")} · {loc(lang, supplier, "name")}</h1>
      <CatalogPdfImport supplierId={supplier.id} lists={lists} enabled={geminiConfigured()} />
      <ImportPanel supplierId={supplier.id} />
    </div>
  );
}
