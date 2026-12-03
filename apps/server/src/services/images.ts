import { FILES, type FileKind } from "@elochair/schema";
import sharp, { type Metadata } from "sharp";

/*
 * What happens to a picture on arrival (spec 05, §1.5). Nothing a person sent is kept as it
 * came: the file is decoded and written again, and what is stored is that new picture.
 *
 * - **The kind is found by reading the file.** Its first bytes say whether it is a JPEG, a PNG
 *   or a WebP; its name and what the upload said it is are never looked at. Anything else is
 *   refused before the image library sees it: no SVG, no GIF, no TIFF, no HEIC or AVIF, no PDF.
 * - **The library is sharp** (libvips), at the exact version in apps/server/package.json. It
 *   is told once, for the whole process, to load nothing but those three kinds from memory:
 *   every other loader libvips has is blocked, so a file that lies about its first bytes still
 *   cannot reach the code that reads SVG, GIF, TIFF, HEIF or anything else.
 * - **A limit on pixels** (FILES.maxPixels) is checked from the file's header, before any
 *   pixel is decoded: a file of a few bytes that claims to be 30,000 pixels square is refused
 *   there. A picture larger than FILES.maxEdge on a side is made smaller.
 * - **One still picture.** An animated WebP and an animated PNG are refused, in words: a
 *   frame chosen by the app would not be what its owner meant to show.
 * - **Written again without what is hidden inside it**: EXIF (the camera, the place, the
 *   time, an embedded thumbnail), XMP, IPTC, comments, text chunks and the colour profile.
 *   The EXIF orientation is applied to the pixels first, so the picture stays upright; colours
 *   are converted to sRGB, so they stay right without the profile. Whatever came after the end
 *   of the picture in the file (a polyglot's second half) is not read and not written.
 * - **Truncated or broken files are refused**, with nothing stored.
 * - **A small copy for lists** is made in the same step, from the picture as it was just
 *   written (never from the file as it came): a WebP no larger than FILES.smallEdge on a side.
 *
 * Decoding is where a hostile file does its work, so it is bounded three ways: a few pictures
 * at once for the whole server (the callers queue), one thread each, and a time limit.
 */

// One process, a small server: no cache of decoded pictures, one thread for each picture.
sharp.cache(false);
sharp.concurrency(1);
// The allow-list of loaders: none, then the three kinds from memory. Process-wide.
sharp.block({ operation: ["VipsForeignLoad"] });
sharp.unblock({
  operation: ["VipsForeignLoadJpegBuffer", "VipsForeignLoadPngBuffer", "VipsForeignLoadWebpBuffer"],
});

/** Seconds one picture may take to be written again before the work is stopped. */
const SECONDS = 30;

/**
 * Why a file is not taken as a picture:
 * - `not_an_image`: not a JPEG, PNG or WebP by its content, or one that does not decode;
 * - `kind_not_accepted`: a picture, of a kind the field does not take;
 * - `too_many_pixels`: more pixels than FILES.maxPixels;
 * - `animated`: more than one frame;
 * - `too_slow`: a picture that reads, and was not written again within the time one is given.
 */
export type ImageRefusal =
  | "not_an_image"
  | "kind_not_accepted"
  | "too_many_pixels"
  | "animated"
  | "too_slow";

export class ImageRefused extends Error {
  constructor(readonly reason: ImageRefusal) {
    super(reason);
  }
}

export type CleanImage = {
  kind: FileKind;
  data: Buffer;
  width: number;
  height: number;
  /** The small copy: a WebP of the same picture, FILES.smallEdge on its longer side at most. */
  small: Buffer;
};

const startsWith = (bytes: Uint8Array, at: number, ...expected: number[]) =>
  expected.every((b, i) => bytes[at + i] === b);

