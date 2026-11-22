import { ResultsView } from "@/components/shop/ResultsView";

const KEYS = ["category", "supplier", "product", "feel", "q", "finder", "rm"] as const;

export default async function ResultsPage({ searchParams }: PageProps<"/brand/fabrics">) {
  const sp = await searchParams;
  const params: Record<string, string> = {};
  for (const k of KEYS) {
    const v = sp[k];
    if (typeof v === "string" && v) params[k] = v;
  }
  // A new scope starts with fresh filters, as in the prototype.
  return <ResultsView key={JSON.stringify(params)} params={params} />;
}
