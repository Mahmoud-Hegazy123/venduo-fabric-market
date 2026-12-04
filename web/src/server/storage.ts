import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { put } from "@vercel/blob";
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
    const blob = await put(name, data, { access: "public", contentType, addRandomSuffix: true });
    return blob.url;
  }
  if (process.env.VERCEL) throw new ValidationError("Photo storage is not set up yet: connect a Blob store to the project in Vercel.");
  const file = path.join(LOCAL_DIR, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  return `/api/files/${name}`;
}
