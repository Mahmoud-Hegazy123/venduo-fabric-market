import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { del, get, put } from "@vercel/blob";
import { ValidationError } from "./errors";

/*
 * Where uploaded files (fabric photos) are kept: Vercel Blob when a Blob store is connected to the
 * project (BLOB_STORE_ID, signed in through Vercel OIDC, or an older BLOB_READ_WRITE_TOKEN). Off Vercel, without a token, files go to
 * .uploads/ and are served by /api/files, for running the app on a laptop.
 */

export function storageConfigured() {
  return blobConnected() || !process.env.VERCEL;
}

const blobConnected = () => !!(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);

export const LOCAL_DIR = path.join(process.cwd(), ".uploads");

/** Saves a file and returns its public URL. */
export async function saveFile(name: string, data: Buffer, contentType: string): Promise<string> {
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
  if (process.env.VERCEL) throw new ValidationError("Photo storage is not set up yet: connect a Blob store to the project in Vercel.");
  const file = path.join(LOCAL_DIR, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  return `/api/files/${name}`;
}

/** A stored file's bytes for /api/files: from the private Blob store, or from .uploads/ off Vercel. */
export async function readFile(name: string): Promise<{ body: ReadableStream<Uint8Array> | Uint8Array; type: string } | null> {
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
  if (blobConnected()) await del(name ? name : url).catch(() => undefined);
  else if (name) await rm(path.resolve(LOCAL_DIR, name), { force: true }).catch(() => undefined);
}
