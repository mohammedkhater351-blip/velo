// File storage on local disk.
//
// The Manus build uploaded to a Forge presign endpoint and served files back
// from /manus-storage/<key> on the Manus platform. Off Manus those URLs 404, so
// every product photo, avatar and complaint photo broke. This keeps the same
// exported API and the same /manus-storage/<key> URL shape, but reads and
// writes a directory on this machine. Set UPLOAD_DIR to move it.

import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

export const UPLOAD_URL_PREFIX = "/manus-storage";

export const UPLOAD_ROOT = resolve(process.env.UPLOAD_DIR ?? join(process.cwd(), "uploads"));

function normalizeKey(relKey: string): string {
  return relKey.replace(/^\/+/, "");
}

function appendHashSuffix(relKey: string): string {
  const hash = randomUUID().replace(/-/g, "").slice(0, 8);
  const lastDot = relKey.lastIndexOf(".");
  if (lastDot === -1) return `${relKey}_${hash}`;
  return `${relKey.slice(0, lastDot)}_${hash}${relKey.slice(lastDot)}`;
}

function absolutePathFor(key: string): string {
  const target = resolve(UPLOAD_ROOT, key);
  if (target !== UPLOAD_ROOT && !target.startsWith(UPLOAD_ROOT + sep)) {
    throw new Error("Storage key escapes the upload directory");
  }
  return target;
}

export async function storagePut(
  relKey: string,
  data: Buffer | Uint8Array | string,
  _contentType = "application/octet-stream",
): Promise<{ key: string; url: string }> {
  const key = appendHashSuffix(normalizeKey(relKey));
  const target = absolutePathFor(key);
  await mkdir(dirname(target), { recursive: true });
  const buffer = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
  await writeFile(target, buffer);
  return { key, url: `${UPLOAD_URL_PREFIX}/${key}` };
}

export async function storageGet(relKey: string): Promise<{ key: string; url: string }> {
  const key = normalizeKey(relKey);
  return { key, url: `${UPLOAD_URL_PREFIX}/${key}` };
}

// Local disk has nothing to sign: the file is served by this same process.
export async function storageGetSignedUrl(relKey: string): Promise<string> {
  const key = normalizeKey(relKey);
  return `${UPLOAD_URL_PREFIX}/${key}`;
}
