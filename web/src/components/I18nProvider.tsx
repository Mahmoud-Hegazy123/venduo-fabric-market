"use client";

import { createContext, useContext, useMemo } from "react";
import { translate, type Lang, type MessageKey } from "@/lib/i18n";

const I18nContext = createContext<Lang>("ar");

export function I18nProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return <I18nContext.Provider value={lang}>{children}</I18nContext.Provider>;
}

/** Translator for client components. */
export function useI18n() {
  const lang = useContext(I18nContext);
  return useMemo(
    () => ({ lang, t: (key: MessageKey, vars?: Record<string, string | number>) => translate(lang, key, vars) }),
    [lang],
  );
}
