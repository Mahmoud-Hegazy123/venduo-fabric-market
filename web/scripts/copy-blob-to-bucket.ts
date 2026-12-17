/*
 * Copies every file from the Vercel Blob store to the S3-compatible bucket under the same name, so the stored
 * /api/files/<name> URLs keep working. Files already in the bucket are skipped, so it can be run again after a
 * stop. Public Blob URLs saved in the database (from the first photos) are rewritten to /api/files/.
 *
 * Needs, in the environment: the Blob credentials (BLOB_READ_WRITE_TOKEN, or BLOB_STORE_ID with a
 * VERCEL_OIDC_TOKEN from `vercel env pull`), the S3_* bucket keys (see src/server/storage.ts) and DATABASE_URL.
 *   npx tsx --tsconfig tsconfig.json scripts/copy-blob-to-bucket.ts [--dry-run]
 */
import { get, list } from "@vercel/blob";
import { Client } from "pg";
import { inBucket, putInBucket } from "@/server/storage";

const dryRun = process.argv.includes("--dry-run");

async function main() {
  for (const k of ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "DATABASE_URL"]) {
    if (!process.env[k]) throw new Error(`${k} is missing`);
  }

  let cursor: string | undefined;
  let copied = 0, skipped = 0, failed = 0;
  const publicUrls: string[] = [];
  do {
    const page = await list({ cursor, limit: 1000 });
    for (const b of page.blobs) {
      if (b.url.includes(".public.blob.")) publicUrls.push(b.url);
      if (await inBucket(b.pathname)) { skipped++; continue; }
      if (dryRun) { copied++; continue; }
      try {
        const access = b.url.includes(".public.blob.") ? "public" : "private";
        const res = await get(b.pathname, { access });
        if (!res || res.statusCode !== 200) throw new Error(`status ${res?.statusCode}`);
        await putInBucket(b.pathname, new Uint8Array(await new Response(res.stream).arrayBuffer()), res.blob.contentType);
        copied++;
      } catch (err) {
        failed++;
        console.error(`failed: ${b.pathname}: ${err instanceof Error ? err.message : err}`);
      }
      if ((copied + failed) % 50 === 0) console.log(`… ${copied} copied, ${skipped} already there, ${failed} failed`);
    }
    cursor = page.cursor;
  } while (cursor);
  console.log(`${dryRun ? "would copy" : "copied"} ${copied}, already in the bucket ${skipped}, failed ${failed}`);

  // Public Blob URLs in the database become /api/files/<name>, which reads from the bucket.
  if (publicUrls.length) {
    const db = new Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    // Plain columns hold one URL; JSON columns (drafts, import notes) may hold many.
    const cols = await db.query<{ table_name: string; column_name: string; data_type: string }>(
      "select table_name, column_name, data_type from information_schema.columns where table_schema = 'public' and data_type in ('text', 'character varying', 'jsonb')");
    const blobRe = "https://[a-z0-9]+\\.public\\.blob\\.vercel-storage\\.com/";
    for (const { table_name: t, column_name: c, data_type: type } of cols.rows) {
      const json = type === "jsonb";
      const text = json ? `"${c}"::text` : `"${c}"`;
      const replaced = `regexp_replace(${text}, '${blobRe}', '/api/files/', 'g')`;
      const sql = `update "${t}" set "${c}" = ${json ? `${replaced}::jsonb` : replaced} where ${text} ~ '${blobRe}'`;
      if (dryRun) {
        const n = await db.query(`select count(*)::int n from "${t}" where ${text} ~ '${blobRe}'`);
        if (n.rows[0].n) console.log(`would rewrite ${n.rows[0].n} URLs in ${t}.${c}`);
      } else {
        const res = await db.query(sql);
        if (res.rowCount) console.log(`rewrote ${res.rowCount} URLs in ${t}.${c}`);
      }
    }
    await db.end();
  }
  if (failed) process.exitCode = 1;
}

main().catch((err) => { console.error(err); process.exit(1); });
