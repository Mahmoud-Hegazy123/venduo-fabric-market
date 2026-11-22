import Link from "next/link";
import { FabricForm } from "@/components/venduo/FabricForm";
import { loc } from "@/lib/i18n";
import { getT } from "@/server/i18n";
import { getSupplier, listCategoriesWithFilters, listColors, listCompositions, listGarments } from "@/server/services/catalog";

export default async function NewFabricPage({ params }: PageProps<"/venduo/suppliers/[id]/fabrics/new">) {
  const { t, lang } = await getT();
  const supplier = await getSupplier(Number((await params).id));
  const [categories, colors, garments, compositions] = await Promise.all([listCategoriesWithFilters(), listColors(), listGarments(), listCompositions()]);
  return (
    <div className="page">
      <nav className="crumbs">
        <Link href="/venduo/suppliers">{t("suppliers.title")}</Link>›
        <Link href={`/venduo/suppliers/${supplier.id}`}>{loc(lang, supplier, "name")}</Link>›
        <span>{t("fform.title.new")}</span>
      </nav>
      <h1>{t("fform.title.new")}</h1>
      <FabricForm supplierId={supplier.id} categories={categories} colors={colors} garments={garments} compositions={compositions} />
    </div>
  );
}
