"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { useI18n } from "../I18nProvider";

/** Deletes a fabric after asking; the server refuses when brands have requested it. */
export function FabricDeleteButton({ fabricId, name, afterDelete }: { fabricId: number; name: string; afterDelete?: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn ghost small danger"
      disabled={busy}
      onClick={async () => {
        if (!window.confirm(t("fform.deleteConfirm").replace("{name}", name))) return;
        setBusy(true);
        try {
          await api(`/api/venduo/fabrics/${fabricId}`, { method: "DELETE" });
          if (afterDelete) router.push(afterDelete);
          router.refresh();
        } catch (err) {
          window.alert(err instanceof ApiError ? err.message : t("common.error"));
        }
        setBusy(false);
      }}
    >
      {t("fform.delete")}
    </button>
  );
}
