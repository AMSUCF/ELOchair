import type { PersonViewer } from "@elochair/policy";
import {
  ConferenceConfig,
  ConferenceLook,
  type ConferencePage,
  dressedAs,
  EMPTY_PAGE,
  type FileKind,
  lookBaseFor,
  lookProblems,
  MEGABYTE,
  PRACTICE_SUFFIX,
  pageImageIds,
  pageProblems,
  practiceTitle,
} from "@elochair/schema";
import { and, eq, inArray } from "drizzle-orm";
import { audit } from "../audit";
import type { Db } from "../db/client";
import { conferenceLooks, conferencePages, conferenceRoles, pageImages } from "../db/schema";
import {
  AliasTaken,
  type ConferenceRow,
  conferenceAddresses,
  createPracticeConference,
  getConference,
  grantRole,
  loadSentReviews,
  loadSubmissionRecords,
  lockAddresses,
  lockConference,
  writeConfig,
} from "../repo";
import { everAssigned } from "./assignments";
import type { FileStore } from "./fileStore";
import {
  holdPage,
  isUnreadablePage,
  letGoUnusedImages,
  pageSha256,
  readStoredPage,
  writePage,
} from "./page";
import { lockRoles } from "./roles";
import { reviewConfig } from "./settings";

/*
 * Making a practice conference, and bringing one up to date (spec 07, §2): the
 * `copy-conference` command.
 *
 * A practice conference is a copy of a conference's configuration, page and look, under a
 * slug of its own, in which the people who run the source run the copy. Nothing that anyone
 * sent to the source is copied, and nothing here ever deletes a proposal, a person or a
 * conference. Bringing a practice conference up to date replaces its configuration, page and
 * look with the source's as they are now, under every check a settings save is held to, and
 * touches nothing else of it: not its phase, not its roles, nothing anyone sent there.
 *
 * It is the only thing that makes a practice conference (createPracticeConference), and it
 * makes one only as a new row.
 */

/** Why nothing was copied, in words for whoever ran the command. Nothing was changed. */
export class NotCopied extends Error {}

export type Copied = {
  /** Whether the practice conference was made by this run. */
  created: boolean;
  /** What of it this run wrote. All false: it was up to date, and nothing was written. */
  changed: { config: boolean; page: boolean; look: boolean };
  /** The people given the source's chairing roles: when it was made, and never again. */
  roles: number;
  pictures: { stored: number; reused: number };
  /** The practice conference's phase and short addresses, as they are after this run. */
  phase: string;
  aliases: string[];
  /** Whether it wears what the source wears (dressedAs): a copy named `<from>-practice`. */
  dressedAlike: boolean;
};

/**
 * Who the checks of a settings save are made for when this command makes them: nobody in
 * particular, who is on no proposal and so is kept from none of them and from no review, as
 * a site admin is who has none of their own. Nothing is written in this name: the audit log
 * says "system", and who ran the command.
 */
export const NOBODY: PersonViewer = {
  kind: "person",
  personId: "00000000-0000-0000-0000-000000000000",
  siteAdmin: true,
  grants: [],
};

type SourcePicture = {
  sourceId: string;
  kind: FileKind;
  bytes: number;
  width: number;
  height: number;
  description: string;
  sha256: string;
  smallSha256: string | null;
  data: Uint8Array;
  small: Uint8Array;
};

/** A page or a look, canonically: two that say the same are the same text. */
const sameText = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, inner) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : inner,
  );
const samePage = (a: ConferencePage | null, b: ConferencePage | null) =>
  a === null || b === null ? a === b : pageSha256(a) === pageSha256(b);

