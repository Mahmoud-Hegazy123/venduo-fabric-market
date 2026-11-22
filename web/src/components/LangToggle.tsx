"use client";

import { useRouter } from "next/navigation";
import { LANG_COOKIE } from "@/lib/i18n";
import { useI18n } from "./I18nProvider";

export function LangToggle() {
  const { lang, t } = useI18n();
  const router = useRouter();
  return (
    <button
      className="btn small"
      onClick={() => {
        document.cookie = `${LANG_COOKIE}=${lang === "ar" ? "en" : "ar"}; path=/; max-age=31536000; samesite=lax`;
        router.refresh();
      }}
    >
      {t("lang.switch")}
    </button>
  );
}
