import Link from "next/link";
import { notFound } from "next/navigation";
import { FabricForm } from "@/components/venduo/FabricForm";
import { loc } from "@/lib/i18n";
import { NotFoundError } from "@/server/errors";
import { getT } from "@/server/i18n";
import { getSupplier, listCategoriesWithFilters, listColors, listCompositions, listGarments } from "@/server/services/catalog";
import { getFabricForEdit } from "@/server/services/supplier-catalog";

export default async function EditFabricPage({ params }: PageProps<"/venduo/fabrics/[id]">) {
  const { t, lang } = await getT();
  const id = Number((await params).id);
  const fabric = await getFabricForEdit(id).catch((e) => {
    if (e instanceof NotFoundError || !Number.isInteger(id)) notFound();
    throw e;
  });
  const [supplier, categories, colors, garments, compositions] = await Promise.all([getSupplier(fabric.supplierId), listCategoriesWithFilters(), listColors(), listGarments(), listCompositions()]);
  return (
    <div className="page">
      <nav className="crumbs">
        <Link href="/venduo/suppliers">{t("suppliers.title")}</Link>›
        <Link href={`/venduo/suppliers/${supplier.id}`}>{loc(lang, supplier, "name")}</Link>›
        <span>{loc(lang, fabric.input, "name")}</span>
      </nav>
      <div className="between">
        <h1>{t("fform.title.edit")}</h1>
        {fabric.input.isActive && <Link className="btn ghost" href={`/brand/fabrics/${id}`}>{t("suppliers.viewAsBrand")}</Link>}
      </div>
      <FabricForm supplierId={supplier.id} fabricId={id} initial={fabric.input} categories={categories} colors={colors} garments={garments} compositions={compositions} />
    </div>
  );
}
