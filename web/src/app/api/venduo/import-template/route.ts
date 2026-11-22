import { requireVenduo } from "@/server/current-user";
import { buildTemplate } from "@/server/services/catalog-import";
import { handle } from "@/server/http";

/** Downloads the Excel template for catalog upload. */
export const GET = handle(async () => {
  await requireVenduo();
  const file = await buildTemplate();
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="venduo-catalog-template.xlsx"',
    },
  });
});
