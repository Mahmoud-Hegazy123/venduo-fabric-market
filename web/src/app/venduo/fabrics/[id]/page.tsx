import Link from "next/link";
import { FabricDeleteButton } from "@/components/venduo/FabricDeleteButton";
import { notFound } from "next/navigation";
import { FabricForm } from "@/components/venduo/FabricForm";
import { FabricPhotos } from "@/components/venduo/FabricPhotos";
import { loc } from "@/lib/i18n";
import { NotFoundError } from "@/server/errors";
import { getT } from "@/server/i18n";
import { formLists, getSupplier } from "@/server/services/catalog";
import { listFabricMedia } from "@/server/services/fabric-media";
import { getFabricForEdit } from "@/server/services/supplier-catalog";

export default async function EditFabricPage({ params }: PageProps<"/venduo/fabrics/[id]">) {
  const { t, lang } = await getT();
  const id = Number((await params).id);
  const fabric = await getFabricForEdit(id).catch((e) => {
    if (e instanceof NotFoundError || !Number.isInteger(id)) notFound();
    throw e;
  });
  const [supplier, lists, media] = await Promise.all([getSupplier(fabric.supplierId), formLists(), listFabricMedia(id)]);
  return (
    <div className="page">
      <nav className="crumbs">
        <Link href="/venduo/suppliers">{t("suppliers.title")}</Link>›
        <Link href={`/venduo/suppliers/${supplier.id}`}>{loc(lang, supplier, "name")}</Link>›
        <span>{loc(lang, fabric.input, "name")}</span>
      </nav>
      <div className="between">
        <h1>{t("fform.title.edit")}</h1>
        <span className="row">
          {fabric.input.isActive && <Link className="btn ghost" href={`/brand/fabrics/${id}`}>{t("suppliers.viewAsBrand")}</Link>}
          <FabricDeleteButton fabricId={id} name={loc(lang, fabric.input, "name")} afterDelete={`/venduo/suppliers/${supplier.id}`} />
        </span>
      </div>
      <FabricPhotos
        fabricId={id}
        initial={media.map(({ id: mediaId, url, kind, colorKey, source }) => ({ id: mediaId, url, kind, colorKey, source }))}
        colors={lists.colors.filter((c) => fabric.input.colorKeys.includes(c.key))}
      />
      <FabricForm supplierId={supplier.id} fabricId={id} initial={fabric.input} lists={lists} />
    </div>
  );
}
