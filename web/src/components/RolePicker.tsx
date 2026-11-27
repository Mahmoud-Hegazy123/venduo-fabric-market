"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";
import type { Role } from "@/server/demo-users";
import { LangToggle } from "./LangToggle";
import { useI18n } from "./I18nProvider";

export function RolePicker() {
  const { t } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState<Role | null>(null);

  async function choose(role: Role) {
    setBusy(role);
    await api("/api/session", { body: { role } });
    router.push(role === "brand" ? "/brand" : "/venduo/requests");
    router.refresh();
  }

  return (
    <div className="ops">
      <main className="picker">
        <div className="picker-inner">
          <div className="stack">
            <div className="logo">venduo<span>.fabrics</span></div>
            <h1>{t("role.title")}</h1>
            <p className="muted">{t("role.subtitle")}</p>
          </div>
          <div className="picker-options">
            {(["brand", "venduo"] as const).map((role) => (
              <button key={role} className="picker-option" onClick={() => choose(role)} disabled={busy !== null}>
                <span className="big">{t(role === "brand" ? "role.brand" : "role.venduo")}</span>
                <span className="muted">{t(role === "brand" ? "role.brandDesc" : "role.venduoDesc")}</span>
              </button>
            ))}
          </div>
          <div><LangToggle /></div>
        </div>
      </main>
    </div>
  );
}
