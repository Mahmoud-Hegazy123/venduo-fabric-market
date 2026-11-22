import { count, eq } from "drizzle-orm";
import Link from "next/link";
import { db, schema } from "@/db";
import { loc } from "@/lib/i18n";
import { getT } from "@/server/i18n";
import { listSuppliers } from "@/server/services/catalog";

export default async function SuppliersPage() {
  const { t, lang } = await getT();
  const [suppliers, counts] = await Promise.all([
    listSuppliers({ includeInactive: true }),
    db.select({ supplierId: schema.fabrics.supplierId, n: count() }).from(schema.fabrics).where(eq(schema.fabrics.isActive, true)).groupBy(schema.fabrics.supplierId),
  ]);
  return (
    <div className="page">
      <div className="between">
        <h1>{t("suppliers.title")}</h1>
        <Link href="/venduo/suppliers/new" className="btn primary">{t("suppliers.add")}</Link>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>{t("common.name")}</th><th>{t("sform.type")}</th><th>{t("common.area")}</th><th>{t("suppliers.catalog")}</th><th>{t("sform.managedBy")}</th></tr>
          </thead>
          <tbody>
            {suppliers.map((s) => (
              <tr key={s.id} className={s.isActive ? "" : "dim"}>
                <td>
                  <Link href={`/venduo/suppliers/${s.id}`}><strong>{loc(lang, s, "name")}</strong></Link>
                  {!s.isActive && <span className="pill" style={{ marginInlineStart: 8 }}>{t("suppliers.inactive")}</span>}
                </td>
                <td>{t(`supplierType.${s.type}`)}</td>
                <td>{loc(lang, s, "area")}</td>
                <td>{t("suppliers.fabrics", { n: counts.find((c) => c.supplierId === s.id)?.n ?? 0 })}</td>
                <td><span className="pill">{t(`suppliers.managedBy.${s.managedBy}`)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
