import type { LookRecord, PersonViewer } from "@elochair/policy";
import { ConferenceLook, type FileKind, lookBaseFor, lookProblems } from "@elochair/schema";
import { and, eq } from "drizzle-orm";
import { audit } from "../audit";
import type { Db } from "../db/client";
import { conferenceLooks, pageImages } from "../db/schema";
import type { ConferenceRow } from "../repo";
import { Refusal } from "../routes/common";
import { holdPage } from "./page";
import { stillChair } from "./roles";

/*
 * A conference's look (spec 06, step 3): an accent colour for each theme, a pair of fonts
 * from the app's list, a logo. One row for a conference; none is the look it always had.
 *
 * A save is one transaction that reads the chair again (stillChair) and holds the look's
 * row, names the version it was made on, and is refused, whole, where its accent would make
 * text or a control fail WCAG 2.1 AA against what it sits on: with which pair, in which
 * theme, and by how much (lookProblems, which the settings screen asks first).
 *
 * **A save of the look and a change to the page wait for each other**, under the page's row.
 * A look names a picture as its logo, and a change to the page lets go of pictures that
 * nothing uses (letGoUnusedImages, which reads the logo): were the two to run side by side,
 * a look could be saved with a logo that the other has just let go, or a picture let go that
 * the other has just made the logo. Locks are taken in one order everywhere: the roles, the
 * page's row, the look's row.
 */

/** A stored look as this version reads it; one it cannot read is no look. */
function readStoredLook(stored: unknown): ConferenceLook {
  const parsed = ConferenceLook.safeParse(stored ?? {});
  return parsed.success ? parsed.data : {};
}

/** Everything the policy needs to say what of a conference's look whoever asks is given. */
export async function loadLookRecord(db: Db, k: ConferenceRow): Promise<LookRecord> {
  const [row] = await db
    .select()
    .from(conferenceLooks)
    .where(eq(conferenceLooks.conferenceId, k.id));
  const look = readStoredLook(row?.look);
  const [logo] = look.logo
    ? await db
        .select()
        .from(pageImages)
        .where(and(eq(pageImages.id, look.logo), eq(pageImages.conferenceId, k.id)))
    : [];
  return {
    conference: { id: k.id, phase: k.phase },
    base: lookBaseFor(k.slug),
    // A conference without a row is at version 1, with no look of its own.
    version: row?.version ?? 1,
    look,
    logo: logo
      ? {
          id: logo.id,
          kind: logo.kind as FileKind,
          bytes: logo.bytes,
          width: logo.width,
          height: logo.height,
          description: logo.description,
          addedAt: logo.addedAt.toISOString(),
        }
      : null,
  };
}

/** Save a conference's look, on the version it was chosen on. */
export async function saveLook(
  db: Db,
  viewer: PersonViewer,
  k: ConferenceRow,
  input: { version: number; look: ConferenceLook },
  now: Date,
): Promise<void> {
  // Said before anything is held: a colour that fails is refused whoever sends it.
  const problems = lookProblems(input.look, lookBaseFor(k.slug));
  if (problems.length > 0) throw new Refusal(422, "look_contrast", { problems });
  await db.transaction(async (txRaw) => {
    const tx = txRaw as unknown as Db;
    const actor = await stillChair(tx, viewer, k.id);
    // Before the logo is looked for, and until this is over: see the top of this file.
    await holdPage(tx, k.id, now);
    await tx
      .insert(conferenceLooks)
      .values({ conferenceId: k.id, look: {}, version: 1, savedAt: now })
      .onConflictDoNothing();
    const [row] = await tx
      .select()
      .from(conferenceLooks)
      .where(eq(conferenceLooks.conferenceId, k.id))
      .for("update");
    if (!row) throw new Error("the look's row was not made");
    if (row.version !== input.version) throw new Refusal(409, "stale", { version: row.version });
    if (input.look.logo) {
      // The logo is a picture the conference added, through the pipeline of every picture.
      const [held] = await tx
        .select({ id: pageImages.id })
        .from(pageImages)
        .where(and(eq(pageImages.id, input.look.logo), eq(pageImages.conferenceId, k.id)));
      if (!held) throw new Refusal(422, "look_logo_unknown");
    }
    await tx
      .update(conferenceLooks)
      .set({
        look: input.look,
        version: row.version + 1,
        savedAt: now,
        savedByPersonId: actor.personId,
      })
      .where(eq(conferenceLooks.conferenceId, k.id));
    // What was chosen is public the moment it is saved, and is on record as it was chosen.
    await audit(tx, actor, {
      action: "look.saved",
      conferenceId: k.id,
      targetType: "conference",
      targetId: k.id,
      details: {
        version: row.version + 1,
        accent: input.look.accent ?? null,
        fonts: input.look.fonts ?? null,
        logo: input.look.logo ?? null,
      },
    });
  });
}
