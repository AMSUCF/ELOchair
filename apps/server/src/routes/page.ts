import { randomUUID } from "node:crypto";
import {
  canEditPage,
  type PersonViewer,
  pageImageAccess,
  projectPageDraft,
  projectPublicPage,
  seesConference,
} from "@elochair/policy";
import {
  FILE_EXTENSIONS,
  FILE_KINDS,
  FILE_MEDIA_TYPES,
  FILES,
  FileDescription,
  MEGABYTE,
  PAGE,
  PageDraftInput,
  PageVersionInput,
} from "@elochair/schema";
import { type Context, Hono } from "hono";
import { audit } from "../audit";
import type { AppEnv } from "../context";
import type { Db } from "../db/client";
import { pageImages } from "../db/schema";
import { type ConferenceRow, getConference } from "../repo";
import { sha256Of } from "../services/fileStore";
import { logNoRoom, readUpload } from "../services/files";
import { cleanImage, ImageRefused } from "../services/images";
import {
  countPageImages,
  holdPage,
  loadPageRecord,
  pageImageFile,
  pageImageNameIsUsed,
  publishPage,
  resetDraft,
  restorePreviousPage,
  saveDraft,
} from "../services/page";
import { stillChair } from "../services/roles";
import { idParam, Refusal, writer } from "./common";
import { chairInPerson } from "./conferences";

/*
 * A conference's own page (spec 06), mounted at /api/conferences/:slug/page.
 *
 * - GET /                  the published page, for everyone who may see the conference
 * - GET /draft             the draft and what surrounds it, for a chair in person
 * - PUT /draft             save the draft
 * - POST /publish          the draft becomes the public page
 * - POST /restore          bring back the previous public page
 * - POST /reset            start the draft again from the public page
 * - POST /images           add a picture (the body is the file)
 * - GET /images/:imageId   a picture: public while the published page uses it
 *
 * Who may do which is packages/policy/src/page.ts. Every write is for a chair of the
 * conference in person: an agent is refused whatever its tier, and so is everyone else.
 */

/** The address a picture for a page is sent to: an upload, like a proposal's (app.ts). */
export const PAGE_UPLOAD_PATH = /^\/api\/conferences\/[^/]+\/page\/images$/;
/** The address a page's picture is read from. app.ts says on every answer that it is no page. */
export const PAGE_IMAGE_PATH = "/api/conferences/:slug/page/images/:imageId";
/** The address a draft is saved to: a whole page, which is more than other requests carry. */
export const PAGE_DRAFT_PATH = /^\/api\/conferences\/[^/]+\/page\/draft$/;

/** The header that carries what the picture shows: UTF-8, percent-encoded. */
const DESCRIPTION = "x-file-description";

/** A chair of the conference in person, who may change its page; or a refusal. */
async function editor(c: Context<AppEnv>): Promise<{ viewer: PersonViewer; k: ConferenceRow }> {
  const { viewer, k } = await chairInPerson(c);
  if (!canEditPage(viewer, k.id)) throw new Refusal(403, "forbidden");
  return { viewer, k };
}

/** The editor's view, read again after a change. */
async function draftView(c: Context<AppEnv>, viewer: PersonViewer, k: ConferenceRow) {
  const view = projectPageDraft(viewer, await loadPageRecord(c.get("deps").db, k));
  if (!view) throw new Refusal(403, "forbidden");
  return view;
}

/** What a change needs from the request: who, which conference, on which version, when. */
function changeOf(c: Context<AppEnv>, viewer: PersonViewer, k: ConferenceRow, version: number) {
  const deps = c.get("deps");
  return { db: deps.db, files: deps.files, viewer, k, version, now: deps.now() };
}

