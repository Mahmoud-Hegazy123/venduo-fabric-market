import { supplierInput } from "@/lib/catalog-input";
import { requireVenduo } from "@/server/current-user";
import { listSuppliers } from "@/server/services/catalog";
import { createSupplier } from "@/server/services/supplier-catalog";
import { handle, parseBody } from "@/server/http";

export const GET = handle(async () => {
  await requireVenduo();
  return { suppliers: await listSuppliers({ includeInactive: true }) };
});

export const POST = handle(async (req: Request) => {
  const user = await requireVenduo();
  return { supplier: await createSupplier(user, await parseBody(req, supplierInput)) };
});
