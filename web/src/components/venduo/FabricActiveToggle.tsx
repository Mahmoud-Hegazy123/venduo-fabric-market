"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { useI18n } from "../I18nProvider";

export function FabricActiveToggle({ fabricId, isActive }: { fabricId: number; isActive: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn small"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await api(`/api/venduo/fabrics/${fabricId}`, { method: "PATCH", body: { isActive: !isActive } });
        router.refresh();
        setBusy(false);
      }}
    >
      {isActive ? t("fform.hide") : t("fform.show")}
    </button>
  );
}
