import { redirect } from "next/navigation";
import { RolePicker } from "@/components/RolePicker";
import { getCurrentUser } from "@/server/current-user";

/** Demo entry: choose to act as the brand or the Venduo team. */
export default async function Home({ searchParams }: PageProps<"/">) {
  const user = await getCurrentUser();
  const { choose } = await searchParams;
  if (user && !choose) redirect(user.role === "brand" ? "/brand" : "/venduo/requests");
  return <RolePicker />;
}
