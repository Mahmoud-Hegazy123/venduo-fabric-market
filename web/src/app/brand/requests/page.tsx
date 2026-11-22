import { RequestsView } from "@/components/shop/RequestsView";
import { requireBrand } from "@/server/current-user";
import { listBrandRequests } from "@/server/services/requests";

export default async function RequestsPage() {
  const user = await requireBrand();
  return <RequestsView requests={await listBrandRequests(user.brandExternalId)} />;
}
