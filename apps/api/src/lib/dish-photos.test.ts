import assert from "node:assert/strict";
import test from "node:test";
import { detectPhoto, stripPhotoMetadata } from "./dish-photos.js";

const JPEG = { mimeType: "image/jpeg", ext: "jpg" } as const;
const PNG = { mimeType: "image/png", ext: "png" } as const;

function segment(marker: number, body: Buffer) {
  const header = Buffer.from([0xff, marker, 0, 0]);
  header.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([header, body]);
}

/** An EXIF block (little-endian) with an orientation tag and a GPS pointer, plus text that stands for place data. */
function exif(orientation: number) {
  const tiff = Buffer.alloc(38);
  tiff.write("II", 0, "latin1");
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(2, 8);
  tiff.writeUInt16LE(0x0112, 10);
  tiff.writeUInt16LE(3, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt16LE(orientation, 18);
  tiff.writeUInt16LE(0x8825, 22); // GPS IFD pointer
  tiff.writeUInt16LE(4, 24);
  tiff.writeUInt32LE(1, 26);
  tiff.writeUInt32LE(0, 30);
  return Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff, Buffer.from("GPS 28.6139N 77.2090E", "latin1")]);
}

const jfif = segment(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1"));
const quant = segment(0xdb, Buffer.alloc(65, 1));
const scan = Buffer.concat([segment(0xda, Buffer.alloc(10, 2)), Buffer.from([1, 2, 3, 0xff, 0xd9])]);

function jpeg(...parts: Buffer[]) {
  return Buffer.concat([Buffer.from([0xff, 0xd8]), ...parts, scan]);
}

test("detectPhoto goes by the bytes", () => {
  assert.deepEqual(detectPhoto(jpeg(jfif)), JPEG);
  assert.deepEqual(detectPhoto(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), PNG);
  assert.equal(detectPhoto(Buffer.from("GIF89a……", "latin1")), null);
  assert.equal(detectPhoto(Buffer.from("%PDF-1.7")), null);
});

test("JPEG: EXIF, XMP and comments go, the image stays", () => {
  const photo = jpeg(jfif, segment(0xe1, exif(1)), segment(0xfe, Buffer.from("taken at home")), quant);
  const stripped = stripPhotoMetadata(photo, JPEG)!;
  assert.ok(stripped);
  assert.equal(stripped.includes(Buffer.from("GPS")), false);
  assert.equal(stripped.includes(Buffer.from("taken at home")), false);
  assert.deepEqual(stripped, jpeg(jfif, quant));
});

test("JPEG: a sideways photo keeps only its orientation", () => {
  const stripped = stripPhotoMetadata(jpeg(jfif, segment(0xe1, exif(6)), quant), JPEG)!;
  assert.equal(stripped.includes(Buffer.from("GPS")), false);
  // SOI, the JFIF header, then the new EXIF block with orientation 6.
  assert.deepEqual(stripped.subarray(0, 2 + jfif.length), Buffer.concat([Buffer.from([0xff, 0xd8]), jfif]));
  const app1 = stripped.subarray(2 + jfif.length);
  assert.equal(app1[1], 0xe1);
  assert.equal(app1.toString("latin1", 4, 10), "Exif\0\0");
  assert.equal(app1.readUInt16BE(10 + 18), 6);
  assert.ok(stripped.subarray(-5).equals(Buffer.from([1, 2, 3, 0xff, 0xd9])));
});

test("JPEG: cut-off or broken files are refused", () => {
  const photo = jpeg(jfif, quant);
  assert.equal(stripPhotoMetadata(photo.subarray(0, 12), JPEG), null);
  assert.equal(stripPhotoMetadata(Buffer.from([0xff, 0xd8, 0x00, 0x11, 0x22]), JPEG), null);
  // A segment longer than the file.
  assert.equal(stripPhotoMetadata(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x40, 0x00, 1]), JPEG), null);
});

function chunk(type: string, data: Buffer) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  return Buffer.concat([length, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
}

test("PNG: text, EXIF and time chunks go", () => {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = chunk("IHDR", Buffer.alloc(13, 1));
  const idat = chunk("IDAT", Buffer.alloc(20, 3));
  const iend = chunk("IEND", Buffer.alloc(0));
  const photo = Buffer.concat([
    signature,
    ihdr,
    chunk("tEXt", Buffer.from("Location\0Sector 62")),
    chunk("eXIf", exif(1)),
    idat,
    iend,
  ]);
  assert.deepEqual(stripPhotoMetadata(photo, PNG), Buffer.concat([signature, ihdr, idat, iend]));
  assert.equal(stripPhotoMetadata(Buffer.concat([signature, ihdr, idat]), PNG), null);
});
