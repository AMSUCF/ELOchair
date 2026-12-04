import type { SubmissionRecord } from "@elochair/policy";
import {
  type ConferenceConfig,
  FILES,
  type FileKind,
  fileRules,
  findType,
  MEGABYTE,
  type SubmissionFile,
} from "@elochair/schema";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { Db } from "../db/client";
import { pageImages, submissionFiles } from "../db/schema";
import { Refusal } from "../routes/common";
import { type FileStore, type Room, smallNameOf } from "./fileStore";

/*
 * A proposal's files (spec 05, §1.5): the rows, and what an upload is held to before and
 * while it is read. Who may add, remove or read a file is packages/policy's to say; where the
 * bytes are kept is services/fileStore.ts; what happens to a picture is services/images.ts.
 */

type FileRow = typeof submissionFiles.$inferSelect;

/** A row as the record the policy is handed: never the file's name on the disk. */
export const toSubmissionFile = (r: FileRow): SubmissionFile => ({
  id: r.id,
  fieldKey: r.fieldKey,
  kind: r.kind as FileKind,
  bytes: r.bytes,
  width: r.width,
  height: r.height,
  description: r.description,
  addedByPersonId: r.addedByPersonId,
  addedAt: r.addedAt.toISOString(),
});

/** The files of some proposals, each proposal's in the order they were added. */
export async function loadFiles(
  db: Db,
  submissionIds: string[],
): Promise<Map<string, SubmissionFile[]>> {
  const out = new Map<string, SubmissionFile[]>();
  if (submissionIds.length === 0) return out;
  const rows = await db
    .select()
    .from(submissionFiles)
    .where(inArray(submissionFiles.submissionId, submissionIds))
    .orderBy(submissionFiles.seq);
  for (const row of rows) {
    out.set(row.submissionId, [...(out.get(row.submissionId) ?? []), toSubmissionFile(row)]);
  }
  return out;
}

/**
 * Whether a proposal has room for one more file under a field, as things stand: the field is
 * a files field of its format, it holds fewer files than it takes, and the proposal is within
 * what one proposal may hold in number and, with `adding` bytes more, on the disk. Asked
 * before an upload is read, and again under the proposal's row when its row is written.
 */
export function roomFor(
  config: ConferenceConfig,
  rec: SubmissionRecord,
  fieldKey: string,
  adding: number,
): ReturnType<typeof fileRules> {
  const field = findType(config, rec.submission.typeKey)?.fields.find(
    (f) => f.key === fieldKey && f.kind === "files",
  );
  // A field the format does not have, or one that takes no files: nothing is there to add to.
  if (!field) throw new Refusal(404, "not_found");
  const rules = fileRules(field);
  const files = rec.submission.files ?? [];
  const here = files.filter((f) => f.fieldKey === fieldKey).length;
  if (here >= rules.maxFiles) throw new Refusal(422, "field_full", { max: rules.maxFiles });
  const stored = files.reduce((sum, f) => sum + f.bytes, 0);
  if (
    files.length >= FILES.maxFilesPerProposal ||
    stored + adding > FILES.maxProposalMegabytes * MEGABYTE
  ) {
    throw new Refusal(422, "proposal_full", {
      maxFiles: FILES.maxFilesPerProposal,
      maxMegabytes: FILES.maxProposalMegabytes,
    });
  }
  return rules;
}

/**
 * These files are no longer the proposal's: their rows go now, and the day their files stay
 * on the disk begins (FileStore.markRemoved). Run inside the transaction that removes them.
 * Returns how many rows went.
 */
export async function letGoFiles(
  tx: Db,
  store: FileStore | null,
  fileIds: string[],
  now: Date,
): Promise<number> {
  if (fileIds.length === 0) return 0;
  const gone = await tx
    .delete(submissionFiles)
    .where(inArray(submissionFiles.id, fileIds))
    .returning({ name: submissionFiles.storageName });
  await store?.markRemoved(
    gone.map((g) => g.name),
    now,
  );
  return gone.length;
}

/**
 * The proposals themselves are about to be deleted, and their files' rows with them (the
 * foreign key): the day their files stay on the disk begins now. Run inside the transaction
 * that deletes the proposals, before the delete.
 */
