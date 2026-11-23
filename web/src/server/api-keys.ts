import { createHash, randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CurrentUser } from "./current-user";
import { AppError, NotFoundError } from "./errors";

/*
 * API keys for other systems (e.g. the development center). Keys look like `vfk_live_…` or
 * `vfk_test_…`; only their SHA-256 hash is stored. Test keys read a fixed demo catalog, live keys
 * read the real one.
 */

const { apiKeys } = schema;
export type ApiKeyMode = "test" | "live";

const hash = (key: string) => createHash("sha256").update(key).digest("hex");

export async function createApiKey(user: CurrentUser, name: string, mode: ApiKeyMode) {
  const key = `vfk_${mode}_${randomBytes(24).toString("base64url")}`;
  const [row] = await db
    .insert(apiKeys)
    .values({ name: name.trim(), mode, prefix: key.slice(0, 13), hash: hash(key), createdByExternalId: user.userExternalId })
    .returning({ id: apiKeys.id, name: apiKeys.name, mode: apiKeys.mode, prefix: apiKeys.prefix, createdAt: apiKeys.createdAt });
  // The only time the full key is available.
  return { ...row, key };
}

export function listApiKeys() {
  return db
    .select({ id: apiKeys.id, name: apiKeys.name, mode: apiKeys.mode, prefix: apiKeys.prefix, lastUsedAt: apiKeys.lastUsedAt, revokedAt: apiKeys.revokedAt, createdAt: apiKeys.createdAt })
    .from(apiKeys)
    .orderBy(desc(apiKeys.createdAt));
}

export async function revokeApiKey(id: number) {
  const [row] = await db.update(apiKeys).set({ revokedAt: new Date() }).where(eq(apiKeys.id, id)).returning({ id: apiKeys.id });
  if (!row) throw new NotFoundError("API key");
}

export class UnauthorizedError extends AppError {
  constructor(message: string) {
    super(message, 401, "unauthorized");
  }
}

/** Reads the key from `Authorization: Bearer …` or `X-API-Key`, and returns its mode. */
export async function requireApiKey(req: Request): Promise<{ id: number; mode: ApiKeyMode }> {
  const auth = req.headers.get("authorization");
  const key = auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : req.headers.get("x-api-key")?.trim();
  if (!key) throw new UnauthorizedError("Send your API key in the Authorization header: Bearer <key>");
  const [row] = await db.select({ id: apiKeys.id, mode: apiKeys.mode, revokedAt: apiKeys.revokedAt }).from(apiKeys).where(eq(apiKeys.hash, hash(key)));
  if (!row || row.revokedAt) throw new UnauthorizedError("Invalid or revoked API key");
  // Fire and forget: record usage without slowing the response.
  void db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, row.id)).catch(() => {});
  return { id: row.id, mode: row.mode };
}
