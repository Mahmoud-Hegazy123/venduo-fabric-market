import { cookies } from "next/headers";
import { LANG_COOKIE, translate, type Lang, type MessageKey } from "@/lib/i18n";

export async function getLang(): Promise<Lang> {
  return (await cookies()).get(LANG_COOKIE)?.value === "en" ? "en" : "ar";
}

/** Translator for server components. */
export async function getT() {
  const lang = await getLang();
  return { lang, t: (key: MessageKey, vars?: Record<string, string | number>) => translate(lang, key, vars) };
}
