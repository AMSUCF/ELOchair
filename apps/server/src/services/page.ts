import { createHash } from "node:crypto";
import type { PageImage, PageRecord, PersonViewer } from "@elochair/policy";
import {
  ConferenceLook,
  ConferencePage,
  EMPTY_PAGE,
  type FileKind,
  PAGE,
  pageImageIds,
  pageProblems,
  publishProblems,
} from "@elochair/schema";
import { and, eq, inArray, lt, notInArray, sql } from "drizzle-orm";
import { audit } from "../audit";
import type { Db } from "../db/client";
import { conferenceLooks, conferencePages, pageImages } from "../db/schema";
import type { ConferenceRow } from "../repo";
import { Refusal } from "../routes/common";
import type { FileStore } from "./fileStore";
import { stillChair } from "./roles";

/*
 * A conference's own page (spec 06): the draft its chairs change, the page everyone is shown,
 * and the page that was shown before it.
 *
 * Every change is one transaction that reads the chair again under the conference's roles lock
 * (stillChair) and then holds the page's row, the last lock in the one order of
 * services/roles.ts: nothing else is taken after it. A change names the version of the row it
 * was made on and is refused where the row has moved on (409 `stale`), so two chairs editing
 * at once never overwrite each other silently. Every change is audited, with numbers and
 * never a word of the page.
 */

type PageRow = typeof conferencePages.$inferSelect;
type ImageRow = typeof pageImages.$inferSelect;

/** A value as JSON with its keys in order, so that two equal pages are the same text. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

/** The SHA-256 of a page, whichever order its parts were written in. */
export const pageSha256 = (page: ConferencePage): string =>
  createHash("sha256").update(canonical(page)).digest("hex");

/**
 * A stored page as this version reads it, or null where it cannot (a later version's page,
 * after a roll-back): a page that cannot be read is no page, and the conference is shown as
 * one without a page of its own.
 */
export function readStoredPage(stored: unknown): ConferencePage | null {
  if (stored === null || stored === undefined) return null;
  const parsed = ConferencePage.safeParse(stored);
  return parsed.success ? parsed.data : null;
}

/**
 * Whether something is stored as a page and cannot be read as one by this version: a page a
 * later version of the app wrote. It is somebody's page all the same: its pictures are kept,
 * and the `load-page` command takes it for the chairs' own.
 */
export const isUnreadablePage = (stored: unknown): boolean =>
  stored !== null && stored !== undefined && readStoredPage(stored) === null;

const toImage = (r: ImageRow): PageImage => ({
  id: r.id,
  kind: r.kind as FileKind,
  bytes: r.bytes,
  width: r.width,
  height: r.height,
  description: r.description,
  addedAt: r.addedAt.toISOString(),
});

function toRecord(
  conference: { id: string; phase: string },
  row: PageRow | undefined,
  images: ImageRow[],
): PageRecord {
  const draft = readStoredPage(row?.draft) ?? EMPTY_PAGE;
  const published = readStoredPage(row?.published);
  return {
    conference: { id: conference.id, phase: conference.phase },
    // A conference without a row is at version 1, with an empty draft: what its row begins as.
    version: row?.version ?? 1,
    draft,
    published,
    previous: readStoredPage(row?.previous),
    publishedAt: row?.publishedAt?.toISOString() ?? null,
    draftSavedAt: row ? row.draftSavedAt.toISOString() : null,
    draftIsPublished: published !== null && canonical(draft) === canonical(published),
    images: images.map(toImage),
  };
}

/** Everything the policy needs to say who is given what of a conference's page. */
export async function loadPageRecord(
  db: Db,
  conference: { id: string; phase: string },
): Promise<PageRecord> {
  const [row] = await db
    .select()
    .from(conferencePages)
    .where(eq(conferencePages.conferenceId, conference.id));
  const images = await db
    .select()
    .from(pageImages)
    .where(eq(pageImages.conferenceId, conference.id))
    .orderBy(pageImages.seq);
  return { ...toRecord(conference, row, images), logo: await logoOf(db, conference.id) };
}

