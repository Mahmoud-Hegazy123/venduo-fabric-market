import { FabricView } from "@/components/shop/FabricView";

export default async function FabricPage({ params }: PageProps<"/brand/fabrics/[id]">) {
  return <FabricView id={Number((await params).id)} />;
}