export async function letGoFilesOf(
  tx: Db,
  store: FileStore | null,
  submissionIds: string[],
  now: Date,
): Promise<void> {
  if (!store || submissionIds.length === 0) return;
  const rows = await tx
    .select({ name: submissionFiles.storageName })
    .from(submissionFiles)
    .where(inArray(submissionFiles.submissionId, submissionIds));
  await store.markRemoved(
    rows.map((r) => r.name),
    now,
  );
}

/** A file's name on the disk, by the row's id: read only where a file is about to be sent. */
export async function storedNameOf(db: Db, fileId: string): Promise<string | null> {
  const [row] = await db
    .select({ name: submissionFiles.storageName })
    .from(submissionFiles)
    .where(eq(submissionFiles.id, fileId));
  return row?.name ?? null;
}

/** Whether a row names this file on the disk. */
export async function storedNameIsUsed(db: Db, name: string): Promise<boolean> {
  const [row] = await db
    .select({ id: submissionFiles.id })
    .from(submissionFiles)
    .where(eq(submissionFiles.storageName, name));
  return row !== undefined;
}

/**
 * Give a SHA-256 to every file whose row has none (the picture's, its small copy's, or both),
 * from the file as it is on the disk now. A row has none where it was written before the two
 * columns came, or by a version of the app from before them, which goes on running on a
 * database that has them. Run when the server starts, before anything is served; on a
 * database this version has always written to there is nothing to do.
 * - A hash that is recorded is never written again: only a column that is still empty is
 *   filled (the update says so itself), so two runs at once, and a run after an upload, are
 *   safe.
 * - A picture that is not on the disk, or cannot be read, keeps its empty column and is
 *   returned in `lacking`: nothing is made up for it, the next start tries again, and the
 *   backup that names it fails and says which. A small copy that is not there is no fault (a
 *   picture without one is still a picture): its column stays empty.
 * What this records is the file as it is today: a file that was damaged before it was hashed
 * is hashed as it is.
 */
export async function recordMissingHashes(
  db: Db,
  store: FileStore,
): Promise<{ recorded: number; lacking: string[] }> {
  const rows = await db
    .select({
      id: submissionFiles.id,
      name: submissionFiles.storageName,
      sha256: submissionFiles.sha256,
      smallSha256: submissionFiles.smallSha256,
    })
    .from(submissionFiles)
    .where(or(isNull(submissionFiles.sha256), isNull(submissionFiles.smallSha256)))
    .orderBy(submissionFiles.seq);
  let recorded = 0;
  const lacking: string[] = [];
  for (const row of rows) {
    if (row.sha256 === null) {
      const sha256 = await store.hashOf(row.name).catch(() => null);
      if (sha256 === null) {
        lacking.push(row.name);
      } else {
        await db
          .update(submissionFiles)
          .set({ sha256 })
          .where(and(eq(submissionFiles.id, row.id), isNull(submissionFiles.sha256)));
        recorded += 1;
      }
    }
    if (row.smallSha256 === null) {
      const smallSha256 = await store.hashOf(row.name, "small").catch(() => null);
      if (smallSha256 !== null) {
        await db
          .update(submissionFiles)
          .set({ smallSha256 })
          .where(and(eq(submissionFiles.id, row.id), isNull(submissionFiles.smallSha256)));
      }
    }
  }
  return { recorded, lacking };
}

/**
 * Read every stored picture, and its small copy, back from the disk and hold it to the
 * SHA-256 in its row: for an operator who wants to know that the files on the server are the
 * ones that were stored (`check-files`). It changes nothing and puts nothing right.
 * - `wrong`: a picture that is not on the disk or cannot be read (`missing`), and a picture
 *   or a small copy that is not the file that was stored (`changed`).
 * - `unhashed`: pictures that are there and whose rows have no SHA-256 yet.
 * A small copy that is gone is no fault: a picture without one is still a picture.
 */