/**
 * The picture a conference's look has as its logo (spec 06, step 3), by its id. It is in the
 * header of the conference's pages for everyone, so it is a picture everyone is given, and
 * one that is kept, whether or not a page uses it.
 */
async function logoOf(db: Db, conferenceId: string): Promise<string | null> {
  return (await storedLook(db, conferenceId)).logo;
}

/**
 * A conference's look as it is stored: its logo, and whether this version can read it. One
 * it cannot read is a later version's, after going back to this one: it is shown as no look,
 * and it is somebody's look all the same (letGoUnusedImages).
 */
async function storedLook(
  db: Db,
  conferenceId: string,
): Promise<{ logo: string | null; unreadable: boolean }> {
  const [row] = await db
    .select({ look: conferenceLooks.look })
    .from(conferenceLooks)
    .where(eq(conferenceLooks.conferenceId, conferenceId));
  const logo = (row?.look as { logo?: unknown } | undefined)?.logo;
  return {
    logo: typeof logo === "string" ? logo : null,
    unreadable: row !== undefined && !ConferenceLook.safeParse(row.look ?? {}).success,
  };
}

/** The published page alone, for what needs no picture of it (the document's title). */
export async function loadPublishedPage(
  db: Db,
  conferenceId: string,
): Promise<ConferencePage | null> {
  const [row] = await db
    .select({ published: conferencePages.published })
    .from(conferencePages)
    .where(eq(conferencePages.conferenceId, conferenceId));
  return readStoredPage(row?.published);
}

/** A picture's name on the disk and what it is, by its id, within one conference. */
export async function pageImageFile(
  db: Db,
  conferenceId: string,
  imageId: string,
): Promise<{ name: string; kind: FileKind; sha256: string; smallSha256: string | null } | null> {
  const [row] = await db
    .select({
      name: pageImages.storageName,
      kind: pageImages.kind,
      sha256: pageImages.sha256,
      smallSha256: pageImages.smallSha256,
    })
    .from(pageImages)
    .where(and(eq(pageImages.id, imageId), eq(pageImages.conferenceId, conferenceId)));
  return row ? { ...row, kind: row.kind as FileKind } : null;
}

/** Whether a row of the page's pictures names this file on the disk. */
export async function pageImageNameIsUsed(db: Db, name: string): Promise<boolean> {
  const [row] = await db
    .select({ id: pageImages.id })
    .from(pageImages)
    .where(eq(pageImages.storageName, name));
  return row !== undefined;
}

/** How many pictures a conference's page holds, placed or not. */
export async function countPageImages(db: Db, conferenceId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(pageImages)
    .where(eq(pageImages.conferenceId, conferenceId));
  return row?.n ?? 0;
}

/**
 * The page's row, held until the transaction ends: made first if the conference has none (an
 * empty draft at version 1, which is what a conference without a row reads as). Two chairs
 * who save a first draft at the same moment make one row, and the second waits for the first.
 */
export async function holdPage(tx: Db, conferenceId: string, now: Date): Promise<PageRow> {
  await tx
    .insert(conferencePages)
    .values({ conferenceId, draft: EMPTY_PAGE, version: 1, draftSavedAt: now })
    .onConflictDoNothing();
  const [row] = await tx
    .select()
    .from(conferencePages)
    .where(eq(conferencePages.conferenceId, conferenceId))
    .for("update");
  if (!row) throw new Error("the page's row was not made");
  return row;
}

/** Write the page's row as it is to be. Run under holdPage(). */
export async function writePage(
  tx: Db,
  conferenceId: string,
  next: Omit<PageRow, "conferenceId" | "loadedSha256"> & { loadedSha256?: string | null },
): Promise<void> {
  await tx
    .update(conferencePages)
    .set({
      version: next.version,
      draft: next.draft,
      draftSavedAt: next.draftSavedAt,
      draftSavedByPersonId: next.draftSavedByPersonId,
      published: next.published,
      publishedAt: next.publishedAt,
      publishedByPersonId: next.publishedByPersonId,
      previous: next.previous,
      previousPublishedAt: next.previousPublishedAt,
      // Only the `load-page` command says what it loaded; a chair's change leaves it.
      ...(next.loadedSha256 === undefined ? {} : { loadedSha256: next.loadedSha256 }),
    })
    .where(eq(conferencePages.conferenceId, conferenceId));
}

