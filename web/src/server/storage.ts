import { randomBytes } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { del, get, put } from "@vercel/blob";
import { AwsClient } from "aws4fetch";
import { ValidationError } from "./errors";

/*
 * Where uploaded files (fabric photos, supplier catalogs) are kept:
 *  1. An S3-compatible bucket when its keys are set (S3_ENDPOINT, S3_REGION, S3_BUCKET,
 *     S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY): Backblaze B2, Cloudflare R2, Supabase Storage… The bucket
 *     stays private: files are served by /api/files, so catalogs stay internal.
 *  2. Vercel Blob when a Blob store is connected (BLOB_STORE_ID through Vercel OIDC, or an older
 *     BLOB_READ_WRITE_TOKEN). Files stored there before the move to the bucket are still read from it.
 *  3. Off Vercel, without either, .uploads/ on disk, for running the app on a laptop.
 * Every one of them is reached through /api/files/<name>, so a stored URL survives a move between them
 * as long as the file keeps its name.
 */

export function storageConfigured() {
  return bucketConnected() || blobConnected() || !process.env.VERCEL;
}

const blobConnected = () => !!(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
const bucketConnected = () => !!(process.env.S3_ENDPOINT && process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY);

let client: AwsClient | null = null;
// The region is part of the signature: B2's is in its endpoint (us-west-004), R2 takes "auto".
const bucket = () => (client ??= new AwsClient({ accessKeyId: process.env.S3_ACCESS_KEY_ID!, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!, service: "s3", region: process.env.S3_REGION || "auto" }));
/** A file's address in the bucket (path style, which every S3-compatible store accepts). */
export const bucketUrl = (name: string) =>
  `${process.env.S3_ENDPOINT!.replace(/\/+$/, "")}/${process.env.S3_BUCKET}/${name.split("/").map(encodeURIComponent).join("/")}`;

/** Writes a file to the bucket under exactly this name (also used to copy files over from Blob). */
export async function putInBucket(name: string, data: Uint8Array, contentType: string) {
  // Signed first, then sent with the bytes themselves: S3 stores want the length up front, not a stream.
  const signed = await bucket().sign(bucketUrl(name), { method: "PUT", body: data as BodyInit, headers: { "content-type": contentType } });
  const res = await fetch(signed.url, { method: "PUT", headers: signed.headers, body: data as BodyInit });
  if (!res.ok) throw new Error(`File storage refused the upload: ${res.status} ${(await res.text()).slice(0, 200)}`);
}

/** Whether the bucket already has this file. */
export async function inBucket(name: string) {
  return (await bucket().fetch(bucketUrl(name), { method: "HEAD" }).catch(() => null))?.ok ?? false;
}

/** A random part in the name, like Blob's, so a stored file never changes under its URL. */
function withSuffix(name: string) {
  const ext = path.extname(name);
  const suffix = randomBytes(8).toString("base64url");
  return ext ? `${name.slice(0, -ext.length)}-${suffix}${ext}` : `${name}-${suffix}`;
}

export const LOCAL_DIR = path.join(process.cwd(), ".uploads");

/** Saves a file and returns its public URL. */
export async function saveFile(name: string, data: Buffer, contentType: string): Promise<string> {
  if (bucketConnected()) {
    const stored = withSuffix(name);
    await putInBucket(stored, data, contentType);
    return `/api/files/${stored}`;
  }
  if (blobConnected()) {
    // Public stores give a direct URL; private stores (Vercel's default now) are served by /api/files.
    try {
      return (await put(name, data, { access: "public", contentType, addRandomSuffix: true })).url;
    } catch (err) {
      if (!/private/i.test(String(err))) throw err;
      const blob = await put(name, data, { access: "private", contentType, addRandomSuffix: true });
      return `/api/files/${blob.pathname}`;
    }
  }
  if (process.env.VERCEL) throw new ValidationError("File storage is not set up yet: add the S3_* bucket keys to the project in Vercel.");
  const file = path.join(LOCAL_DIR, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  return `/api/files/${name}`;
}

/** A stored file's bytes for /api/files: from the bucket, then the Blob store (older files), or from .uploads/ off Vercel. */
export async function readFile(name: string): Promise<{ body: ReadableStream<Uint8Array> | Uint8Array; type: string } | null> {
  if (bucketConnected()) {
    const res = await bucket().fetch(bucketUrl(name)).catch(() => null);
    if (res?.ok && res.body) return { body: res.body, type: res.headers.get("content-type") ?? "application/octet-stream" };
    if (!blobConnected()) return null;
  }
  if (blobConnected()) {
    const res = await get(name, { access: "private" }).catch(() => null);
    return res && res.statusCode === 200 ? { body: res.stream, type: res.blob.contentType } : null;
  }
  const file = path.resolve(LOCAL_DIR, name);
  if (!file.startsWith(LOCAL_DIR + path.sep)) return null;
  const { readFile: read } = await import("node:fs/promises");
  const data = await read(file).catch(() => null);
  const types: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".pdf": "application/pdf" };
  return data ? { body: new Uint8Array(data), type: types[path.extname(file).toLowerCase()] ?? "application/octet-stream" } : null;
}

/** The stored name behind a URL from `saveFile`, or null for a public Blob URL. */
const storedName = (url: string) => (url.startsWith("/api/files/") ? url.slice("/api/files/".length) : null);

/** A stored file's bytes, by the URL `saveFile` returned. */
export async function readStored(url: string): Promise<Buffer> {
  const name = storedName(url);
  if (!name) return Buffer.from(await (await fetch(url)).arrayBuffer());
  const file = await readFile(name);
  if (!file) throw new ValidationError("A stored file is missing");
  return file.body instanceof Uint8Array ? Buffer.from(file.body) : Buffer.from(await new Response(file.body).arrayBuffer());
}

/** Deletes a stored file, by the URL `saveFile` returned. Failing to delete is not an error. */
export async function deleteStored(url: string) {
  const name = storedName(url);
  if (bucketConnected() && name) await bucket().fetch(bucketUrl(name), { method: "DELETE" }).catch(() => undefined);
  if (blobConnected()) await del(name ? name : url).catch(() => undefined);
  else if (name) await rm(path.resolve(LOCAL_DIR, name), { force: true }).catch(() => undefined);
}
