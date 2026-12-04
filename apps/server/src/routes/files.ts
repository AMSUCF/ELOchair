import { randomUUID } from "node:crypto";
import {
  canActOnSubmission,
  mayReadFile,
  projectSubmission,
  submissionAccess,
  submissionIssues,
  timingAllows,
} from "@elochair/policy";
import {
  FILE_EXTENSIONS,
  FILE_MEDIA_TYPES,
  FILES,
  FileUploadInput,
  isCallOpen,
  Key,
  type SubmissionFile,
  VersionInput,
} from "@elochair/schema";
import { eq } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { audit } from "../audit";
import type { AppEnv } from "../context";
import { submissionFiles, submissions } from "../db/schema";
import { loadSubmission } from "../repo";
import { sha256Of } from "../services/fileStore";
import {
  letGoFiles,
  logNoRoom,
  readUpload,
  roomFor,
  storedNameIsUsed,
  storedNameOf,
} from "../services/files";
import { cleanImage, ImageRefused } from "../services/images";
import { mutateSubmission, requireVersion, unprocessable } from "../services/mutations";
import { idParam, Refusal, writer } from "./common";

/*
 * A proposal's files (spec 05, §1.5): adding one, taking one off, and handing one out.
 *
 * Adding and removing are changes to the proposal like any other: by its owner, in person, in
 * the call's window (which does not bind a test proposal), on the proposal's version, audited,
 * and submitted work stays valid. Agents never write. The rule is the rule for the rest of the
 * form (canActOnSubmission, "edit"), asked through mutateSubmission under the proposal's row.
 *
 * A file is handed out by one route, to whoever packages/policy says may read it
 * (mayReadFile): never by a path, never by the static file server, never to an agent.
 */

/** The address an upload is sent to. app.ts gives this one route its own limit on a body. */
export const UPLOAD_PATH = /^\/api\/submissions\/[^/]+\/fields\/[^/]+\/files$/;
/** The address a file is read from. app.ts says on every answer from it that it is no page. */
export const FILE_PATH = "/api/submissions/:id/files/:fileId";

/** The header that carries what the picture shows: UTF-8, percent-encoded. */
const DESCRIPTION = "x-file-description";

/** Re-read after a change and project for the viewer. */
async function projected(c: Context<AppEnv>, id: string) {
  const loaded = await loadSubmission(c.get("deps").db, id, "any");
  return loaded ? projectSubmission(c.get("viewer"), loaded.rec) : null;
}

/** What an upload says beside the file: the version in the address, the description in a header. */
function uploadInput(c: Context<AppEnv>) {
  const raw = c.req.header(DESCRIPTION);
  let description: string | undefined;
  try {
    description = raw === undefined ? undefined : decodeURIComponent(raw);
  } catch {
    throw new Refusal(400, "invalid", {
      issues: [{ path: "description", message: "not percent-encoded UTF-8" }],
    });
  }
  // Strict: the address says the version and nothing else. A name for the file is not taken,
  // and neither is a description written where every proxy on the way would log it.
  const query = c.req.query();
  const other = Object.keys(query).filter((key) => key !== "version");
  if (other.length > 0) {
    throw new Refusal(400, "invalid", {
      issues: other.sort().map((path) => ({ path, message: "not part of an upload's address" })),
    });
  }
  return FileUploadInput.parse({ version: query.version, description });
}

