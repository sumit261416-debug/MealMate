import { randomUUID } from "node:crypto";
import type { Request } from "express";
import { deletePublicFile, publicFileUrl } from "./storage.js";

/**
 * Dish photos: uploaded by kitchen partners, shown to every customer. The apps send a resized JPEG;
 * the API still checks the bytes and strips the photo's metadata, because a phone photo's EXIF data
 * holds where it was taken, and a kitchen's exact location stays private until someone orders.
 */

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export type PhotoKind = { mimeType: "image/jpeg" | "image/png"; ext: "jpg" | "png" };

const JPEG: PhotoKind = { mimeType: "image/jpeg", ext: "jpg" };
const PNG: PhotoKind = { mimeType: "image/png", ext: "png" };
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** What the bytes are, whatever the file name or content type says. */
export function detectPhoto(bytes: Buffer): PhotoKind | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return JPEG;
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return PNG;
  return null;
}

/** The photo without its metadata (place, time, camera, comments), or null if it isn't a whole image. */
export function stripPhotoMetadata(bytes: Buffer, kind: PhotoKind): Buffer | null {
  return kind.ext === "jpg" ? stripJpeg(bytes) : stripPng(bytes);
}

// JPEG markers: APP1 holds EXIF (with GPS) and XMP, APP13 holds IPTC, COM holds comments.
const DROPPED_JPEG_SEGMENTS = new Set([0xe1, 0xed, 0xfe]);

function stripJpeg(bytes: Buffer): Buffer | null {
  const kept: Buffer[] = [bytes.subarray(0, 2)];
  let orientation: number | null = null;
  let i = 2;
  while (i + 1 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    let marker = bytes[i + 1];
    // Fill bytes before a marker.
    while (marker === 0xff && i + 2 < bytes.length) marker = bytes[++i + 1];
    if (marker === 0xda || marker === 0xd9) {
      // Start of the image data (or its end): keep the rest as it is.
      if (orientation && orientation !== 1) {
        // After the JFIF header, if there is one.
        kept.splice(kept[1]?.[1] === 0xe0 ? 2 : 1, 0, orientationSegment(orientation));
      }
      kept.push(bytes.subarray(i));
      return Buffer.concat(kept);
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      kept.push(bytes.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > bytes.length) return null;
    const end = i + 2 + bytes.readUInt16BE(i + 2);
    if (end <= i + 3 || end > bytes.length) return null;
    const segment = bytes.subarray(i, end);
    if (marker === 0xe1) orientation ??= exifOrientation(segment.subarray(4));
    if (!DROPPED_JPEG_SEGMENTS.has(marker)) kept.push(segment);
    i = end;
  }
  return null;
}

/** The EXIF orientation tag (1–8), so a sideways phone photo still shows the right way up. */
function exifOrientation(app1: Buffer): number | null {
  if (app1.length < 14 || app1.toString("latin1", 0, 6) !== "Exif\0\0") return null;
  const tiff = app1.subarray(6);
  const little = tiff.toString("latin1", 0, 2) === "II";
  const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const u32 = (at: number) => (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
  try {
    const ifd = u32(4);
    const count = u16(ifd);
    for (let n = 0; n < count; n++) {
      const entry = ifd + 2 + n * 12;
      if (u16(entry) === 0x0112) {
        const value = u16(entry + 8);
        return value >= 1 && value <= 8 ? value : null;
      }
    }
  } catch {
    // A cut-off EXIF block: no orientation.
  }
  return null;
}

/** A minimal EXIF block holding only the orientation. */
function orientationSegment(orientation: number): Buffer {
  const tiff = Buffer.alloc(26);
  tiff.write("MM", 0, "latin1");
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4); // the first IFD
  tiff.writeUInt16BE(1, 8); // one entry
  tiff.writeUInt16BE(0x0112, 10); // Orientation
  tiff.writeUInt16BE(3, 12); // SHORT
  tiff.writeUInt32BE(1, 14); // one value
  tiff.writeUInt16BE(orientation, 18);
  tiff.writeUInt32BE(0, 22); // no next IFD
  const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const header = Buffer.from([0xff, 0xe1, 0, 0]);
  header.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([header, body]);
}

// PNG chunks with EXIF data, text (which can hold anything) and the time it was made.
const DROPPED_PNG_CHUNKS = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);

function stripPng(bytes: Buffer): Buffer | null {
  const kept: Buffer[] = [bytes.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= bytes.length) {
    const end = i + 12 + bytes.readUInt32BE(i);
    if (end > bytes.length) return null;
    const type = bytes.toString("latin1", i + 4, i + 8);
    if (!DROPPED_PNG_CHUNKS.has(type)) kept.push(bytes.subarray(i, end));
    if (type === "IEND") return Buffer.concat(kept);
    i = end;
  }
  return null;
}

/** A new storage key for each upload of a dish's photo. */
export function dishPhotoKey(menuItemId: string, kind: PhotoKind): string {
  return `dishes/${menuItemId}/${randomUUID()}.${kind.ext}`;
}

/** This API's address as the caller sees it, for photos served from this disk in development. */
export function apiOrigin(req: Request): string {
  return `${req.protocol}://${req.get("host")}`;
}

/** A menu item as the apps get it: the photo's address instead of its storage key. */
export function withImageUrl<T extends { imageKey: string | null }>(
  item: T,
  origin: string,
): Omit<T, "imageKey"> & { imageUrl: string | null } {
  const { imageKey, ...rest } = item;
  return { ...rest, imageUrl: imageKey ? publicFileUrl(imageKey, origin) : null };
}

/** Removes a photo file nothing points at any more. A failure only leaves an unused file, so it is logged. */
export function removeDishPhotoFile(imageKey: string | null): void {
  if (!imageKey) return;
  void deletePublicFile(imageKey).catch((error) => console.error("Orphaned dish photo", imageKey, error));
}
