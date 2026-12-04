import { deflateSync } from "node:zlib";
import sharp from "sharp";
import { plainPicture } from "./services/images";

/*
 * Pictures for tests, made here by code: a few pixels each, and never a real photograph (house
 * rule 10). The honest ones come from the image library; the hostile ones are put together
 * byte by byte, so that a test says exactly what it hands the server:
 * - a JPEG that carries what a camera hides in one (EXIF with a maker, a place and an embedded
 *   thumbnail; XMP; IPTC; a comment), and is stored on its side with the orientation in EXIF;
 * - a PNG of a few bytes that claims to be enormous, one with text hidden in it, an animated
 *   one, and an animated WebP;
 * - files that are no picture the app takes, whatever they are called.
 */

export { plainPicture };

const u16 = (n: number) => {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(n);
  return b;
};

/** One segment of a JPEG: its marker, its length, its content. */
const segment = (marker: number, content: Buffer) =>
  Buffer.concat([Buffer.from([0xff, marker]), u16(content.length + 2), content]);

/** What a hidden JPEG carries, so that a test can look for each of them in what is stored. */
export const HIDDEN = {
  maker: "HIDDENCAMERA-9000",
  xmp: "HIDDEN-XMP-CREATOR",
  iptc: "HIDDEN-IPTC-BYLINE",
  comment: "HIDDEN-COMMENT-TEXT",
  /** Degrees, minutes and seconds north and west, as whole numbers. */
  place: { latitude: [10, 59, 16], longitude: [74, 47, 20] },
} as const;

/**
 * The EXIF block of a photograph, in TIFF (little-endian): the camera's maker, the orientation,
 * a place (the GPS directory), and a second directory with an embedded thumbnail.
 */
function exifBlock(orientation: number, thumbnail: Buffer): Buffer {
  const maker = Buffer.from(`${HIDDEN.maker}\0`, "latin1");
  const rationals = (values: readonly number[]) => {
    const b = Buffer.alloc(values.length * 8);
    values.forEach((v, i) => {
      b.writeUInt32LE(v, i * 8);
      b.writeUInt32LE(1, i * 8 + 4);
    });
    return b;
  };
  const latitude = rationals(HIDDEN.place.latitude);
  const longitude = rationals(HIDDEN.place.longitude);

  // Where each part starts, counted from the start of the TIFF header.
  const ifd0At = 8;
  const ifd0Size = 2 + 3 * 12 + 4;
  const gpsAt = ifd0At + ifd0Size;
  const gpsSize = 2 + 4 * 12 + 4;
  const ifd1At = gpsAt + gpsSize;
  const ifd1Size = 2 + 3 * 12 + 4;
  const makerAt = ifd1At + ifd1Size;
  const latitudeAt = makerAt + maker.length;
  const longitudeAt = latitudeAt + latitude.length;
  const thumbnailAt = longitudeAt + longitude.length;

  const entry = (tag: number, type: number, count: number, value: number | Buffer) => {
    const b = Buffer.alloc(12);
    b.writeUInt16LE(tag, 0);
    b.writeUInt16LE(type, 2);
    b.writeUInt32LE(count, 4);
    if (typeof value === "number") {
      if (type === 3) b.writeUInt16LE(value, 8);
      else b.writeUInt32LE(value, 8);
    } else value.copy(b, 8);
    return b;
  };
  const directory = (entries: Buffer[], next: number) => {
    const count = Buffer.alloc(2);
    count.writeUInt16LE(entries.length);
    const after = Buffer.alloc(4);
    after.writeUInt32LE(next);
    return Buffer.concat([count, ...entries, after]);
  };
  const header = Buffer.from([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0]);
  const ifd0 = directory(
    [
      entry(0x010f, 2, maker.length, makerAt), // Make
      entry(0x0112, 3, 1, orientation), // Orientation
      entry(0x8825, 4, 1, gpsAt), // the GPS directory
    ],
    ifd1At,
  );
  const gps = directory(
    [
      entry(0x0001, 2, 2, Buffer.from("N\0\0\0", "latin1")),
      entry(0x0002, 5, 3, latitudeAt),
      entry(0x0003, 2, 2, Buffer.from("W\0\0\0", "latin1")),
      entry(0x0004, 5, 3, longitudeAt),
    ],
    0,
  );
  const ifd1 = directory(
    [
      entry(0x0103, 3, 1, 6), // Compression: a JPEG thumbnail
      entry(0x0201, 4, 1, thumbnailAt),
      entry(0x0202, 4, 1, thumbnail.length),
    ],
    0,
  );
  return Buffer.concat([
    Buffer.from("Exif\0\0", "latin1"),
    header,
    ifd0,
    gps,
    ifd1,
    maker,
    latitude,
    longitude,
    thumbnail,
  ]);
}

