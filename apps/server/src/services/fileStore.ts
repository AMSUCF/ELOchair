import { createHash, randomBytes } from "node:crypto";
import { constants, lstatSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { link, lstat, open, readdir, statfs, unlink, utimes } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { FILE_EXTENSIONS, FILES, type FileKind, MEGABYTE } from "@elochair/schema";
import type { Db } from "../db/client";
import { pageImages, submissionFiles } from "../db/schema";

/*
 * Where a proposal's files are kept (spec 05, §1.5): one directory on the server's disk,
 * FILES_DIR, beside the database and never inside it. Everything that touches that directory
 * is in this file.
 *
 * - A file's name is the app's own: thirty-two random hexadecimal digits and the ending of the
 *   kind that was found ("3f…a1.jpg"). Nothing a person sent is ever part of a path. Every
 *   name is held to that pattern here before the disk is touched, whoever hands it in, and a
 *   path is only ever the directory and such a name: nothing here can leave the directory.
 * - A file is written under a temporary name, written through to the disk, and only then
 *   given its name, which never replaces a file that is there. The row that names it is
 *   written afterwards: a row never names a file that is not complete.
 * - Nothing is ever executed, and the directory is served by no static file server: a file is
 *   read by the one route that asks packages/policy first.
 * - Taking a file away is two steps a day apart. The row goes at once, and the file's time is
 *   set to that moment (markRemoved). The sweep removes a file once no row names it and its
 *   time is more than a day old (FILES.removalDelayHours). So a backup of the database made
 *   before the removal still finds the file when the files are copied right after it, and a
 *   file whose upload never got its row (the server stopped in between) is cleared away too.
 * - Beside every picture is its small copy, for lists: made on arrival with it, under the
 *   picture's own digits and "-small.webp" ("3f…a1-small.webp"). It has no row of its own:
 *   it is written with its picture, read by the route that reads the picture, let go and
 *   swept away with it. A picture whose small copy is missing is still a picture.
 * - The directory holds no more than it was told it may (FILES_MAX_TOTAL_MB), everything in
 *   it counted: pictures, small copies, removed files that wait for the sweep, unfinished
 *   ones, and whatever else is there. The count is a running total: measured from the
 *   directory when the store is opened, kept as the store writes and removes, and set again
 *   to what the directory holds by every sweep (at start and each hour). So it cannot drift
 *   for longer than an hour, and only by what something other than the app put in or took
 *   out (restore-files, an operator).
 * - An upload is let in only with room reserved for the most it could come to store
 *   (`reserve`): what is stored, what is reserved for uploads on their way and this one stay
 *   within the ceiling, and the disk keeps its floor with all of that taken off what is free.
 *   So neither number is passed, by one upload or by ten at once. The reservation is given
 *   back when the upload ends, however it ends; what was stored is on the count by then.
 * - A file is sent as a stream from its open handle, a piece at a time: never read whole
 *   into memory.
 * - What was stored is told from a damaged or exchanged file by its SHA-256 (`sha256Of`),
 *   taken from the bytes that are written, in memory, and kept in the file's row. `hashOf`
 *   reads a file back from the disk for the same number, a piece at a time.
 */

/** A file's name on the disk: made here, and the only kind of name this module opens. */
const STORED = /^[0-9a-f]{32}\.(jpg|png|webp)$/;
/** A picture's small copy: the picture's digits, and always a WebP. */
const SMALL = /^[0-9a-f]{32}-small\.webp$/;
/** The most a picture and its small copy can come to on the disk, whatever field they are for. */
const LARGEST = FILES.maxMegabytes * MEGABYTE + FILES.smallMaxKilobytes * 1024;
/** How much of a file is read, and held in memory, for each piece that is sent. */
const PIECE = 64 * 1024;
/** A file that is still being written. One that stays is from an upload that never finished. */
const UNFINISHED = /^tmp-[0-9a-f]{32}$/;

export const isStoredName = (name: string): boolean => STORED.test(name);
/** The SHA-256 of some bytes, as sixty-four hexadecimal digits. */
export const sha256Of = (data: Uint8Array): string =>
  createHash("sha256").update(data).digest("hex");
/** The name of a picture's small copy. */
export const smallNameOf = (name: string): string => `${name.slice(0, 32)}-small.webp`;

/** Whether another file may be taken, or why not. */
export type Room = "ok" | "store_full" | "disk_low" | "disk_unknown";

/** A file that is open to be sent: its size, and its bytes a piece at a time. */
export type OpenFile = { size: number; body: ReadableStream<Uint8Array> };

export type FileStore = {
  /** The directory, as an absolute path. */
  readonly dir: string;
  /** What the store was told it may hold in all, and what must stay free, in megabytes. */
  readonly limits: { maxTotalMegabytes: number; minFreeMegabytes: number };
  /** Write a new picture and its small copy, and return the name the picture was given. */
  put(kind: FileKind, data: Uint8Array, small: Uint8Array, now: Date): Promise<string>;
  /** A picture's bytes, or null where there is no such file. */
  read(name: string): Promise<Buffer | null>;
  /**
   * A picture, or its small copy, to be sent a piece at a time; null where there is no such
   * file. The file is opened when the first piece is asked for, and closed when the last has
   * gone, when the reading fails, and when whoever reads stops reading.
   */
  open(name: string, size?: "small"): Promise<OpenFile | null>;
  /** How many files are open, being sent, at this moment. */
  readonly sending: number;
  /**
   * The SHA-256 of a picture, or of its small copy, as it is on the disk now, read a piece
   * at a time; null where there is no such file.
   */
  hashOf(name: string, size?: "small"): Promise<string | null>;
  /** Bytes the directory holds, everything in it counted. */
  usedBytes(): number;
  /** Bytes held for uploads that are on their way. */
  reservedBytes(): number;
  /**
   * Hold room for an upload that may come to store `bytes` at most, before any of it is
   * read. It is let in only if what is stored, what is held for the others on their way and
   * this stay within the ceiling, and the disk keeps its floor with all that is held taken
   * off what it has free. `release` gives the room back, once, however the upload ended.
   */
  reserve(
    bytes: number,
  ): Promise<{ ok: true; release: () => void } | { ok: false; room: Exclude<Room, "ok"> }>;
  /**
   * Remove a picture and its small copy now: for an upload whose row was never written. Safe
   * on a missing file.
   */
  discard(name: string): Promise<void>;
  /**
   * The rows that named these pictures are going: the day they and their small copies stay
   * on the disk begins now.
   */
  markRemoved(names: readonly string[], now: Date): Promise<void>;
  /** Megabytes free on the disk that holds the directory, or null where it cannot be told. */
  freeMegabytes(): Promise<number | null>;
  /**
   * Whether a picture of the largest size the app takes would be let in now (`reserve`,
   * without holding anything): for the health check and the log. Where the free space
   * cannot be read, the answer is no.
   */
  room(): Promise<Room>;
  /**
   * Remove the files no row names any more, a day after they were let go. Safe to run twice,
   * and beside uploads: a file a row names is never removed, and neither is one that is not
   * of this module's making.
   */
  sweep(db: Db, now: Date): Promise<{ removed: number; kept: number }>;
};

export class FilesDirError extends Error {}

/**
 * Open the directory FILES_DIR names, or say plainly why it cannot be used: the server does
 * not start on a directory it was told to use and cannot write to. The directory is made if
 * it is not there yet (a development machine, a first start).
 */
export function openFileStore(
  configured: string,
  opts: {
    minFreeMegabytes?: number;
    maxTotalMegabytes?: number;
    /** Megabytes free on the disk, or null where that cannot be told: for tests. */
    free?: () => Promise<number | null>;
  } = {},
) {
  const dir = isAbsolute(configured) ? configured : resolve(configured);
  const why = (reason: string) =>
    new FilesDirError(
      `FILES_DIR is set to ${configured}, and ${reason}. It is where the files people add to proposals are kept: give it a directory the server can write to (a volume of its own, see deploy/README.md), or leave FILES_DIR unset to run without files.`,
    );
  try {
    mkdirSync(dir, { recursive: true, mode: 0o755 });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    // A file stands where the directory, or one above it, should be.
    if (code === "EEXIST" || code === "ENOTDIR") throw why("that is not a directory");
    throw why(`that directory cannot be made (${code ?? err})`);
  }
  if (!statSync(dir).isDirectory()) throw why("that is not a directory");
  const store = makeStore(dir, {
    minFreeMegabytes: opts.minFreeMegabytes ?? FILES.minFreeMegabytes,
    maxTotalMegabytes: opts.maxTotalMegabytes ?? FILES.maxTotalMegabytes,
    free: opts.free,
  });
  return {
    store,
    /** Write a file and take it away again: fails with the same plain words. */
    async check(): Promise<void> {
      try {
        const name = await store.put("png", new Uint8Array([0]), new Uint8Array([0]), new Date());
        await store.discard(name);
      } catch (err) {
        throw why(
          `the server cannot write a file there (${(err as NodeJS.ErrnoException).code ?? err})`,
        );
      }
    },
  };
}

function makeStore(
  dir: string,
  opts: {
    minFreeMegabytes: number;
    maxTotalMegabytes: number;
    free?: (() => Promise<number | null>) | undefined;
  },
): FileStore {
  const { minFreeMegabytes, maxTotalMegabytes } = opts;
  /** What the directory holds, in bytes: every file in it, whatever its name. */
  let used = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile()) used += lstatSync(join(dir, entry.name)).size;
  }
  let sending = 0;
  /** Bytes held for uploads on their way: the most each could come to store. */
  let reserved = 0;
  /** The asking for room that is going on now: the next waits for it. */
  let asking: Promise<void> = Promise.resolve();
  /** Bytes free on the disk, or null where that cannot be told. */
  const freeBytes = async (): Promise<number | null> => {
    if (opts.free) {
      const megabytes = await opts.free();
      return megabytes === null ? null : megabytes * MEGABYTE;
    }
    try {
      const disk = await statfs(dir);
      return Number(disk.bavail) * Number(disk.bsize);
    } catch {
      return null;
    }
  };
  /** Why `bytes` more, on top of what is stored and held, may not be taken; or "ok". */
  const fits = async (bytes: number): Promise<Room> => {
    if (used + reserved + bytes > maxTotalMegabytes * MEGABYTE) return "store_full";
    const free = await freeBytes();
    // Closed where the disk does not say what it has: this is a guard, and it guards.
    if (free === null) return "disk_unknown";
    return free - reserved - bytes >= minFreeMegabytes * MEGABYTE ? "ok" : "disk_low";
  };
  /** The only way a path is made: the directory and a name of this module's own making. */
  const at = (name: string): string => {
    if (!STORED.test(name) && !SMALL.test(name) && !UNFINISHED.test(name)) {
      throw new Error("not a name of a stored file");
    }
    return join(dir, name);
  };
  const delay = FILES.removalDelayHours * 60 * 60 * 1000;

  /** One file, whole and on the disk under its name, which never replaces a file that is there. */
  const write = async (name: string, data: Uint8Array, now: Date): Promise<void> => {
    const partial = at(`tmp-${randomBytes(16).toString("hex")}`);
    // "wx": the temporary name must be new. Readable by the backup service, which runs as
    // another user and mounts the directory read-only; the directory itself is private to
    // the containers that mount it (deploy/README.md).
    const handle = await open(partial, "wx", 0o644);
    try {
      await handle.writeFile(data);
      // Whatever the process's own mask says: the backup service has to be able to read it.
      await handle.chmod(0o644);
      await handle.sync();
    } catch (err) {
      await handle.close().catch(() => {});
      await unlink(partial).catch(() => {});
      throw err;
    }
    await handle.close();
    try {
      // A hard link never replaces a file that is there: a name is given once.
      await link(partial, at(name));
    } finally {
      await unlink(partial).catch(() => {});
    }
    await utimes(at(name), now, now);
    used += data.byteLength;
  };
  /** Take a file away now, and its bytes off the count. */
  const remove = async (name: string): Promise<void> => {
    const size = await lstat(at(name)).then(
      (info) => (info.isFile() ? info.size : 0),
      () => 0,
    );
    await unlink(at(name)).then(
      () => {
        used = Math.max(0, used - size);
      },
      () => {},
    );
  };
  const bytesOf = async (name: string): Promise<Buffer | null> => {
    let handle: Awaited<ReturnType<typeof open>>;
    try {
      // Never through a link: what is opened is a file in this directory, or nothing.
      handle = await open(at(name), constants.O_RDONLY | constants.O_NOFOLLOW);
    } catch {
      return null;
    }
    try {
      const info = await handle.stat();
      if (!info.isFile()) return null;
      return await handle.readFile();
    } finally {
      await handle.close();
    }
  };

  const store: FileStore = {
    dir,

    async put(kind, data, small, now) {
      const id = randomBytes(16).toString("hex");
      const name = `${id}.${FILE_EXTENSIONS[kind]}`;
      // The small copy first: a picture that has its name has its small copy already.
      await write(smallNameOf(name), small, now);
      try {
        await write(name, data, now);
      } catch (err) {
        await unlink(at(smallNameOf(name))).catch(() => {});
        throw err;
      }
      // The names themselves have to be on the disk before a row names the picture.
      const folder = await open(dir, constants.O_RDONLY | constants.O_DIRECTORY);
      try {
        await folder.sync();
      } finally {
        await folder.close();
      }
      return name;
    },

    read: (name) => (STORED.test(name) ? bytesOf(name) : Promise.resolve(null)),

    async open(name, size) {
      if (!STORED.test(name)) return null;
      const path = at(size === "small" ? smallNameOf(name) : name);
      // Never through a link: what is opened is a file in this directory, or nothing.
      const flags = constants.O_RDONLY | constants.O_NOFOLLOW;
      // Looked at first: that it is a file, and how long it is. It is opened again to be
      // read when the first piece is asked for, so that an answer nobody ever reads holds no
      // file open. A file is written once and never again: it is as long then as it is now.
      let length: number;
      try {
        const seen = await open(path, flags);
        try {
          const info = await seen.stat();
          if (!info.isFile()) return null;
          length = info.size;
        } finally {
          await seen.close();
        }
      } catch {
        return null;
      }
      let handle: Awaited<ReturnType<typeof open>> | null = null;
      let position = 0;
      let over = false;
      /** Once, however the sending ends: to its end, by an error, or because nobody reads on. */
      const finish = async () => {
        if (over) return;
        over = true;
        if (handle) {
          sending -= 1;
          await handle.close().catch(() => {});
        }
      };
      const body = new ReadableStream<Uint8Array>(
        {
          // One piece for each time one is asked for: nothing is read ahead of the reader.
          async pull(controller) {
            try {
              if (!handle) {
                const opened = await open(path, flags);
                if (over) {
                  await opened.close().catch(() => {});
                  return;
                }
                handle = opened;
                sending += 1;
                const info = await handle.stat();
                if (!info.isFile() || info.size !== length) throw new Error("not the file it was");
              }
              const piece = Buffer.allocUnsafe(Math.max(1, Math.min(PIECE, length - position)));
              const { bytesRead } = await handle.read(piece, 0, piece.length, position);
              if (over) return;
              if (bytesRead === 0 && position < length) throw new Error("the file ends early");
              position += bytesRead;
              if (bytesRead > 0) controller.enqueue(piece.subarray(0, bytesRead));
              if (position >= length) {
                await finish();
                controller.close();
              }
            } catch (err) {
              const gone = over;
              await finish();
              if (!gone) controller.error(err);
            }
          },
          cancel: finish,
        },
        { highWaterMark: 0 },
      );
      return { size: length, body };
    },

    get sending() {
      return sending;
    },

    async hashOf(name, size) {
      if (!STORED.test(name)) return null;
      let handle: Awaited<ReturnType<typeof open>>;
      try {
        // Never through a link: what is opened is a file in this directory, or nothing.
        handle = await open(
          at(size === "small" ? smallNameOf(name) : name),
          constants.O_RDONLY | constants.O_NOFOLLOW,
        );
      } catch {
        return null;
      }
      try {
        if (!(await handle.stat()).isFile()) return null;
        const hash = createHash("sha256");
        const pieces = handle.createReadStream({ highWaterMark: PIECE, autoClose: false });
        for await (const piece of pieces) hash.update(piece);
        return hash.digest("hex");
      } finally {
        await handle.close();
      }
    },

    usedBytes: () => used,

    reservedBytes: () => reserved,

    reserve(bytes) {
      // One at a time: asked and held in one step, so that of two uploads that arrive
      // together the second is asked with what the first holds already counted.
      const decided = asking.then(async () => {
        const room = await fits(bytes).catch(() => "disk_unknown" as const);
        if (room !== "ok") return { ok: false as const, room };
        reserved += bytes;
        let given = false;
        return {
          ok: true as const,
          release: () => {
            if (given) return;
            given = true;
            reserved = Math.max(0, reserved - bytes);
          },
        };
      });
      asking = decided.then(
        () => {},
        () => {},
      );
      return decided;
    },

    limits: { maxTotalMegabytes, minFreeMegabytes },

    async discard(name) {
      if (!STORED.test(name)) return;
      await remove(name);
      await remove(smallNameOf(name));
    },

    async markRemoved(names, now) {
      for (const name of names) {
        if (!STORED.test(name)) continue;
        // A file that is gone already has nothing left to keep for a day.
        await utimes(at(name), now, now).catch(() => {});
        await utimes(at(smallNameOf(name)), now, now).catch(() => {});
      }
    },

    async freeMegabytes() {
      const free = await freeBytes();
      return free === null ? null : Math.floor(free / MEGABYTE);
    },

    room: () => fits(LARGEST),

    async sweep(db, now) {
      // The directory first, the rows afterwards: a file whose row is written in between is
      // found among the rows, and one whose row is not written yet is new, and stays.
      const entries = await readdir(dir, { withFileTypes: true });
      // A row names its picture, and with it the small copy that carries the same digits. A
      // proposal's pictures and the pictures of a conference's page (spec 06, §1.4) are in
      // one directory, and a row of either table keeps its file.
      const rows = [
        ...(await db.select({ name: submissionFiles.storageName }).from(submissionFiles)),
        ...(await db.select({ name: pageImages.storageName }).from(pageImages)),
      ];
      const named = new Set(rows.flatMap((r) => [r.name, smallNameOf(r.name)]));
      let removed = 0;
      let kept = 0;
      // What the directory holds once this is done: every file in it is weighed on the way,
      // and the running count is set to that.
      let holds = 0;
      const before = used;
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const info = await lstat(join(dir, entry.name)).catch(() => null);
        if (!info?.isFile()) continue;
        // Only files of this module's making, by their exact names: anything else in the
        // directory is somebody else's and is never touched. Never a directory or a link.
        const ours =
          STORED.test(entry.name) || SMALL.test(entry.name) || UNFINISHED.test(entry.name);
        if (!ours) {
          holds += info.size;
          continue;
        }
        if (named.has(entry.name) || now.getTime() - info.mtimeMs <= delay) {
          kept += 1;
          holds += info.size;
          continue;
        }
        await unlink(at(entry.name)).then(
          () => {
            removed += 1;
          },
          () => {
            holds += info.size;
          },
        );
      }
      // Files written while this ran were counted as they were written, and are not in the
      // list read at its start: they stay on the count.
      used = holds + Math.max(0, used - before);
      return { removed, kept };
    },
  };
  return store;
}
