import fs from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

// Files live in Neon buckets, set up by the AWS_* variables. Without those, they stay on this disk.
const Bucket = "documents";
const s3 = process.env.AWS_ENDPOINT_URL_S3 ? new S3Client({ forcePathStyle: true }) : null;

export function privateStorageRoot(): string {
  return (
    process.env.PRIVATE_STORAGE_DIR ??
    path.join(process.cwd(), "storage", "private")
  );
}

function resolveUnder(rootDir: string, storageKey: string): string {
  const root = path.resolve(rootDir);
  const resolved = path.resolve(root, storageKey);
  if (!resolved.startsWith(root + path.sep) && resolved !== root) {
    throw new Error("Invalid storage key");
  }
  return resolved;
}

export function resolvePrivatePath(storageKey: string): string {
  return resolveUnder(privateStorageRoot(), storageKey);
}

export async function ensurePrivateStorage(): Promise<void> {
  await fs.mkdir(privateStorageRoot(), { recursive: true });
}

export async function writePrivateFile(
  storageKey: string,
  contents: string | Buffer,
): Promise<void> {
  if (s3) {
    await s3.send(new PutObjectCommand({ Bucket, Key: storageKey, Body: contents }));
    return;
  }
  await ensurePrivateStorage();
  const fullPath = resolvePrivatePath(storageKey);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, contents);
}

export async function deletePrivateFile(storageKey: string): Promise<void> {
  if (s3) {
    await s3.send(new DeleteObjectCommand({ Bucket, Key: storageKey }));
    return;
  }
  await fs.rm(resolvePrivatePath(storageKey), { force: true });
}

export async function readPrivateFile(storageKey: string): Promise<Buffer> {
  if (s3) {
    const { Body } = await s3.send(new GetObjectCommand({ Bucket, Key: storageKey }));
    return Buffer.from(await Body!.transformToByteArray());
  }
  const fullPath = resolvePrivatePath(storageKey);
  return fs.readFile(fullPath);
}

// Public files, such as dish photos: anyone with the link can open them. In Neon they are in the
// `media` bucket (public_read), served straight from the bucket. On this disk the API serves them.
const PublicBucket = "media";

/** True when public files are on this disk, so the API must serve them itself (see app.ts). */
export const publicFilesOnDisk = !s3;

export function publicStorageRoot(): string {
  return process.env.PUBLIC_STORAGE_DIR ?? path.join(process.cwd(), "storage", "public");
}

/** The path the API serves public files under when they are on this disk. */
export const LOCAL_MEDIA_PATH = "/v1/media";

/**
 * Stores a public file. Keys are never reused (each upload gets a new one), so browsers, phones and any
 * CDN may keep a copy for a year.
 */
export async function writePublicFile(storageKey: string, contents: Buffer, contentType: string): Promise<void> {
  if (s3) {
    await s3.send(
      new PutObjectCommand({
        Bucket: PublicBucket,
        Key: storageKey,
        Body: contents,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
      }),
    );
    return;
  }
  const fullPath = resolveUnder(publicStorageRoot(), storageKey);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, contents);
}

export async function deletePublicFile(storageKey: string): Promise<void> {
  if (s3) {
    await s3.send(new DeleteObjectCommand({ Bucket: PublicBucket, Key: storageKey }));
    return;
  }
  await fs.rm(resolveUnder(publicStorageRoot(), storageKey), { force: true });
}

/**
 * Where apps load a public file from. `apiOrigin` (e.g. http://192.168.1.5:4000) is only used when the
 * files are on this disk, so phones on the same network can reach them.
 */
export function publicFileUrl(storageKey: string, apiOrigin: string): string {
  const key = storageKey.split("/").map(encodeURIComponent).join("/");
  if (s3) return `${process.env.AWS_ENDPOINT_URL_S3!.replace(/\/+$/, "")}/${PublicBucket}/${key}`;
  return `${apiOrigin}${LOCAL_MEDIA_PATH}/${key}`;
}
