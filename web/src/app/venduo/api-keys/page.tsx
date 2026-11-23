import { ApiKeysPanel } from "@/components/venduo/ApiKeysPanel";
import { listApiKeys } from "@/server/api-keys";
import { getT } from "@/server/i18n";

export default async function ApiKeysPage() {
  const { t } = await getT();
  const keys = await listApiKeys();
  return (
    <div className="page">
      <div className="between">
        <h1>{t("keys.title")}</h1>
        <a className="btn ghost" href="/developers" target="_blank">{t("keys.docs")}</a>
      </div>
      <p className="muted">{t("keys.intro")}</p>
      <ApiKeysPanel keys={keys} />
    </div>
  );
}
