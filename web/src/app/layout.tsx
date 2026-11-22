import type { Metadata } from "next";
import localFont from "next/font/local";
import { I18nProvider } from "@/components/I18nProvider";
import { getLang } from "@/server/i18n";
import "./prototype.css";
import "./ops.css";

const geist = localFont({ src: "./fonts/Geist-Variable.woff2", variable: "--font-geist", weight: "400 700" });

export const metadata: Metadata = {
  title: "Venduo fabrics",
  description: "Fabric marketplace for clothing brands",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} className={geist.variable}>
      <body>
        <I18nProvider lang={lang}>{children}</I18nProvider>
      </body>
    </html>
  );
}