export const pageRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const k = await getConference(c.get("deps").db, c.req.param("slug") ?? "");
    const viewer = c.get("viewer");
    // A draft conference does not exist for people who cannot see it.
    if (!k || !seesConference(viewer, k)) throw new Refusal(404, "not_found");
    const view = projectPublicPage(viewer, await loadPageRecord(c.get("deps").db, k));
    if (!view) throw new Refusal(404, "not_found");
    return c.json(view);
  })

  .get("/draft", async (c) => {
    const { viewer, k } = await editor(c);
    return c.json(await draftView(c, viewer, k));
  })

  .put("/draft", async (c) => {
    const { viewer, k } = await editor(c);
    writer(c);
    const input = PageDraftInput.parse(await c.req.json());
    await saveDraft(changeOf(c, viewer, k, input.version), input.page);
    return c.json(await draftView(c, viewer, k));
  })

  .post("/publish", async (c) => {
    const { viewer, k } = await editor(c);
    writer(c);
    const { version } = PageVersionInput.parse(await c.req.json());
    await publishPage(changeOf(c, viewer, k, version));
    return c.json(await draftView(c, viewer, k));
  })

  .post("/restore", async (c) => {
    const { viewer, k } = await editor(c);
    writer(c);
    const { version } = PageVersionInput.parse(await c.req.json());
    await restorePreviousPage(changeOf(c, viewer, k, version));
    return c.json(await draftView(c, viewer, k));
  })

  .post("/reset", async (c) => {
    const { viewer, k } = await editor(c);
    writer(c);
    const { version } = PageVersionInput.parse(await c.req.json());
    await resetDraft(changeOf(c, viewer, k, version));
    return c.json(await draftView(c, viewer, k));
  })

  /*
   * A picture for the page: the pipeline of a proposal's picture (spec 05, §1.5), step for
   * step. Everything that can be refused without the file is refused before a byte of it is
   * read; the kind is found in the bytes; the picture is decoded and written again with
   * nothing hidden in it, and a small copy is made of that; what is kept is never the file as
   * it came. It carries no name, and the description is required: it is where the picture's
   * text alternative begins.
   */
  .post("/images", async (c) => {
    const { viewer, k } = await editor(c);
    writer(c);
    const deps = c.get("deps");
    const raw = c.req.header(DESCRIPTION);
    let said: string | undefined;
    try {
      said = raw === undefined ? undefined : decodeURIComponent(raw);
    } catch {
      throw new Refusal(400, "invalid", {
        issues: [{ path: "description", message: "not percent-encoded UTF-8" }],
      });
    }
    // Strict: the address says nothing. A name for the file is not taken.
    const other = Object.keys(c.req.query());
    if (other.length > 0) {
      throw new Refusal(400, "invalid", {
        issues: other.sort().map((path) => ({ path, message: "not part of an upload's address" })),
      });
    }
    const description = FileDescription.parse(said);
    const store = deps.files;
    if (!store) throw new Refusal(503, "files_unavailable");
    if ((await countPageImages(deps.db, k.id)) >= PAGE.maxImages) {
      throw new Refusal(409, "too_many_pictures", { max: PAGE.maxImages });
    }
    const maxBytes = PAGE.maxMegabytes * MEGABYTE;

    const hold = (outcome: "allowed" | "refused_first" | "refused", code = "rate_limited") => {
      if (outcome === "allowed") return;
      throw new Refusal(
        429,
        code,
        code === "daily_limit" ? { megabytes: FILES.megabytesStoredPerDay } : {},
      );
    };
    // A place among the uploads the server holds at once, before a byte is read or counted.
    const leave = deps.uploads.enter(viewer.personId);
    if (!leave) {
      c.header("Retry-After", "10");
      throw new Refusal(503, "busy");
    }
    const giveBack: (() => void)[] = [];
    let added: { id: string; kind: string; bytes: number; width: number; height: number };
    try {
      hold(deps.limits.uploadsPerPerson.attempt(viewer.personId));
      hold(deps.limits.uploadBytesPerPerson.check(viewer.personId));
      // Room is held for the most this upload could come to store, before any of it is read,
      // and given back when this ends, however it ends (routes/files.ts says why).
      const most = maxBytes + FILES.smallMaxKilobytes * 1024;
      hold(deps.limits.storedBytesPerPerson.reserve(viewer.personId, most), "daily_limit");
      giveBack.push(() => deps.limits.storedBytesPerPerson.release(viewer.personId, most));
      const held = await store.reserve(most);
      if (!held.ok) {
        logNoRoom(store, held.room);
        throw new Refusal(503, "files_unavailable");
      }
      giveBack.push(held.release);
      const bytes = await readUpload(c.req.raw, maxBytes);
      deps.limits.uploadBytesPerPerson.spend(viewer.personId, bytes.byteLength);

      const clean = await deps.uploads
        .work(() => cleanImage(bytes, FILE_KINDS))
        .catch((err: unknown) => {
          if (!(err instanceof ImageRefused)) throw err;
          throw new Refusal(422, err.reason, {
            accept: [...FILE_KINDS],
            maxPixels: FILES.maxPixels,
          });
        });
      if (clean.data.byteLength > maxBytes) {
        throw new Refusal(413, "too_large", { maxMegabytes: PAGE.maxMegabytes });
      }
      const sums = { sha256: sha256Of(clean.data), smallSha256: sha256Of(clean.small) };
      // The file first, complete and on the disk; then its row.
      const name = await store.put(clean.kind, clean.data, clean.small, deps.now());
      const id = randomUUID();
      try {
        await deps.db.transaction(async (txRaw) => {
          const tx = txRaw as unknown as Db;
          const actor = await stillChair(tx, viewer, k.id);
          // How many pictures the conference may hold is counted here, under the page's
          // row: two chairs who each add one at the same moment are counted one after the
          // other, and the one that would be over is refused. (Asked above too, before the
          // file was read, so that a page that is full costs nobody an upload.)
          await holdPage(tx, k.id, deps.now());
          if ((await countPageImages(tx, k.id)) >= PAGE.maxImages) {
            throw new Refusal(409, "too_many_pictures", { max: PAGE.maxImages });
          }
          await tx.insert(pageImages).values({
            id,
            conferenceId: k.id,
            kind: clean.kind,
            bytes: clean.data.byteLength,
            width: clean.width,
            height: clean.height,
            description,
            storageName: name,
            addedByPersonId: actor.personId,
            addedAt: deps.now(),
            ...sums,
          });
          // In numbers: never the picture, or what was written of it.
          await audit(tx, actor, {
            action: "page.picture_added",
            conferenceId: k.id,
            targetType: "conference",
            targetId: k.id,
            details: {
              imageId: id,
              kind: clean.kind,
              bytes: clean.data.byteLength,
              width: clean.width,
              height: clean.height,
            },
          });
        });
        deps.limits.storedBytesPerPerson.spend(
          viewer.personId,
          clean.data.byteLength + clean.small.byteLength,
        );
      } catch (err) {
        // Its row was not written, so the file goes at once; if the database does not say,
        // it stays, and the sweep removes it in a day where no row names it.
        const named = await pageImageNameIsUsed(deps.db, name).catch(() => true);
        if (!named) await store.discard(name);
        throw err;
      }
      added = {
        id,
        kind: clean.kind,
        bytes: clean.data.byteLength,
        width: clean.width,
        height: clean.height,
      };
    } finally {
      for (const give of giveBack) give();
      leave();
    }
    return c.json({ ...added, description }, 201);
  })

  .get("/images/:imageId", async (c) => {
    const deps = c.get("deps");
    const viewer = c.get("viewer");
    const k = await getConference(deps.db, c.req.param("slug") ?? "");
    const imageId = idParam(c.req.param("imageId"));
    // One answer for a conference that is not there or not shown to whoever asks, a picture
    // that is not this conference's, and one that no published page uses.
    if (!k) throw new Refusal(404, "not_found");
    const access = pageImageAccess(viewer, await loadPageRecord(deps.db, k), imageId);
    if (access === "none") throw new Refusal(404, "not_found");
    // Asked after the question above, never before it: the small copy is the same picture.
    const size = c.req.query("size");
    if (size !== undefined && size !== "small") throw new Refusal(404, "not_found");
    const store = deps.files;
    const file = store ? await pageImageFile(deps.db, k.id, imageId) : null;
    const small = size && file && store ? await store.open(file.name, "small") : null;
    const sent = small ?? (file && store ? await store.open(file.name) : null);
    if (!file || !sent) throw new Refusal(404, "not_found");
    const kind = small ? "webp" : file.kind;
    const sum = small ? file.smallSha256 : file.sha256;
    // A picture that someone with no session is given is the same for everyone: a browser,
    // and whatever is on the way, may keep it for a while, and asks again by what the picture
    // is (its SHA-256), so that one taken off the page stops being shown within the hour.
    // Every other answer (a chair's picture that no public page shows, a picture of a
    // conference that is still a draft) is the asker's alone and is kept by nothing: what
    // "public" means is decided by the policy, for nobody in particular, never by who asks.
    const headers: Record<string, string> = {
      "Content-Type": FILE_MEDIA_TYPES[kind],
      "Content-Disposition": `inline; filename="picture-${imageId.slice(0, 8)}${small ? "-small" : ""}.${FILE_EXTENSIONS[kind]}"`,
      "Accept-Ranges": "none",
      "Cache-Control":
        access === "public" ? `public, max-age=${PAGE.publicCacheSeconds}` : "private, no-store",
      "Cross-Origin-Resource-Policy": access === "public" ? "cross-origin" : "same-origin",
      // A practice conference's pictures (spec 07) are no more a crawler's than its pages.
      ...(k.practiceOf ? { "X-Robots-Tag": "noindex" } : {}),
    };
    if (access === "public" && sum) {
      headers.ETag = `"${sum}"`;
      if (c.req.header("if-none-match") === headers.ETag) {
        await sent.body.cancel().catch(() => {});
        return new Response(null, { status: 304, headers });
      }
    }
    return new Response(sent.body, {
      status: 200,
      headers: { ...headers, "Content-Length": String(sent.size) },
    });
  });