/**
 * A JPEG as a phone writes one: `size` pixels as they lie in the file, an EXIF orientation that
 * says how to turn them (6: a quarter turn, so a picture stored 8 by 4 is to be seen 4 by 8),
 * the camera's maker, a place, an embedded thumbnail, XMP, IPTC and a comment.
 */
export async function jpegWithHiddenDetails(
  size = { width: 8, height: 4 },
  orientation = 6,
): Promise<Buffer> {
  const base = await plainPicture("jpeg", size, "#2f6f4f");
  const thumbnail = await plainPicture("jpeg", { width: 2, height: 2 }, "#aa3311");
  const xmp = Buffer.from(
    `http://ns.adobe.com/xap/1.0/\0<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>${HIDDEN.xmp}</dc:creator></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`,
    "latin1",
  );
  // IPTC inside a Photoshop resource block: record 2, dataset 80 (the by-line).
  const byline = Buffer.from(HIDDEN.iptc, "latin1");
  const dataset = Buffer.concat([Buffer.from([0x1c, 0x02, 0x50]), u16(byline.length), byline]);
  const padded = dataset.length % 2 ? Buffer.concat([dataset, Buffer.from([0])]) : dataset;
  const length = Buffer.alloc(4);
  length.writeUInt32BE(dataset.length);
  const iptc = Buffer.concat([
    Buffer.from("Photoshop 3.0\0", "latin1"),
    Buffer.from("8BIM", "latin1"),
    Buffer.from([0x04, 0x04, 0x00, 0x00]),
    length,
    padded,
  ]);
  // After the first two bytes (the start of the image), before everything the library wrote.
  return Buffer.concat([
    base.subarray(0, 2),
    segment(0xe1, exifBlock(orientation, thumbnail)),
    segment(0xe1, xmp),
    segment(0xed, iptc),
    segment(0xfe, Buffer.from(HIDDEN.comment, "latin1")),
    base.subarray(2),
  ]);
}

const CRC = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(bytes: Buffer): number {
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC[(c ^ b) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** One chunk of a PNG: its length, its four letters, its data and their checksum. */
export function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, sum]);
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * A PNG of some seventy bytes whose header claims `width` by `height` pixels: every checksum
 * is right, and there is next to nothing in it. Decoded in full it would need gigabytes.
 */
export function pngClaiming(width: number, height: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits for each sample
  header[9] = 2; // colour
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(Buffer.alloc(64))),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A PNG with further chunks put in right after its header, before its image data. */
async function pngWith(extra: Buffer[], colour = "#224466"): Promise<Buffer> {
  const base = await plainPicture("png", { width: 6, height: 6 }, colour);
  // The signature (8 bytes) and the header chunk (4 + 4 + 13 + 4 bytes).
  const afterHeader = 8 + 25;
  return Buffer.concat([base.subarray(0, afterHeader), ...extra, base.subarray(afterHeader)]);
}

/** A PNG with a line of text hidden in a text chunk, as an editor leaves an author's name. */
export const pngWithText = (text: string) =>
  pngWith([pngChunk("tEXt", Buffer.from(`Comment\0${text}`, "latin1"))]);

/** A PNG that says it is animated (an `acTL` chunk: two frames, played for ever). */
export const animatedPng = () => pngWith([pngChunk("acTL", Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]))]);

/** A WebP of three frames. */
export function animatedWebp(): Promise<Buffer> {
  const frame = (v: number) => Buffer.alloc(8 * 4 * 3, v);
  return sharp(Buffer.concat([frame(255), frame(0), frame(128)]), {
    raw: { width: 8, height: 12, channels: 3, pageHeight: 4 },
  })
    .webp({ loop: 0, delay: [100, 100, 100] })
    .toBuffer();
}

/** A picture of a kind the app does not take, made by the library that could read it. */
export function otherKind(kind: "gif" | "tiff" | "avif"): Promise<Buffer> {
  const made = sharp({ create: { width: 6, height: 6, channels: 3, background: "#884422" } });
  return (kind === "gif" ? made.gif() : kind === "tiff" ? made.tiff() : made.avif()).toBuffer();
}

/** An SVG with a script in it: what a browser would run if it were ever served as a page. */
export const scriptedSvg = (marker: string) =>
  Buffer.from(
    `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" onload="alert('${marker}')"><script>alert('${marker}')</script><rect width="10" height="10"/></svg>`,
    "utf8",
  );

/** A page's worth of markup, for the tail of a file that is a picture at its head. */
export const scriptTail = (marker: string) =>
  Buffer.from(
    `<html><body><script>document.title='${marker}'</script><img src=x onerror="alert('${marker}')"></body></html>`,
    "utf8",
  );

/** How many pictures start inside these bytes: one, unless another is embedded. */
export function jpegStarts(bytes: Buffer): number {
  let n = 0;
  for (let i = 0; i + 2 < bytes.length; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) n += 1;
  }
  return n;
}
