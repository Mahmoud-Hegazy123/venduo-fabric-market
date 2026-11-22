import { cookies } from "next/headers";
import { ForbiddenError } from "./errors";
import { DEMO_USERS, type CurrentUser } from "./demo-users";

export type { CurrentUser, Role } from "./demo-users";

/*
 * Stand-in for authentication. The real users and brands live on the main Venduo platform;
 * when this feature is connected to it, only this file needs to change.
 */

export const ROLE_COOKIE = "venduo-role";

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const role = (await cookies()).get(ROLE_COOKIE)?.value;
  return role === "brand" || role === "venduo" ? DEMO_USERS[role] : null;
}

export async function requireBrand() {
  const user = await getCurrentUser();
  if (user?.role !== "brand" || !user.brandExternalId) throw new ForbiddenError("Brand account required");
  return user as CurrentUser & { brandExternalId: string };
}

export async function requireVenduo() {
  const user = await getCurrentUser();
  if (user?.role !== "venduo") throw new ForbiddenError("Venduo team account required");
  return user;
}