/** The ids of the pictures a conference holds for its page. */
async function heldImages(tx: Db, conferenceId: string): Promise<Set<string>> {
  const rows = await tx
    .select({ id: pageImages.id })
    .from(pageImages)
    .where(eq(pageImages.conferenceId, conferenceId));
  return new Set(rows.map((r) => r.id));
}

/**
 * Let go of the pictures no page of the conference uses any more: not the draft, not the
 * published page, not the one before it. A picture that was added within the last day stays
 * (PAGE.unplacedHours): it may be on a form that is not saved yet. The row goes now and the
 * file a day later, as a proposal's does (FileStore.markRemoved). Run inside the transaction
 * that changed the page, with the pages of the row as they will be stored.
 *
 * **While a stored page cannot be read, nothing is let go.** A page that a later version of
 * the app wrote (a kind of section this one does not know) reads as no page here, after going
 * back to this version; which pictures it uses cannot be told, so none is taken for unused.
 * Going forward again, that page has its pictures.
 */
export async function letGoUnusedImages(
  tx: Db,
  store: FileStore | null,
  conferenceId: string,
  stored: readonly unknown[],
  now: Date,
): Promise<number> {
  if (stored.some(isUnreadablePage)) return 0;
  // The logo of the conference's look is a picture in use. A look that cannot be read (a
  // later version's) may use pictures in ways this version cannot tell: nothing is let go.
  const look = await storedLook(tx, conferenceId);
  if (look.unreadable) return 0;
  const pages = stored.map(readStoredPage);
  const used = [
    ...new Set([
      ...pages.flatMap((page) => (page ? pageImageIds(page) : [])),
      ...(look.logo ? [look.logo] : []),
    ]),
  ];
  const old = new Date(now.getTime() - PAGE.unplacedHours * 60 * 60 * 1000);
  const gone = await tx
    .delete(pageImages)
    .where(
      and(
        eq(pageImages.conferenceId, conferenceId),
        lt(pageImages.addedAt, old),
        used.length > 0 ? notInArray(pageImages.id, used) : undefined,
      ),
    )
    .returning({ name: pageImages.storageName });
  await store?.markRemoved(
    gone.map((g) => g.name),
    now,
  );
  return gone.length;
}

/** Why a page cannot be this conference's (pageProblems), as a refusal. */
function requireFits(page: ConferencePage, k: ConferenceRow, held: ReadonlySet<string>): void {
  const problems = pageProblems(page, k.config, held);
  if (problems.length > 0) throw new Refusal(422, "invalid_page", { problems });
}

/** A change is made on the version it names, or not at all. */
function requireVersion(row: PageRow, version: number): void {
  if (row.version !== version) throw new Refusal(409, "stale", { version: row.version });
}

type Change = {
  db: Db;
  files: FileStore | null;
  viewer: PersonViewer;
  k: ConferenceRow;
  version: number;
  now: Date;
};

/** What every change does around its own part: the chair, the row, the version, the pictures. */
async function change(
  { db, files, viewer, k, version, now }: Change,
  apply: (tx: Db, row: PageRow, actor: PersonViewer) => Promise<Partial<PageRow>>,
): Promise<void> {
  await db.transaction(async (txRaw) => {
    const tx = txRaw as unknown as Db;
    // A chair removed since the route's own check changes nothing (services/roles.ts).
    const actor = await stillChair(tx, viewer, k.id);
    const row = await holdPage(tx, k.id, now);
    requireVersion(row, version);
    const next = { ...row, ...(await apply(tx, row, actor)), version: row.version + 1 };
    await writePage(tx, k.id, next);
    await letGoUnusedImages(tx, files, k.id, [next.draft, next.published, next.previous], now);
  });
}

/** What the audit log says of a page: numbers, and the page's SHA-256. Never a word of it. */
const inNumbers = (page: ConferencePage) => ({
  sections: page.sections.length,
  pictures: pageImageIds(page).length,
  sha256: pageSha256(page),
});