export const fileRoutes = new Hono<AppEnv>()
  .post("/:id/fields/:fieldKey/files", async (c) => {
    const viewer = writer(c);
    const deps = c.get("deps");
    const id = idParam(c.req.param("id"));
    const key = Key.safeParse(c.req.param("fieldKey"));
    if (!key.success) throw new Refusal(404, "not_found");
    const fieldKey = key.data;
    const input = uploadInput(c);

    // Everything that can be said without the file is said before any of it is read: who is
    // asking, whether the proposal is theirs to change now, on which version, and whether the
    // field has room. All of it is asked again under the proposal's row, when the row is written.
    const before = await loadSubmission(deps.db, id, "any");
    if (!before || submissionAccess(viewer, before.rec) === "none") {
      throw new Refusal(404, "not_found");
    }
    if (!canActOnSubmission(viewer, before.rec, "edit")) throw new Refusal(403, "forbidden");
    const inTime = timingAllows("edit", {
      test: before.rec.submission.test === true,
      callOpen: isCallOpen(before.conference.config, before.conference.phase, deps.now()),
      phase: before.conference.phase,
    });
    if (!inTime) throw new Refusal(409, "call_closed");
    requireVersion(before.rec, input.version);
    const rules = roomFor(before.conference.config, before.rec, fieldKey, 0);
    const store = deps.files;
    if (!store) throw new Refusal(503, "files_unavailable");

    // Against abuse: so many uploads, and so many bytes, for each person and for each proposal
    // in a window, and so many bytes kept for one person in a day. A refused upload counts
    // like any other. The first refusal in a window is on record, with the limit's name and
    // nothing of the file.
    const hold = async (
      limit: string,
      outcome: "allowed" | "refused_first" | "refused",
      code = "rate_limited",
    ) => {
      if (outcome === "allowed") return;
      if (outcome === "refused_first") {
        await audit(deps.db, viewer, {
          action: "file.upload_rate_limited",
          conferenceId: before.conference.id,
          targetType: "submission",
          targetId: id,
          details: { limit },
        });
      }
      throw new Refusal(
        429,
        code,
        code === "daily_limit" ? { megabytes: FILES.megabytesStoredPerDay } : {},
      );
    };

    // A place among the uploads the server holds at once, before a byte of this one is read
    // and before it is counted: whoever is told to try again in a moment has used up nothing
    // of their own.
    const leave = deps.uploads.enter(viewer.personId);
    if (!leave) {
      c.header("Retry-After", "10");
      throw new Refusal(503, "busy");
    }
    /** What is held for this upload, given back when it ends, however it ends. */
    const giveBack: (() => void)[] = [];
    try {
      await hold("uploads_per_person", deps.limits.uploadsPerPerson.attempt(viewer.personId));
      await hold("uploads_per_proposal", deps.limits.uploadsPerProposal.attempt(id));
      await hold("megabytes_per_person", deps.limits.uploadBytesPerPerson.check(viewer.personId));
      await hold("megabytes_per_proposal", deps.limits.uploadBytesPerProposal.check(id));
      // Room is held for the most this upload could come to store, before a byte of it is
      // read: its field's limit for the picture, and the most a small copy is. It is let in
      // only if the person's day and the whole directory have that room, counting what is
      // held for every upload on its way, and the disk keeps its floor. So none of the three
      // numbers is passed, by one upload or by ten at once. What is held is given back when
      // this ends, however it ends; what was stored is on the counts by then.
      const most = rules.maxBytes + FILES.smallMaxKilobytes * 1024;
      const day = deps.limits.storedBytesPerPerson.reserve(viewer.personId, most);
      await hold("megabytes_stored_per_day", day, "daily_limit");
      giveBack.push(() => deps.limits.storedBytesPerPerson.release(viewer.personId, most));
      const held = await store.reserve(most);
      if (!held.ok) {
        logNoRoom(store, held.room);
        throw new Refusal(503, "files_unavailable");
      }
      giveBack.push(held.release);
      const bytes = await readUpload(c.req.raw, rules.maxBytes);
      deps.limits.uploadBytesPerPerson.spend(viewer.personId, bytes.byteLength);
      deps.limits.uploadBytesPerProposal.spend(id, bytes.byteLength);

      // The kind is found in the bytes, the picture is decoded and written again, and what is
      // kept is that: never the file as it came (services/images.ts).
      const clean = await deps.uploads
        .work(() => cleanImage(bytes, rules.accept))
        .catch((err: unknown) => {
          if (!(err instanceof ImageRefused)) throw err;
          throw new Refusal(422, err.reason, {
            accept: [...rules.accept],
            maxPixels: FILES.maxPixels,
          });
        });
      // Written again, a picture is as a rule smaller than it came. One that is not, and is
      // over the field's limit as it would be stored, is not kept.
      if (clean.data.byteLength > rules.maxBytes) {
        throw new Refusal(413, "too_large", { maxMegabytes: rules.maxMegabytes });
      }

      // What is stored is known afterwards by its SHA-256: of the picture and of its small
      // copy as they are written here, never of the file as it came. Taken from the bytes
      // that are in memory already: nothing is read a second time.
      const sums = { sha256: sha256Of(clean.data), smallSha256: sha256Of(clean.small) };
      // The file first, complete and on the disk; then its row, with the proposal's version.
      const name = await store.put(clean.kind, clean.data, clean.small, deps.now());
      try {
        await mutateSubmission(deps, viewer, id, "edit", async ({ tx, rec, conference, now }) => {
          requireVersion(rec, input.version);
          roomFor(conference.config, rec, fieldKey, clean.data.byteLength);
          const file: SubmissionFile = {
            id: randomUUID(),
            fieldKey,
            kind: clean.kind,
            bytes: clean.data.byteLength,
            width: clean.width,
            height: clean.height,
            description: input.description,
            addedByPersonId: viewer.personId,
            addedAt: now.toISOString(),
          };
          if (rec.submission.status === "submitted") {
            const next = { ...rec.submission, files: [...(rec.submission.files ?? []), file] };
            const issues = submissionIssues(conference.config, next, rec.contributions);
            if (issues.length) unprocessable(issues);
          }
          await tx.insert(submissionFiles).values({
            id: file.id,
            submissionId: id,
            fieldKey,
            kind: file.kind,
            bytes: file.bytes,
            width: file.width,
            height: file.height,
            description: file.description,
            storageName: name,
            addedByPersonId: viewer.personId,
            addedAt: now,
            ...sums,
          });
          await tx
            .update(submissions)
            .set({ version: rec.submission.version + 1, updatedAt: now })
            .where(eq(submissions.id, id));
          // What was added, in numbers: never the file, its description, or any name it had.
          await audit(tx, viewer, {
            action: "file.added",
            conferenceId: conference.id,
            targetType: "submission",
            targetId: id,
            details: {
              fileId: file.id,
              field: fieldKey,
              kind: file.kind,
              bytes: file.bytes,
              width: file.width,
              height: file.height,
            },
          });
        });
        // What this person has put on the disk today, as it is stored: the picture and its
        // small copy. It counts from now, whether or not they take the picture off again.
        deps.limits.storedBytesPerPerson.spend(
          viewer.personId,
          clean.data.byteLength + clean.small.byteLength,
        );
      } catch (err) {
        // Its row was not written, so the file goes at once. Should the database not say
        // whether it was (the connection went at the very end), the file stays: a row may name
        // it, and if none does the sweep removes it in a day.
        const named = await storedNameIsUsed(deps.db, name).catch(() => true);
        if (!named) await store.discard(name);
        throw err;
      }
    } finally {
      for (const give of giveBack) give();
      leave();
    }
    return c.json(await projected(c, id), 201);
  })

  .delete("/:id/files/:fileId", async (c) => {
    const viewer = writer(c);
    const deps = c.get("deps");
    const { version } = VersionInput.parse(await c.req.json());
    const id = idParam(c.req.param("id"));
    const fileId = idParam(c.req.param("fileId"));
    await mutateSubmission(deps, viewer, id, "edit", async ({ tx, rec, conference, now }) => {
      requireVersion(rec, version);
      const files = rec.submission.files ?? [];
      const file = files.find((f) => f.id === fileId);
      if (!file) throw new Refusal(404, "not_found");
      if (rec.submission.status === "submitted") {
        // Submitted work stays valid: a required files field is not emptied.
        const next = { ...rec.submission, files: files.filter((f) => f.id !== fileId) };
        const issues = submissionIssues(conference.config, next, rec.contributions);
        if (issues.length) unprocessable(issues);
      }
      // The row goes now; the file leaves the disk a day later (services/fileStore.ts).
      await letGoFiles(tx, deps.files, [fileId], now);
      await tx
        .update(submissions)
        .set({ version: rec.submission.version + 1, updatedAt: now })
        .where(eq(submissions.id, id));
      await audit(tx, viewer, {
        action: "file.removed",
        conferenceId: conference.id,
        targetType: "submission",
        targetId: id,
        details: { fileId, field: file.fieldKey },
      });
    });
    return c.json(await projected(c, id));
  })

  .get("/:id/files/:fileId", async (c) => {
    // Decided by who is asking before anything is looked up, so that the answer to an agent
    // and to someone who is not signed in is the same for every address.
    const viewer = c.get("viewer");
    if (viewer.kind === "agent") throw new Refusal(403, "files_not_for_agents");
    if (viewer.kind !== "person") throw new Refusal(401, "unauthenticated");
    const deps = c.get("deps");
    const id = idParam(c.req.param("id"));
    const fileId = idParam(c.req.param("fileId"));
    const loaded = await loadSubmission(deps.db, id, "any");
    // One answer for a proposal that is not there, one this person is not shown, a file that
    // is not this proposal's, and a file of a field this person is not given.
    if (!loaded || !mayReadFile(viewer, loaded.rec, fileId)) throw new Refusal(404, "not_found");
    // Asked after the question above and never before it: the small copy is the same picture,
    // given to the same people, by this route and no other.
    const size = c.req.query("size");
    if (size !== undefined && size !== "small") throw new Refusal(404, "not_found");
    const file = loaded.rec.submission.files?.find((f) => f.id === fileId);
    const store = deps.files;
    const name = file && store ? await storedNameOf(deps.db, fileId) : null;
    // A picture whose small copy is not there is given whole: the list still shows it.
    const small = size && name && store ? await store.open(name, "small") : null;
    const sent = small ?? (name && store ? await store.open(name) : null);
    if (!file || !sent) throw new Refusal(404, "not_found");
    const kind = small ? "webp" : file.kind;
    // The whole file, every time: a request for a part of it, or for it "if changed", is
    // answered like any other, after the same question. What a browser is told about it is
    // what was found on arrival, and that it is to be shown inside a page or saved, never
    // opened as a page of its own (app.ts adds the rest to every answer from this address).
    // Sent a piece at a time from the open file, never read whole into memory; the file is
    // closed when the last piece has gone, and when whoever asked goes away before that.
    return new Response(sent.body, {
      status: 200,
      headers: {
        "Content-Type": FILE_MEDIA_TYPES[kind],
        "Content-Length": String(sent.size),
        "Content-Disposition": `attachment; filename="picture-${fileId.slice(0, 8)}${small ? "-small" : ""}.${FILE_EXTENSIONS[kind]}"`,
        "Accept-Ranges": "none",
      },
    });
  });
