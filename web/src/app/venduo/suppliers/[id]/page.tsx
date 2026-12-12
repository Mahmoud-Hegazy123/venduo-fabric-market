import Link from "next/link";
import { notFound } from "next/navigation";
import { FabricActiveToggle } from "@/components/venduo/FabricActiveToggle";
import { FabricDeleteButton } from "@/components/venduo/FabricDeleteButton";
import { SupplierForm } from "@/components/venduo/SupplierForm";
import { SupplierTerms } from "@/components/venduo/SupplierTerms";
import { formatDate, formatNumber, loc } from "@/lib/i18n";
import { NotFoundError } from "@/server/errors";
import { getT } from "@/server/i18n";
import { getSupplier } from "@/server/services/catalog";
import { listSupplierFabrics } from "@/server/services/supplier-catalog";

export default async function SupplierPage({ params }: PageProps<"/venduo/suppliers/[id]">) {
  const { t, lang } = await getT();
  const id = Number((await params).id);
  const supplier = await getSupplier(id).catch((e) => {
    if (e instanceof NotFoundError || !Number.isInteger(id)) notFound();
    throw e;
  });
  const fabrics = await listSupplierFabrics(id);
  const { id: _id, createdAt: _c, updatedAt: _u, ...profile } = supplier;

  return (
    <div className="page">
      <nav className="crumbs"><Link href="/venduo/suppliers">{t("suppliers.title")}</Link>›<span>{loc(lang, supplier, "name")}</span></nav>
      <div className="between">
        <div className="scope-head">
          {supplier.logo && <img src={supplier.logo} alt="" style={{ objectFit: "contain", background: "var(--surface)" }} />}
          <div>
            <h1>{loc(lang, supplier, "name")}</h1>
            <p className="meta">{t(`supplierType.${supplier.type}`)} · {loc(lang, supplier, "area")} · {t(`suppliers.managedBy.${supplier.managedBy}`)}</p>
          </div>
        </div>
        <div className="row">
          <Link href={`/brand/fabrics?supplier=${supplier.slug}`} className="btn ghost">{t("suppliers.viewAsBrand")}</Link>
          <Link href={`/venduo/suppliers/${id}/import`} className="btn">{t("suppliers.import")}</Link>
          <Link href={`/venduo/suppliers/${id}/fabrics/new`} className="btn primary">{t("suppliers.addFabric")}</Link>
        </div>
      </div>

      <SupplierTerms
        supplierId={id}
        count={fabrics.length}
        // The unit most of the range is sold in, for the field labels.
        unitLabel={fabrics.filter((f) => f.unit === "m").length > fabrics.length / 2 ? t("unit.m") : t("unit.kg")}
      />

      <section className="section">
        <h2>{t("suppliers.catalog")} · {t("suppliers.fabrics", { n: fabrics.length })}</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t("fform.ref")}</th><th>{t("common.name")}</th><th>{t("fform.category")}</th><th>{t("fform.gsm")}</th>
                <th>{t("card.from")}</th><th>{t("fform.moq")}</th><th>{t("fform.supply")}</th><th>{t("ops.col.updated")}</th><th />
              </tr>
            </thead>
            <tbody>
              {fabrics.map((f) => {
                const unit = f.unit === "roll" ? t("fform.unitRoll") : t(f.unit === "kg" ? "unit.kg" : "unit.m");
                return (
                  <tr key={f.id} className={f.isActive ? "" : "dim"}>
                    <td className="ltr">{f.supplierRef}</td>
                    <td>
                      <Link href={`/venduo/fabrics/${f.id}`}>{loc(lang, f, "name")}</Link>
                      {!f.isActive && <span className="pill" style={{ marginInlineStart: 8 }}>{t("fform.hidden")}</span>}
                    </td>
                    <td>{f.fabricType ? loc(lang, f.fabricType, "name") : "—"}</td>
                    <td className="num">{f.gsm ?? "—"}</td>
                    <td className="num">{f.fromPrice == null ? t("card.askPrice") : `${formatNumber(lang, f.fromPrice)} / ${unit}`}</td>
                    <td className="num">{f.moq ? `${formatNumber(lang, f.moq)} ${unit}` : "—"}</td>
                    <td>{f.repeatSupply && <span className={`pill ${f.repeatSupply}`}>{t(`supply.${f.repeatSupply}`)}</span>}</td>
                    <td className="meta">{formatDate(lang, f.catalogUpdatedAt)}</td>
                    <td><div className="row" style={{ flexWrap: "nowrap" }}><Link className="btn small" href={`/venduo/fabrics/${f.id}`}>{t("common.edit")}</Link><FabricActiveToggle fabricId={f.id} isActive={f.isActive} /><FabricDeleteButton fabricId={f.id} name={loc(lang, f, "name")} /></div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <details className="panel">
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>{t("suppliers.profile")}</summary>
        <div style={{ marginTop: 16 }}><SupplierForm supplierId={id} initial={profile} /></div>
      </details>
    </div>
  );
}
