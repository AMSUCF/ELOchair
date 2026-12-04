/*
 * Files on a form (spec 05, §1.5): what a field of kind `files` takes, and every number the app
 * holds an upload to. Zod-free, so that the page says the same numbers the server enforces.
 *
 * In this step a file is a picture: JPEG, PNG or WebP. The list is the one place that says so.
 * A kind that is added later (a PDF, say) is one more entry here, one more thing the server
 * knows how to check and write again, and one more thing a page knows how to show: a field's
 * `accept` already names its kinds one by one.
 */

/** The kinds of file a files field can take, as they are found by reading the file itself. */
export const FILE_KINDS = ["jpeg", "png", "webp"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

/** What a file of each kind is sent as: the kind that was found, never what an upload said. */
export const FILE_MEDIA_TYPES: Record<FileKind, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/** The ending of the name the app gives a file of each kind, on disk and when it is saved. */
export const FILE_EXTENSIONS: Record<FileKind, string> = {
  jpeg: "jpg",
  png: "png",
  webp: "webp",
};

/** How many bytes the app counts as a megabyte: 1,048,576, as the proxies in front of it do. */
export const MEGABYTE = 1024 * 1024;

export const FILES = {
  /** The most files one field takes, whatever the conference's configuration says. */
  maxFilesPerField: 10,
  /** The largest file the app reads, in megabytes, whatever the configuration says. */
  maxMegabytes: 10,
  /** The most files one proposal holds, over all its fields. */
  maxFilesPerProposal: 20,
  /**
   * The most megabytes one proposal's files take on the server's disk, over all its fields:
   * counted as they are stored, which is after a picture was written again.
   */
  maxProposalMegabytes: 50,
  /**
   * The most pixels a picture may have (its width times its height). A file of a few
   * kilobytes can claim any size: one that claims more is refused before it is decoded.
   */
  maxPixels: 40_000_000,
  /** A picture is stored no wider and no taller than this; a larger one is made smaller. */
  maxEdge: 2560,
  /**
   * The small copy kept beside every picture, for lists: no wider and no taller than this.
   * It is the app's own (a WebP of a few tens of kilobytes) and counts toward no limit above.
   */
  smallEdge: 480,
  /**
   * The most kilobytes a small copy is ever stored as. It is written smaller until it is
   * within this, so that what an upload may come to store is known before it arrives: its
   * field's limit for the picture, and this for the small copy.
   */
  smallMaxKilobytes: 256,
  /** The most characters of a picture's description. */
  descriptionChars: 500,
  /** Hours a file stays on the disk after its row is gone, so that no backup lacks it. */
  removalDelayHours: 24,
  /**
   * Against abuse: the uploads one person may send, and one proposal may be sent, in a window,
   * in number and in megabytes read. A refused upload counts like any other.
   */
  windowMinutes: 15,
  uploadsPerWindow: 40,
  megabytesPerWindow: 200,
  /**
   * The most megabytes one person may add to the server's disk in a day, as stored (pictures
   * and their small copies), whether or not they have removed them since: a removed file
   * stays on the disk for a day. Five proposals filled to the brim; a twentieth of what the
   * whole store may hold.
   */
  megabytesStoredPerDay: 250,
  /**
   * A body has to keep arriving: one that delivers fewer than `minKilobytesPerStall` in any
   * `stallSeconds` is given up on. 128 KB in 5 seconds is about 205 kilobits a second.
   */
  stallSeconds: 5,
  minKilobytesPerStall: 128,
  /** Pictures the server works on at once; a further upload waits its turn. */
  atOnce: 2,
  /** Uploads that may wait for a turn. One more is refused, and asked to try again. */
  waiting: 8,
  /**
   * Uploads one person may have on their way at once. The page sends one at a time; a
   * second at the same moment is asked to try again, so that one account cannot take every
   * turn.
   */
  perPersonAtOnce: 1,
  /**
   * Megabytes that must stay free on the disk that holds the files: below it, none is taken.
   * The default of FILES_MIN_FREE_MB. The disk is shared with the database, the backups and
   * whatever else the machine runs.
   */
  minFreeMegabytes: 5120,
  /**
   * The most megabytes the directory of files may hold in all, everything in it counted:
   * pictures, small copies, removed files that wait for the sweep, unfinished ones. At it, no
   * file is taken. The default of FILES_MAX_TOTAL_MB.
   */
  maxTotalMegabytes: 5120,
} as const;

/** The part of a field's configuration that is about files. */
type FilesField = {
  kind: string;
  accept?: readonly FileKind[] | undefined;
  maxFiles?: number | undefined;
  maxMegabytes?: number | undefined;
};

/**
 * What a files field takes: which kinds, how many files, and how large each may be. A field
 * that leaves one out takes what the app allows at most. The ceilings hold whatever a
 * configuration says (it is refused over them; this is the second line).
 */
export function fileRules(field: FilesField): {
  accept: readonly FileKind[];
  maxFiles: number;
  maxMegabytes: number;
  maxBytes: number;
} {
  const accept = field.accept?.length ? field.accept : FILE_KINDS;
  const maxFiles = Math.min(field.maxFiles ?? FILES.maxFilesPerField, FILES.maxFilesPerField);
  const maxMegabytes = Math.min(field.maxMegabytes ?? FILES.maxMegabytes, FILES.maxMegabytes);
  return { accept, maxFiles, maxMegabytes, maxBytes: maxMegabytes * MEGABYTE };
}

/** The `accept` of a file chooser for a field: the media types of the kinds it takes. */
export function acceptAttribute(field: FilesField): string {
  return fileRules(field)
    .accept.map((kind) => FILE_MEDIA_TYPES[kind])
    .join(",");
}

/** A size in megabytes with one decimal, as a number: 1,572,864 bytes are 1.5. */
export function megabytes(bytes: number): number {
  return Math.round((bytes / MEGABYTE) * 10) / 10;
}

/**
 * How many files each files field of a format holds, by the field's key, from the proposal's
 * files. Only the format's own files fields are counted: a key nobody configured is not one.
 */
export function fileCountsByField(
  fields: readonly { key: string; kind: string }[],
  files: readonly { fieldKey: string }[] | undefined,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const field of fields) {
    if (field.kind !== "files") continue;
    out[field.key] = (files ?? []).filter((f) => f.fieldKey === field.key).length;
  }
  return out;
}
