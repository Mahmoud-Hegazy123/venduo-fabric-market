import Link from "next/link";
import { SupplierForm } from "@/components/venduo/SupplierForm";
import { getT } from "@/server/i18n";

export default async function NewSupplierPage() {
  const { t } = await getT();
  return (
    <div className="page">
      <nav className="crumbs"><Link href="/venduo/suppliers">{t("suppliers.title")}</Link>›<span>{t("suppliers.add")}</span></nav>
      <h1>{t("suppliers.add")}</h1>
      <div className="panel"><SupplierForm /></div>
    </div>
  );
}