export async function checkFiles(
  db: Db,
  store: FileStore,
): Promise<{
  checked: number;
  unhashed: number;
  wrong: { name: string; why: "missing" | "changed" }[];
}> {
  const rows: { name: string; sha256: string | null; smallSha256: string | null }[] = [
    ...(await db
      .select({
        name: submissionFiles.storageName,
        sha256: submissionFiles.sha256,
        smallSha256: submissionFiles.smallSha256,
      })
      .from(submissionFiles)
      .orderBy(submissionFiles.seq)),
    // The pictures of the conferences' own pages (spec 06, §1.4) are stored files like any.
    ...(await db
      .select({
        name: pageImages.storageName,
        sha256: pageImages.sha256,
        smallSha256: pageImages.smallSha256,
      })
      .from(pageImages)
      .orderBy(pageImages.seq)),
  ];
  let checked = 0;
  let unhashed = 0;
  const wrong: { name: string; why: "missing" | "changed" }[] = [];
  for (const row of rows) {
    const found = await store.hashOf(row.name).catch(() => null);
    if (found === null) wrong.push({ name: row.name, why: "missing" });
    else if (row.sha256 === null) unhashed += 1;
    else if (found !== row.sha256) wrong.push({ name: row.name, why: "changed" });
    else checked += 1;
    if (row.smallSha256 === null) continue;
    const small = await store.hashOf(row.name, "small").catch(() => null);
    if (small !== null && small !== row.smallSha256) {
      wrong.push({ name: smallNameOf(row.name), why: "changed" });
    }
  }
  return { checked, unhashed, wrong };
}

/**
 * How many uploads are on their way at one moment, for the whole server. An upload holds its
 * file in memory while it is read and worked on, and decoding a picture is the costly part,
 * so both are bounded here, in memory, as the rate limits are:
 * - `enter`: a place for one upload, before any of its body is read. There are FILES.atOnce +
 *   FILES.waiting places, and one person holds FILES.perPersonAtOnce of them; with none free
 *   the upload is refused at once (503 `busy`) and nothing of it is read.
 * - `work`: the turn to decode and write a picture again. FILES.atOnce at a time; the others
 *   that hold a place wait.
 */
export class UploadDesk {
  private inFlight = 0;
  private readonly byPerson = new Map<string, number>();
  private working = 0;
  private readonly queue: (() => void)[] = [];

  constructor(
    private readonly atOnce: number = FILES.atOnce,
    private readonly places: number = FILES.atOnce + FILES.waiting,
    private readonly perPerson: number = FILES.perPersonAtOnce,
  ) {}

  /** Take a place, or null where there is none. Call what is returned to give it back. */
  enter(personId: string): (() => void) | null {
    const mine = this.byPerson.get(personId) ?? 0;
    if (this.inFlight >= this.places || mine >= this.perPerson) return null;
    this.inFlight += 1;
    this.byPerson.set(personId, mine + 1);
    let left = false;
    return () => {
      if (left) return;
      left = true;
      this.inFlight -= 1;
      const still = (this.byPerson.get(personId) ?? 1) - 1;
      if (still <= 0) this.byPerson.delete(personId);
      else this.byPerson.set(personId, still);
    };
  }

  /** Run `fn` when it is its turn. A turn that ends is handed straight to whoever waits. */
  async work<T>(fn: () => Promise<T>): Promise<T> {
    if (this.working >= this.atOnce) await new Promise<void>((turn) => this.queue.push(turn));
    else this.working += 1;
    try {
      return await fn();
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.working -= 1;
    }
  }

  /** Uploads that hold a place now. */
  get busy(): number {
    return this.inFlight;
  }
}

/** Seconds a whole upload may take to arrive, at the very most, whatever its field takes. */
export const UPLOAD_SECONDS = 120;

/** How fast a body has to keep arriving: `bytes` at least in every `everyMs`. */
export type Pace = { everyMs: number; bytes: number };
export const UPLOAD_PACE: Pace = {
  everyMs: FILES.stallSeconds * 1000,
  bytes: FILES.minKilobytesPerStall * 1024,
};

/**
 * How long an upload of up to `maxBytes` may take in all: what the slowest pace that is let
 * through needs for a body of that size, and one stretch more; never over UPLOAD_SECONDS. A
 * field that takes one megabyte gives a body 46 seconds, one that takes ten the 120.
 */
export function uploadMs(maxBytes: number, pace: Pace = UPLOAD_PACE): number {
  const atTheFloor = Math.ceil(maxBytes / pace.bytes) * pace.everyMs + pace.everyMs;
  return Math.min(UPLOAD_SECONDS * 1000, atTheFloor);
}

