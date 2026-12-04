import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  ConferencePage,
  FILE_KINDS,
  type PageSeed,
  pageImageIds,
  pageProblems,
  publishProblems,
} from "@elochair/schema";
import { and, eq } from "drizzle-orm";
import { audit } from "../audit";
import type { Db } from "../db/client";
import { pageImages } from "../db/schema";
import type { ConferenceRow } from "../repo";
import { type FileStore, sha256Of } from "./fileStore";
import { type CleanImage, cleanImage } from "./images";
import {
  holdPage,
  isUnreadablePage,
  letGoUnusedImages,
  pageSha256,
  readStoredPage,
  writePage,
} from "./page";

/*
 * Loading a page the repository holds into a conference that exists (spec 06, §1.9): the
 * `load-page` command, and the seed of development and of the browser tests. Nothing else of
 * the conference is touched: not its configuration, its phase, its people or its proposals.
 *
 * The page's pictures are files of the repository. Each goes through the pipeline every
 * picture goes through (cleanImage: decoded and written again, with a small copy) and is
 * stored as a picture of the conference's page; one the conference holds already, to the
 * byte, is used again and not stored twice. So loading the same page twice changes nothing.
 *
 * A page the chairs have changed is never replaced without being asked to: the row keeps the
 * SHA-256 of what this last wrote (`loaded_sha256`), and a draft or a public page that is not
 * that page is the chairs' own. `overwrite` replaces it all the same; what was public is kept
 * as the page before, which "Bring back the previous page" restores.
 */

/** Why a page was not loaded, in words for whoever ran the command. */
export class PageNotLoaded extends Error {}

export type PageLoad = {
  /** Whether anything was written: a page that is there already, to the letter, is left. */
  changed: boolean;
  published: boolean;
  sections: number;
  pictures: { stored: number; reused: number };
};

