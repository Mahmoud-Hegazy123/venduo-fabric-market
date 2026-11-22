import { cookies } from "next/headers";
import { z } from "zod";
import { DEMO_USERS } from "@/server/demo-users";
import { getCurrentUser, ROLE_COOKIE } from "@/server/current-user";
import { handle, parseBody } from "@/server/http";

/** Demo session: pick to act as the brand or the Venduo team. Replaced by Venduo platform auth later. */

export const GET = handle(async () => ({ user: await getCurrentUser() }));

export const POST = handle(async (req: Request) => {
  const { role } = await parseBody(req, z.object({ role: z.enum(["brand", "venduo"]) }));
  (await cookies()).set(ROLE_COOKIE, role, { path: "/", sameSite: "lax", httpOnly: true });
  return { user: DEMO_USERS[role] };
});

export const DELETE = handle(async () => {
  (await cookies()).delete(ROLE_COOKIE);
});