/** The kind a file is by its first bytes, or null: the only thing that decides what it is. */
export function sniffKind(bytes: Uint8Array): FileKind | null {
  if (startsWith(bytes, 0, 0xff, 0xd8, 0xff)) return "jpeg";
  if (startsWith(bytes, 0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  // "RIFF" …size… "WEBP"
  if (startsWith(bytes, 0, 0x52, 0x49, 0x46, 0x46) && startsWith(bytes, 8, 0x57, 0x45, 0x42, 0x50))
    return "webp";
  return null;
}

/** The checksum of a PNG's last chunk, which holds nothing: the same in every PNG. */
const PNG_END = [0xae, 0x42, 0x60, 0x82];

/**
 * Whether a PNG is whole: its chunks follow one another to a complete last one (`IEND`: no
 * data, the four letters, its checksum), each within the file. The library reads a PNG that
 * is cut off inside or just before that last chunk without a word, so it is looked for here.
 * One pass over the chunks' headers, which stops at the first whose length points past the
 * end of the file. What follows a complete `IEND` is not looked at: it is not part of the
 * picture, and is never read or kept.
 */
export function isWholePng(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  // A chunk is a length, four letters, the data and a checksum.
  while (at + 12 <= bytes.length) {
    const length = view.getUint32(at);
    if (at + 12 + length > bytes.length) return false;
    if (startsWith(bytes, at + 4, 0x49, 0x45, 0x4e, 0x44)) {
      return length === 0 && startsWith(bytes, at + 8, ...PNG_END);
    }
    at += 12 + length;
  }
  return false;
}

/**
 * Whether a PNG says it is animated (an `acTL` chunk before its first image data). The
 * library reads such a file as its first picture and says nothing, so it is looked for here.
 */
export function isAnimatedPng(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  // A chunk is a length, four letters, the data and a checksum.
  while (at + 12 <= bytes.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(
      bytes[at + 4] ?? 0,
      bytes[at + 5] ?? 0,
      bytes[at + 6] ?? 0,
      bytes[at + 7] ?? 0,
    );
    if (type === "acTL") return true;
    if (type === "IDAT" || type === "IEND") return false;
    at += 12 + length;
  }
  return false;
}

const said = (err: unknown) => String((err as Error)?.message ?? err);
/** What the library says when a header claims more pixels than it was told to read. */
const overPixels = (err: unknown) => /pixel limit/i.test(said(err));
/** What it says when the time a picture is given ran out. */
const outOfTime = (err: unknown) => /timeout/i.test(said(err));
/** What it says when the machine, and not the file, is why it failed. */
const outOfMemory = (err: unknown) =>
  /out of memory|unable to allocate|vips_malloc/i.test(said(err));

/**
 * A picture that could be read and could not be written again, and why: for the log, with
 * its kind and its size and nothing of what it shows.
 */
export class ImageFailed extends Error {}

/**
 * What a failure while a picture is decoded and written again is: more pixels than are read
 * (`too_many_pixels`), the time one is given run out (`too_slow`), the machine's own failure
 * (`failed`), or, whatever else it says, the file's: cut short, or broken inside
 * (`not_an_image`).
 */
export function whyNotWritten(
  err: unknown,
): "too_many_pixels" | "too_slow" | "failed" | "not_an_image" {
  if (overPixels(err)) return "too_many_pixels";
  if (outOfTime(err)) return "too_slow";
  return outOfMemory(err) ? "failed" : "not_an_image";
}

/**
 * A picture as the app stores it: decoded and written again, of the kind that was found, with
 * nothing hidden inside it, upright, in sRGB and no larger than FILES.maxEdge on a side.
 * Refuses (ImageRefused) whatever is not one still JPEG, PNG or WebP that the field takes.
 */
export async function cleanImage(
  bytes: Uint8Array,
  accept: readonly FileKind[],
  /** Seconds one picture is given: for tests. */
  seconds: number = SECONDS,
): Promise<CleanImage> {
  const kind = sniffKind(bytes);
  if (!kind) throw new ImageRefused("not_an_image");
  if (!accept.includes(kind)) throw new ImageRefused("kind_not_accepted");
  // A PNG that is cut short, even by its last byte, is not one that can be read.
  if (kind === "png" && !isWholePng(bytes)) throw new ImageRefused("not_an_image");
  if (kind === "png" && isAnimatedPng(bytes)) throw new ImageRefused("animated");

  const input = () =>
    sharp(bytes, {
      limitInputPixels: FILES.maxPixels,
      // Refuse a file that is cut short or does not decode; a warning alone is no refusal.
      failOn: "error",
      sequentialRead: true,
      pages: 1,
      animated: false,
    });

  let meta: Metadata;
  try {
    meta = await input().metadata();
  } catch (err) {
    throw new ImageRefused(overPixels(err) ? "too_many_pixels" : "not_an_image");
  }
  // The library must find what the first bytes said, and nothing else.
  if (meta.format !== kind || !meta.width || !meta.height) throw new ImageRefused("not_an_image");
  if (meta.width * meta.height > FILES.maxPixels) throw new ImageRefused("too_many_pixels");
  if ((meta.pages ?? 1) > 1) throw new ImageRefused("animated");

  // Upright first (the EXIF orientation, which is then dropped with the rest), then within
  // the largest size kept. No metadata is carried over: sharp writes none unless asked to.
  const pipeline = input()
    .rotate()
    .resize({
      width: FILES.maxEdge,
      height: FILES.maxEdge,
      fit: "inside",
      withoutEnlargement: true,
    })
    .toColourspace("srgb")
    .timeout({ seconds });
  const written =
    kind === "jpeg"
      ? pipeline.jpeg({ quality: 85 })
      : kind === "png"
        ? pipeline.png({ compressionLevel: 9 })
        : pipeline.webp({ quality: 85 });
  const what = `a ${kind.toUpperCase()} of ${meta.width} × ${meta.height} pixels`;
  let data: Buffer;
  let size: { width: number; height: number };
  try {
    const out = await written.toBuffer({ resolveWithObject: true });
    data = out.data;
    size = out.info;
  } catch (err) {
    const why = whyNotWritten(err);
    // A picture that reads and takes too long is not "no picture": it is too much for the
    // time one is given, and its owner is told to send a smaller one. On record, in numbers.
    if (why === "too_slow") {
      console.error(`files: ${what} was not written again within ${seconds} seconds; refused`);
    }
    // The machine's failure is the site's, and is said to be (500, and on record).
    if (why === "failed") {
      throw new ImageFailed(`files: no memory to write ${what} again: ${said(err)}`);
    }
    // Whatever else stops the decoding is the file's own: cut short, or broken inside.
    throw new ImageRefused(why);
  }
  try {
    const small = await smallCopy(data, seconds);
    return { kind, data, width: size.width, height: size.height, small };
  } catch (err) {
    if (err instanceof ImageFailed) throw err;
    if (whyNotWritten(err) === "too_slow") {
      console.error(`files: the small copy of ${what} was not made within ${seconds} seconds`);
      throw new ImageRefused("too_slow");
    }
    // The picture was the app's own by now: this is no fault of the file's.
    throw new ImageFailed(`files: the small copy of ${what} could not be made: ${said(err)}`);
  }
}

/**
 * The small copy of a picture, for lists: a WebP no larger than FILES.smallEdge on a side,
 * made from the picture as the app wrote it (upright, in sRGB, within the largest size kept;
 * the file as it came is decoded once and no more). It is never more than `maxBytes`: what
 * an upload may come to store is counted before it arrives, and the small copy's share of
 * that has to be true. One that comes out larger is written again more coarsely, and one
 * that cannot be brought within it is the app's failure, and no picture is stored.
 */
export async function smallCopy(
  data: Uint8Array,
  seconds: number = SECONDS,
  maxBytes: number = FILES.smallMaxKilobytes * 1024,
): Promise<Buffer> {
  for (const quality of [75, 50, 25, 10]) {
    const small = await sharp(data, { limitInputPixels: FILES.maxPixels, failOn: "error" })
      .resize({
        width: FILES.smallEdge,
        height: FILES.smallEdge,
        fit: "inside",
        withoutEnlargement: true,
      })
      .timeout({ seconds })
      .webp({ quality })
      .toBuffer();
    if (small.byteLength <= maxBytes) return small;
  }
  throw new ImageFailed(`files: no small copy of a picture comes within ${maxBytes} bytes`);
}

/** A picture of one colour, made here: for fixtures and tests, which use no real photograph. */
export async function plainPicture(
  kind: FileKind,
  size: { width: number; height: number },
  colour: string,
): Promise<Buffer> {
  const made = sharp({ create: { ...size, channels: 3, background: colour } });
  return (kind === "jpeg" ? made.jpeg() : kind === "png" ? made.png() : made.webp()).toBuffer();
}