/** The source's page and look as stored, and the pictures they use, read off the disk. */
async function readSource(db: Db, store: FileStore | null, source: ConferenceRow) {
  const [pageRow] = await db
    .select()
    .from(conferencePages)
    .where(eq(conferencePages.conferenceId, source.id));
  if (pageRow && (isUnreadablePage(pageRow.draft) || isUnreadablePage(pageRow.published))) {
    throw new NotCopied(
      `${source.slug} has a page that this version of the app cannot read (a later version wrote it): it cannot be copied. Nothing was changed.`,
    );
  }
  const draft = pageRow ? (readStoredPage(pageRow.draft) ?? EMPTY_PAGE) : EMPTY_PAGE;
  const published = pageRow ? readStoredPage(pageRow.published) : null;
  const [lookRow] = await db
    .select()
    .from(conferenceLooks)
    .where(eq(conferenceLooks.conferenceId, source.id));
  const parsed = ConferenceLook.safeParse(lookRow?.look ?? {});
  if (!parsed.success) {
    throw new NotCopied(
      `${source.slug} has a look that this version of the app cannot read (a later version stored it): it cannot be copied. Nothing was changed.`,
    );
  }
  const look = parsed.data;
  const ids = [
    ...new Set([
      ...pageImageIds(draft),
      ...(published ? pageImageIds(published) : []),
      ...(look.logo ? [look.logo] : []),
    ]),
  ];
  const rows = ids.length
    ? await db
        .select()
        .from(pageImages)
        .where(and(eq(pageImages.conferenceId, source.id), inArray(pageImages.id, ids)))
    : [];
  const pictures: SourcePicture[] = [];
  for (const id of ids) {
    const row = rows.find((r) => r.id === id);
    if (!row) {
      throw new NotCopied(
        `the page or the look of ${source.slug} names a picture (${id}) that ${source.slug} does not hold. Nothing was changed.`,
      );
    }
    if (!store) {
      throw new NotCopied(
        `${source.slug} has pictures on its page or in its look, and this server keeps no files: FILES_DIR is not set. Nothing was changed.`,
      );
    }
    const data = await store.read(row.storageName);
    const small = await store.open(row.storageName, "small");
    if (!data || !small) {
      throw new NotCopied(
        `the file of a picture of ${source.slug} (${row.storageName}) is not on the disk: run check-files, and put it back from a backup. Nothing was changed.`,
      );
    }
    pictures.push({
      sourceId: row.id,
      kind: row.kind as FileKind,
      bytes: row.bytes,
      width: row.width,
      height: row.height,
      description: row.description,
      sha256: row.sha256,
      smallSha256: row.smallSha256,
      data,
      small: new Uint8Array(await new Response(small.body).arrayBuffer()),
    });
  }
  return { hasPage: Boolean(pageRow), draft, published, look, hasLook: Boolean(lookRow), pictures };
}

/** The configuration a practice conference has: the source's, under what is its own. */
function configFor(
  source: ConferenceRow,
  target: ConferenceRow | null,
  opts: { to: string; alias?: string; title?: string },
): ConferenceConfig {
  const title = opts.title
    ? Object.fromEntries(Object.keys(source.config.title).map((lang) => [lang, opts.title]))
    : (target?.config.title ?? practiceTitle(source.config.title));
  const parsed = ConferenceConfig.safeParse({
    ...source.config,
    // Its own: its slug, its title, and its short addresses (the source's are the source's).
    slug: opts.to,
    title,
    aliases: opts.alias ? [opts.alias] : (target?.config.aliases ?? []),
  });
  if (!parsed.success) {
    throw new NotCopied(
      [
        `${opts.to} cannot have this configuration. Nothing was changed.`,
        ...parsed.error.issues.map(
          (i) => `  ${i.path.join(".") || "the configuration"}: ${i.message}`,
        ),
        ...(parsed.error.issues.some((i) => i.path[0] === "title")
          ? ['  Give it a title of its own with --title "<text>".']
          : []),
      ].join("\n"),
    );
  }
  return parsed.data;
}

/**
 * Make `to` as a practice conference of `from`, or, where it is one already, bring its
 * configuration, page and look up to date from `from`. Everything is written in one
 * transaction, or nothing is.
 */