/**
 * Read an upload's body into memory, never more than `maxBytes` of it: the bytes are counted
 * as they arrive, and the reading stops at the first one over. Nothing else reads an upload
 * (app.ts puts no other limit on this route, since that would read the body first). What the
 * request says its length is decides nothing in its favour: a length over the limit is
 * refused before anything is read, and a length under it is not believed.
 *
 * A body has to keep arriving. One that delivers fewer than `pace.bytes` in a stretch of
 * `pace.everyMs` before it is complete is given up on, and so is one that has not arrived
 * within `withinMs`: a place among the uploads is not held by a body that trickles.
 */
export async function readUpload(
  request: Request,
  maxBytes: number,
  withinMs: number = uploadMs(maxBytes),
  pace: Pace = UPLOAD_PACE,
): Promise<Buffer> {
  const tooLarge = () =>
    new Refusal(413, "too_large", { maxMegabytes: Math.floor(maxBytes / MEGABYTE) });
  const declared = request.headers.get("content-length");
  if (declared !== null && /^\d+$/.test(declared) && Number(declared) > maxBytes) throw tooLarge();
  if (!request.body) throw new Refusal(400, "empty_file");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const started = Date.now();
  const deadline = started + withinMs;
  /** When the stretch that is being counted ends, and what has arrived in it. */
  let stretchEnds = started + pace.everyMs;
  let inStretch = 0;
  // One read is asked for at a time, and waited for across the ends of stretches.
  let pending: ReturnType<typeof reader.read> | null = null;
  try {
    for (;;) {
      pending ??= reader.read();
      const until = Math.min(deadline, stretchEnds) - Date.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<"late">((resolve) => {
        timer = setTimeout(() => resolve("late"), Math.max(until, 0));
      });
      const next = await Promise.race([pending, late]);
      clearTimeout(timer);
      if (next !== "late") {
        pending = null;
        if (next.done) break;
        total += next.value.byteLength;
        inStretch += next.value.byteLength;
        if (total > maxBytes) throw tooLarge();
        chunks.push(next.value);
      }
      const now = Date.now();
      if (now >= deadline) throw new Refusal(408, "upload_timeout");
      // Every stretch that has ended is held to the pace: the one the bytes fell in, and
      // any that went by with nothing at all.
      while (now >= stretchEnds) {
        if (inStretch < pace.bytes) throw new Refusal(408, "upload_timeout");
        inStretch = 0;
        stretchEnds += pace.everyMs;
      }
    }
  } catch (err) {
    await reader.cancel().catch(() => {});
    if (err instanceof Refusal) throw err;
    throw new Refusal(400, "upload_interrupted");
  }
  if (total === 0) throw new Refusal(400, "empty_file");
  return Buffer.concat(chunks, total);
}

/** When each reason for taking no file was last written to the log. */
const saidNoRoom = new Map<Room, number>();

/**
 * Say in the log why no file is being taken, where an operator will see it: once a minute at
 * most for each reason, however many uploads are refused.
 */
export function logNoRoom(store: FileStore, room: Exclude<Room, "ok">, now = Date.now()): void {
  if (now - (saidNoRoom.get(room) ?? Number.NEGATIVE_INFINITY) < 60_000) return;
  saidNoRoom.set(room, now);
  const { maxTotalMegabytes, minFreeMegabytes } = store.limits;
  const why =
    room === "store_full"
      ? `the directory of files (${store.dir}) holds ${Math.round(store.usedBytes() / MEGABYTE)} MB, with ${Math.round(store.reservedBytes() / MEGABYTE)} MB more held for uploads on their way, and may hold ${maxTotalMegabytes} MB in all (FILES_MAX_TOTAL_MB): there is no room for another picture. Removed files leave it a day after they were removed; raise the number in deploy/.env if the disk has the room`
      : room === "disk_low"
        ? `another picture would leave fewer than ${minFreeMegabytes} MB free on the disk that holds ${store.dir} (FILES_MIN_FREE_MB)`
        : `the free space on the disk that holds ${store.dir} cannot be read`;
  console.error(`files: no file is being taken: ${why}`);
}
