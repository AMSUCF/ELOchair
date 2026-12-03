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
import { eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { submissionFiles } from "../db/schema";
import { Refusal } from "../routes/common";
import type { FileStore } from "./fileStore";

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

/** Seconds a whole upload may take to arrive before the server stops waiting for it. */
export const UPLOAD_SECONDS = 120;

/**
 * Read an upload's body into memory, never more than `maxBytes` of it: the bytes are counted
 * as they arrive, and the reading stops at the first one over. Nothing else reads an upload
 * (app.ts puts no other limit on this route, since that would read the body first). What the request says its
 * length is decides nothing in its favour: a length over the limit is refused before anything
 * is read, and a length under it is not believed. A body that does not arrive within
 * `withinMs` is given up on.
 */
export async function readUpload(
  request: Request,
  maxBytes: number,
  withinMs: number = UPLOAD_SECONDS * 1000,
): Promise<Buffer> {
  const tooLarge = () =>
    new Refusal(413, "too_large", { maxMegabytes: Math.floor(maxBytes / MEGABYTE) });
  const declared = request.headers.get("content-length");
  if (declared !== null && /^\d+$/.test(declared) && Number(declared) > maxBytes) throw tooLarge();
  if (!request.body) throw new Refusal(400, "empty_file");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const deadline = Date.now() + withinMs;
  try {
    for (;;) {
      const left = deadline - Date.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<"late">((resolve) => {
        timer = setTimeout(() => resolve("late"), Math.max(left, 0));
      });
      const next = await Promise.race([reader.read(), late]);
      clearTimeout(timer);
      if (next === "late") throw new Refusal(408, "upload_timeout");
      if (next.done) break;
      total += next.value.byteLength;
      if (total > maxBytes) throw tooLarge();
      chunks.push(next.value);
    }
  } catch (err) {
    await reader.cancel().catch(() => {});
    if (err instanceof Refusal) throw err;
    throw new Refusal(400, "upload_interrupted");
  }
  if (total === 0) throw new Refusal(400, "empty_file");
  return Buffer.concat(chunks, total);
}