export async function loadPageSeed(
  db: Db,
  store: FileStore,
  k: ConferenceRow,
  seed: PageSeed,
  opts: {
    /** The directory that holds the seed's pictures. */
    assets: string;
    /** Also make it the public page. Without it only the draft is written. */
    publish: boolean;
    /** Replace a page the chairs have changed since the last load. */
    overwrite: boolean;
    now: Date;
    /** Who ran it, for the audit log. */
    by: string;
  },
): Promise<PageLoad> {
  // The pictures first, outside the transaction: decoding them takes a moment.
  const cleaned: { seedId: string; description: string; clean: CleanImage; sha256: string }[] = [];
  for (const picture of seed.pictures) {
    if (!/^[a-z0-9][a-z0-9_-]*[.](png|jpg|webp)$/.test(picture.file)) {
      throw new PageNotLoaded(`"${picture.file}" is no name of a picture of the repository`);
    }
    const bytes = await readFile(join(opts.assets, picture.file)).catch(() => null);
    if (!bytes) throw new PageNotLoaded(`the picture ${picture.file} is not in ${opts.assets}`);
    const clean = await cleanImage(bytes, FILE_KINDS).catch((err: unknown) => {
      throw new PageNotLoaded(`the picture ${picture.file} is not one the app takes (${err})`);
    });
    cleaned.push({
      seedId: picture.id,
      description: picture.description,
      clean,
      sha256: sha256Of(clean.data),
    });
  }

  return db.transaction(async (txRaw) => {
    const tx = txRaw as unknown as Db;
    const row = await holdPage(tx, k.id, opts.now);
    const draft = readStoredPage(row.draft);
    const published = readStoredPage(row.published);
    // A page that is not the one this last loaded is the chairs' own. So is one that is
    // stored and cannot be read by this version (a later version of the app wrote it, and
    // the app was taken back since): it is never taken for "no page".
    const unread = isUnreadablePage(row.draft) || isUnreadablePage(row.published);
    const theirs = (stored: unknown, page: ConferencePage | null) =>
      isUnreadablePage(stored) ||
      (page !== null && page.sections.length > 0 && pageSha256(page) !== row.loadedSha256);
    const [theirDraft, theirPublic] = [theirs(row.draft, draft), theirs(row.published, published)];
    if (!opts.overwrite && (theirDraft || theirPublic)) {
      throw new PageNotLoaded(
        `${k.slug} has a page that is not the one this command loaded last: ${[
          theirDraft ? "its draft" : null,
          theirPublic ? "its public page" : null,
        ]
          .filter(Boolean)
          .join(" and ")}. ${
          unread
            ? "What is stored there cannot be read by this version of the app: a later version wrote it. It is the chairs' page all the same."
            : "The chairs have changed it since (or a draft that was loaded was never published)."
        } Nothing was changed. Run the command again with --overwrite to replace it: what is public now is kept as the page before, as it is stored, which "Bring back the previous page" restores.`,
      );
    }

    // Each picture as one the conference holds: the one it has already, or a new one.
    const ids = new Map<string, string>();
    let stored = 0;
    for (const { seedId, description, clean, sha256 } of cleaned) {
      const [held] = await tx
        .select({ id: pageImages.id })
        .from(pageImages)
        .where(and(eq(pageImages.conferenceId, k.id), eq(pageImages.sha256, sha256)));
      if (held) {
        ids.set(seedId, held.id);
        continue;
      }
      const name = await store.put(clean.kind, clean.data, clean.small, opts.now);
      const [added] = await tx
        .insert(pageImages)
        .values({
          conferenceId: k.id,
          kind: clean.kind,
          bytes: clean.data.byteLength,
          width: clean.width,
          height: clean.height,
          description,
          storageName: name,
          addedAt: opts.now,
          sha256,
          smallSha256: sha256Of(clean.small),
        })
        .returning({ id: pageImages.id });
      if (!added) throw new Error("the picture's row was not written");
      ids.set(seedId, added.id);
      stored += 1;
    }

    // The page with the stored pictures' ids in place of the seed's made-up ones.
    const page = ConferencePage.parse(
      JSON.parse(JSON.stringify(seed.page), (_key, value) =>
        typeof value === "string" && ids.has(value) ? ids.get(value) : value,
      ),
    );
    const problems = pageProblems(page, k.config, new Set(ids.values()));
    if (problems.length > 0) {
      throw new PageNotLoaded(
        `the page does not fit ${k.slug} as it is configured: ${problems
          .map((p) => `${p.code} at ${p.path || "the page"}`)
          .join("; ")}`,
      );
    }

    // What is made public is held to what a chair's publish is held to.
    const missing = opts.publish ? publishProblems(page) : [];
    if (missing.length > 0) {
      throw new PageNotLoaded(
        `the page cannot be published as it is: it has no ${missing
          .map((m) =>
            m === "hero"
              ? "top of the page (its first section)"
              : "way to start a proposal (the formats, or a button that starts one)",
          )
          .join(" and no ")}. Load it without --publish, as a draft for the chairs to finish.`,
      );
    }
    const sha = pageSha256(page);
    const same = (other: ConferencePage | null) => other !== null && pageSha256(other) === sha;
    const result: PageLoad = {
      changed: !(same(draft) && (!opts.publish || same(published))),
      published: opts.publish,
      sections: page.sections.length,
      pictures: { stored, reused: cleaned.length - stored },
    };
    const publishing = opts.publish && !same(published);
    // What is public now becomes the page before, as it is stored: also a page this version
    // cannot read, which the version that can read it brings back.
    const replaced = publishing && row.published !== null;
    const next = {
      draft: page,
      published: publishing ? page : row.published,
      previous: replaced ? row.published : row.previous,
    };
    await writePage(tx, k.id, {
      version: result.changed ? row.version + 1 : row.version,
      draft: page,
      draftSavedAt: result.changed ? opts.now : row.draftSavedAt,
      draftSavedByPersonId: result.changed ? null : row.draftSavedByPersonId,
      published: next.published,
      publishedAt: publishing ? opts.now : row.publishedAt,
      publishedByPersonId: publishing ? null : row.publishedByPersonId,
      previous: next.previous,
      previousPublishedAt: replaced ? row.publishedAt : row.previousPublishedAt,
      loadedSha256: sha,
    });
    await letGoUnusedImages(tx, store, k.id, [next.draft, next.published, next.previous], opts.now);
    if (result.changed) {
      await audit(tx, "system", {
        action: "page.loaded",
        conferenceId: k.id,
        targetType: "conference",
        targetId: k.id,
        details: {
          by: opts.by,
          published: publishing,
          overwrite: opts.overwrite,
          sections: page.sections.length,
          pictures: pageImageIds(page).length,
          sha256: sha,
        },
      });
    }
    return result;
  });
}