export async function copyConference(
  db: Db,
  store: FileStore | null,
  opts: { from: string; to: string; alias?: string; title?: string; now: Date; by: string },
): Promise<Copied> {
  const { now, by } = opts;
  const source = await getConference(db, opts.from);
  if (!source) throw new NotCopied(`no conference "${opts.from}"`);
  if (source.practiceOf) {
    throw new NotCopied(
      `${source.slug} is a practice conference: a practice conference is made from a real one, and is not copied again. Nothing was changed.`,
    );
  }
  if (opts.to === opts.from) {
    throw new NotCopied(
      "a conference is not a practice conference of itself. Nothing was changed.",
    );
  }
  const before = await getConference(db, opts.to);
  if (before && !before.practiceOf) {
    throw new NotCopied(
      `${before.slug} exists and is not a practice conference: nothing was changed. A practice conference is made under a slug that no conference has.`,
    );
  }
  if (before && before.practiceOf !== source.id) {
    throw new NotCopied(
      `${before.slug} is a practice conference of another conference, not of ${source.slug}: nothing was changed.`,
    );
  }
  // What is its own is decided before anything is read off the disk: a slug or a title the
  // app does not take is said at once.
  configFor(source, before, opts);
  // The pictures before the transaction: reading them takes a moment.
  const from = await readSource(db, store, source);

  // All of it, or nothing: the files this run writes are remembered, and taken away again
  // if the transaction does not commit. Never a file that was there before.
  const stored: string[] = [];
  const heldRoom: (() => void)[] = [];
  const copied = db.transaction(async (txRaw) => {
    const tx = txRaw as unknown as Db;
    const done: Copied = {
      created: !before,
      changed: { config: false, page: false, look: false },
      roles: 0,
      pictures: { stored: 0, reused: 0 },
      phase: before?.phase ?? source.phase,
      aliases: [],
      dressedAlike: dressedAs(opts.to) === dressedAs(source.slug),
    };

    // ---- the conference and its configuration
    let target: ConferenceRow;
    let config: ConferenceConfig;
    if (!before) {
      // The source's chairs as they are now, read under its roles lock (first in the one
      // lock order, services/roles.ts): a role being removed there is removed, or is not.
      await lockRoles(tx, source.id, "shared");
      config = configFor(source, null, opts);
      try {
        target = await createPracticeConference(tx, config, source.phase, source.id, now);
      } catch (err) {
        if (!(err instanceof AliasTaken)) throw err;
        throw new NotCopied(
          `${opts.to} was not made: ${err.conflicts
            .map((c) =>
              c.code === "slug_is_alias"
                ? `"${opts.to}" is a short address of another conference`
                : c.code === "alias_is_slug"
                  ? `the short address "${c.alias}" is a conference's slug`
                  : `another conference has the short address "${c.alias}"`,
            )
            .join("; ")}. Nothing was changed.`,
        );
      }
      done.changed.config = true;
      const chairs = await tx
        .select()
        .from(conferenceRoles)
        .where(
          and(
            eq(conferenceRoles.conferenceId, source.id),
            inArray(conferenceRoles.role, ["chair", "admin"]),
          ),
        );
      for (const held of chairs) {
        const role = held.role as "chair" | "admin";
        await grantRole(tx, {
          conferenceId: target.id,
          personId: held.personId,
          role,
          scope: held.scope,
        });
        await audit(tx, "system", {
          action: "role.granted",
          conferenceId: target.id,
          targetType: "person",
          targetId: held.personId,
          details: { role, scope: held.scope, as: `at ${source.slug}`, by },
        });
      }
      done.roles = chairs.length;
    } else {
      // Before the conference's row: the one lock order (repo.ts). Then every check a
      // settings save is held to, under that row, against the proposals as they are.
      await lockAddresses(tx);
      const stored = await lockConference(tx, before.id);
      if (!stored?.practiceOf) throw new Error("the practice conference is no longer there");
      target = stored;
      config = configFor(source, stored, opts);
      const { review } = reviewConfig({
        viewer: NOBODY,
        conference: stored,
        records: await loadSubmissionRecords(tx, stored),
        everAssigned: await everAssigned(tx, stored.id),
        sentReviews: await loadSentReviews(tx, stored.id),
        input: config,
        base: null,
        now,
        addresses: await conferenceAddresses(tx),
      });
      if (review.issues.length > 0 || review.blocked) {
        const proposals = (n: number) => `${n} ${n === 1 ? "proposal" : "proposals"}`;
        throw new NotCopied(
          [
            `${stored.slug} was not brought up to date: what was sent there would no longer fit ${source.slug}'s configuration, and work that was sent stays valid, in a practice conference as in any other. Nothing was changed.`,
            ...(review.blocked
              ? [
                  `  ${proposals(review.blocked.count)} sent in ${stored.slug} would get a problem ${review.blocked.count === 1 ? "it does" : "they do"} not have now (${Object.entries(
                    review.blocked.byCode,
                  )
                    .sort(([a], [b]) => a.localeCompare(b, "en"))
                    .map(([code, n]) => `${code}: ${n}`)
                    .join(", ")}).`,
                ]
              : []),
            ...review.issues.map((i) => `  ${i.path}: ${i.message} (${i.code})`),
            `Withdraw or change what blocks it in ${stored.slug}, or make a new practice conference under another slug.`,
          ].join("\n"),
        );
      }
      if (review.changes.length > 0) {
        await writeConfig(tx, stored.id, config, now);
        done.changed.config = true;
      }
    }
    done.phase = target.phase;
    done.aliases = [...config.aliases];

    // ---- what would not fit is said before a file is written: the page against the
    // configuration it will have, and the look against the grounds it will be worn on
    const own = new Set(from.pictures.map((picture) => picture.sourceId));
    for (const page of [from.draft, ...(from.published ? [from.published] : [])]) {
      const problems = pageProblems(page, config, own);
      if (problems.length > 0) {
        throw new NotCopied(
          `the page of ${source.slug} does not fit ${target.slug} as it is configured: ${problems
            .map((p) => `${p.code} at ${p.path || "the page"}`)
            .join("; ")}. Nothing was changed.`,
        );
      }
    }
    const unreadable = lookProblems(from.look, lookBaseFor(target.slug));
    if (unreadable.length > 0) {
      throw new NotCopied(
        `the look of ${source.slug} cannot be ${target.slug}'s: its accent would not be readable there (${unreadable
          .map((p) => `${p.theme} ${p.pair}: ${p.ratio.toFixed(1)} to 1`)
          .join("; ")}). ${
          done.dressedAlike
            ? ""
            : `${target.slug} does not wear what ${source.slug} wears: a practice copy named ${source.slug}${PRACTICE_SUFFIX} does. `
        }Nothing was changed.`,
      );
    }

    // ---- the pictures: one of the copy's own for each picture of the source, with that
    // picture's own words (two pictures of the source that are the same file to the byte are
    // still two, each said to show what it shows). A picture the copy holds already, with
    // those bytes and those words, is that one, and each of the copy's stands for one of the
    // source's only: so a second run finds them all there, and stores nothing.
    const ids = new Map<string, string>();
    const copyPictures = async () => {
      const held = await tx
        .select({
          id: pageImages.id,
          sha256: pageImages.sha256,
          description: pageImages.description,
        })
        .from(pageImages)
        .where(eq(pageImages.conferenceId, target.id))
        .orderBy(pageImages.seq);
      const taken = new Set<string>();
      const fresh: SourcePicture[] = [];
      for (const picture of from.pictures) {
        const own = held.find(
          (h) =>
            !taken.has(h.id) &&
            h.sha256 === picture.sha256 &&
            h.description === picture.description,
        );
        if (!own) {
          fresh.push(picture);
          continue;
        }
        taken.add(own.id);
        ids.set(picture.sourceId, own.id);
        done.pictures.reused += 1;
      }
      if (fresh.length === 0) return;
      if (!store) throw new Error("pictures were read without a place to keep them");
      // Room for them is asked of the store before one is written, as for an upload: what
      // the directory may hold, and what the disk must keep free, hold for this too.
      const bytes = fresh.reduce((sum, p) => sum + p.data.byteLength + p.small.byteLength, 0);
      const room = await store.reserve(bytes);
      if (!room.ok) {
        throw new NotCopied(
          `there is no room for the pictures of ${source.slug} (${fresh.length}, ${(bytes / MEGABYTE).toFixed(1)} MB): ${
            room.room === "store_full"
              ? `the directory of files may hold ${store.limits.maxTotalMegabytes} MB in all (FILES_MAX_TOTAL_MB), and is at it (store_full)`
              : room.room === "disk_low"
                ? `the disk would be left with less than the ${store.limits.minFreeMegabytes} MB it keeps free (FILES_MIN_FREE_MB; disk_low)`
                : "how much the disk has free cannot be read (disk_unknown)"
          }. Nothing was changed.`,
        );
      }
      heldRoom.push(room.release);
      for (const picture of fresh) {
        const name = await store.put(picture.kind, picture.data, picture.small, now);
        // Remembered, so that it is taken away again should anything after it fail.
        stored.push(name);
        const [added] = await tx
          .insert(pageImages)
          .values({
            conferenceId: target.id,
            kind: picture.kind,
            bytes: picture.bytes,
            width: picture.width,
            height: picture.height,
            description: picture.description,
            storageName: name,
            addedAt: now,
            sha256: picture.sha256,
            smallSha256: picture.smallSha256,
          })
          .returning({ id: pageImages.id });
        if (!added) throw new Error("the picture's row was not written");
        ids.set(picture.sourceId, added.id);
        done.pictures.stored += 1;
      }
    };
    const withOwnPictures = <T>(value: T): T =>
      JSON.parse(JSON.stringify(value), (_key, inner) =>
        typeof inner === "string" && ids.has(inner) ? ids.get(inner) : inner,
      ) as T;

    // ---- the page: its draft and its published page
    const [pageBefore] = await tx
      .select()
      .from(conferencePages)
      .where(eq(conferencePages.conferenceId, target.id));
    const [lookBefore] = await tx
      .select()
      .from(conferenceLooks)
      .where(eq(conferenceLooks.conferenceId, target.id));
    const pageMatters = from.hasPage || Boolean(pageBefore);
    const lookMatters = from.hasLook || Boolean(lookBefore);
    // The page's row before the look's, as a save of the look takes them (services/look.ts).
    const row = pageMatters || lookMatters ? await holdPage(tx, target.id, now) : null;
    if (row && (isUnreadablePage(row.draft) || isUnreadablePage(row.published))) {
      throw new NotCopied(
        `${target.slug} has a page that this version of the app cannot read (a later version wrote it): it is not replaced. Nothing was changed.`,
      );
    }
    if (pageMatters || lookMatters) {
      await copyPictures();
    }
    let pages: unknown[] = [];
    if (row && pageMatters) {
      const draft = withOwnPictures(from.draft);
      const published = from.published ? withOwnPictures(from.published) : null;
      const wasPublished = readStoredPage(row.published);
      const same = samePage(readStoredPage(row.draft), draft) && samePage(wasPublished, published);
      const republished = !samePage(wasPublished, published);
      // What was public becomes the page before, which "Bring back the previous page" restores.
      const kept = republished && row.published !== null;
      pages = [draft, published, kept ? row.published : row.previous];
      if (!same) {
        await writePage(tx, target.id, {
          version: row.version + 1,
          draft,
          draftSavedAt: now,
          draftSavedByPersonId: null,
          published,
          publishedAt: republished ? (published ? now : null) : row.publishedAt,
          publishedByPersonId: republished ? null : row.publishedByPersonId,
          previous: kept ? row.published : row.previous,
          previousPublishedAt: kept ? row.publishedAt : row.previousPublishedAt,
        });
        done.changed.page = true;
      }
    }

    // ---- the look, with its logo
    if (lookMatters) {
      const [held] = await tx
        .select()
        .from(conferenceLooks)
        .where(eq(conferenceLooks.conferenceId, target.id))
        .for("update");
      const was = ConferenceLook.safeParse(held?.look ?? {});
      if (!was.success) {
        throw new NotCopied(
          `${target.slug} has a look that this version of the app cannot read (a later version stored it): it is not replaced. Nothing was changed.`,
        );
      }
      const look = withOwnPictures(from.look);
      if (!sameText(was.data, look)) {
        if (held) {
          await tx
            .update(conferenceLooks)
            .set({ look, version: held.version + 1, savedAt: now, savedByPersonId: null })
            .where(eq(conferenceLooks.conferenceId, target.id));
        } else {
          await tx
            .insert(conferenceLooks)
            .values({ conferenceId: target.id, look, version: 1, savedAt: now });
        }
        done.changed.look = true;
      }
    }

    const wrote = done.changed.config || done.changed.page || done.changed.look;
    if (wrote && row && pages.length > 0) {
      await letGoUnusedImages(tx, store, target.id, pages, now);
    }
    if (wrote || done.created) {
      await audit(tx, "system", {
        action: done.created ? "conference.practice_created" : "conference.practice_updated",
        conferenceId: target.id,
        targetType: "conference",
        targetId: target.id,
        details: {
          by,
          from: source.slug,
          slug: target.slug,
          phase: target.phase,
          ...done.changed,
          roles: done.roles,
          pictures: done.pictures.stored,
          aliases: done.aliases,
        },
      });
    }
    return done;
  });
  try {
    return await copied;
  } catch (err) {
    for (const name of stored) await store?.discard(name).catch(() => {});
    throw err;
  } finally {
    for (const release of heldRoom) release();
  }
}