/** Save the draft. Nothing public changes. */
export async function saveDraft(c: Change, page: ConferencePage): Promise<void> {
  await change(c, async (tx, row, actor) => {
    requireFits(page, c.k, await heldImages(tx, c.k.id));
    await audit(tx, actor, {
      action: "page.draft_saved",
      conferenceId: c.k.id,
      targetType: "conference",
      targetId: c.k.id,
      details: { version: row.version + 1, ...inNumbers(page) },
    });
    return { draft: page, draftSavedAt: c.now, draftSavedByPersonId: actor.personId };
  });
}

/**
 * Publish: the draft becomes the page everyone is shown, and the page that was shown is kept
 * as the one before. A draft that is the published page already is not published again (409
 * `unchanged`): doing so would only replace the page that can be brought back with a copy of
 * the one that is shown.
 */
export async function publishPage(c: Change): Promise<void> {
  await change(c, async (tx, row, actor) => {
    const draft = readStoredPage(row.draft);
    if (!draft) throw new Refusal(422, "invalid_page", { problems: [] });
    // Against the settings as they are now: a format or a language may have gone since.
    requireFits(draft, c.k, await heldImages(tx, c.k.id));
    // The page takes the place of what the conference showed: it has its top, and a way to
    // start a proposal, or it is not published (spec 06, §1.5). Which is missing is said.
    const missing = publishProblems(draft);
    if (missing.length > 0) throw new Refusal(422, "page_incomplete", { missing });
    const published = readStoredPage(row.published);
    if (published && canonical(published) === canonical(draft)) {
      throw new Refusal(409, "unchanged");
    }
    await audit(tx, actor, {
      action: "page.published",
      conferenceId: c.k.id,
      targetType: "conference",
      targetId: c.k.id,
      details: {
        version: row.version + 1,
        ...inNumbers(draft),
        replaced: published ? pageSha256(published) : null,
      },
    });
    return {
      published: draft,
      publishedAt: c.now,
      publishedByPersonId: actor.personId,
      // The first publish has nothing before it; a later one keeps what it replaces.
      previous: row.published ?? row.previous,
      previousPublishedAt: row.published ? row.publishedAt : row.previousPublishedAt,
    };
  });
}

/**
 * Bring back the previous page: it is shown again, and the page it replaces becomes the one
 * before, so that bringing back twice is where one started. The draft is left as it is.
 */
export async function restorePreviousPage(c: Change): Promise<void> {
  await change(c, async (tx, row, actor) => {
    const previous = readStoredPage(row.previous);
    if (!previous) throw new Refusal(409, "no_previous");
    const published = readStoredPage(row.published);
    await audit(tx, actor, {
      action: "page.previous_restored",
      conferenceId: c.k.id,
      targetType: "conference",
      targetId: c.k.id,
      details: {
        version: row.version + 1,
        ...inNumbers(previous),
        replaced: published ? pageSha256(published) : null,
      },
    });
    return {
      published: previous,
      publishedAt: c.now,
      publishedByPersonId: actor.personId,
      previous: row.published,
      previousPublishedAt: row.publishedAt,
    };
  });
}

/** Start the draft again from the published page (or from nothing, where none is published). */
export async function resetDraft(c: Change): Promise<void> {
  await change(c, async (tx, row, actor) => {
    const published = readStoredPage(row.published) ?? EMPTY_PAGE;
    await audit(tx, actor, {
      action: "page.draft_reset",
      conferenceId: c.k.id,
      targetType: "conference",
      targetId: c.k.id,
      details: { version: row.version + 1, ...inNumbers(published) },
    });
    return { draft: published, draftSavedAt: c.now, draftSavedByPersonId: actor.personId };
  });
}

/** The ids, among these, of pictures the conference holds. */
export async function knownImages(db: Db, conferenceId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: pageImages.id })
    .from(pageImages)
    .where(and(eq(pageImages.conferenceId, conferenceId), inArray(pageImages.id, ids)));
  return rows.map((r) => r.id);
}
