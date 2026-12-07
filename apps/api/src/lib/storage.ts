import fs from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

// Files live in a private Neon bucket, set up by the AWS_* variables. Without those, they stay on this disk.
const Bucket = "documents";
const s3 = process.env.AWS_ENDPOINT_URL_S3 ? new S3Client({ forcePathStyle: true }) : null;

export function privateStorageRoot(): string {
  return (
    process.env.PRIVATE_STORAGE_DIR ??
    path.join(process.cwd(), "storage", "private")
  );
}

export function resolvePrivatePath(storageKey: string): string {
  const root = path.resolve(privateStorageRoot());
  const resolved = path.resolve(root, storageKey);
  if (!resolved.startsWith(root + path.sep) && resolved !== root) {
    throw new Error("Invalid storage key");
  }
  return resolved;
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
